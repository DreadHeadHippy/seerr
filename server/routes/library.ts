import { getBrowseRows } from '@server/api/openlibrary';
import dataSource from '@server/datasource';
import type { LibraryKind } from '@server/entity/LibraryRequest';
import { LIBRARY_KINDS, LibraryRequest } from '@server/entity/LibraryRequest';
import type {
  LibraryRequestItem,
  LibraryResult,
} from '@server/interfaces/api/libraryInterfaces';
import {
  createKapowarr,
  createLazyLibrarian,
  dispatchRequest,
  isKindConfigured,
  retryRequestNow,
} from '@server/lib/libraryRequests/service';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import type { Request } from 'express';
import { Router } from 'express';

const libraryRoutes = Router();

const isKind = (value: unknown): value is LibraryKind =>
  LIBRARY_KINDS.includes(value as LibraryKind);

const canManage = (req: Request) =>
  !!req.user?.hasPermission(Permission.MANAGE_REQUESTS);

const canSeeAll = (req: Request) =>
  !!req.user?.hasPermission(
    [Permission.MANAGE_REQUESTS, Permission.REQUEST_VIEW],
    { type: 'or' }
  );

const canRequest = (req: Request) =>
  !!req.user?.hasPermission(Permission.REQUEST);

const mapRequest = (row: LibraryRequest): LibraryRequestItem => ({
  id: row.id,
  kind: row.kind,
  externalId: row.externalId,
  title: row.title,
  creator: row.creator ?? undefined,
  year: row.year ?? undefined,
  coverUrl: row.coverUrl ?? undefined,
  status: row.status,
  attempts: row.attempts,
  lastError: row.lastError ?? undefined,
  nextAttemptAt: row.nextAttemptAt?.toISOString(),
  createdAt: row.createdAt.toISOString(),
  requestedBy: row.requestedBy
    ? {
        id: row.requestedBy.id,
        displayName: row.requestedBy.displayName,
        avatar: row.requestedBy.avatar,
      }
    : undefined,
});

/** Which kinds are switched on (their app is configured in Settings). */
libraryRoutes.get('/kinds', (_req, res) => {
  const { kapowarr, lazylibrarian } = getSettings();

  return res.status(200).json({
    comic: !!kapowarr?.hostname,
    book: !!lazylibrarian?.hostname,
    audiobook: !!lazylibrarian?.hostname,
    magazine: !!lazylibrarian?.hostname,
  });
});

libraryRoutes.get('/browse', async (req, res, next) => {
  if (req.query.kind !== 'book' && req.query.kind !== 'audiobook') {
    return res.status(200).json([]);
  }

  if (!isKindConfigured(req.query.kind)) {
    return next({ status: 404, message: 'This request type is not set up.' });
  }

  try {
    return res.status(200).json(await getBrowseRows());
  } catch (e) {
    logger.error('Library browse failed', {
      label: 'Library Requests',
      errorMessage: e.message,
    });

    return res.status(200).json([]);
  }
});

libraryRoutes.get<
  never,
  LibraryResult[],
  never,
  { kind?: string; query?: string }
>('/search', async (req, res, next) => {
  const { kind, query } = req.query;

  if (!isKind(kind) || !query?.trim()) {
    return next({ status: 400, message: 'kind and query are required.' });
  }

  if (!isKindConfigured(kind)) {
    return next({ status: 404, message: 'This request type is not set up.' });
  }

  try {
    if (kind === 'comic') {
      const results = await createKapowarr().search(query.trim());

      return res.status(200).json(
        results.slice(0, 40).map((r) => ({
          kind,
          externalId: String(r.comicvineId),
          title: r.title,
          creator: r.publisher,
          year: r.year ? String(r.year) : undefined,
          coverUrl: r.coverUrl,
          description: r.description,
        }))
      );
    }

    if (kind === 'magazine') {
      // LazyLibrarian adds magazines by name; there is no catalogue search.
      return res
        .status(200)
        .json([{ kind, externalId: query.trim(), title: query.trim() }]);
    }

    const results = await createLazyLibrarian().findBook(query.trim());

    return res.status(200).json(
      results.slice(0, 40).map((r) => ({
        kind,
        externalId: r.bookId,
        title: r.title,
        creator: r.author,
        year: r.year,
        coverUrl: r.coverUrl,
        description: r.description,
      }))
    );
  } catch (e) {
    logger.error('Library search failed', {
      label: 'Library Requests',
      kind,
      errorMessage: e.message,
    });

    return next({ status: 502, message: 'The search could not be completed.' });
  }
});

libraryRoutes.post<never, LibraryRequestItem, Partial<LibraryResult>>(
  '/request',
  async (req, res, next) => {
    const { kind, externalId, title } = req.body;

    if (!canRequest(req) || !req.user) {
      return next({ status: 403, message: 'You cannot make requests.' });
    }

    if (!isKind(kind) || !externalId || !title) {
      return next({
        status: 400,
        message: 'kind, externalId and title are required.',
      });
    }

    if (!isKindConfigured(kind)) {
      return next({ status: 404, message: 'This request type is not set up.' });
    }

    let resolvedId = String(externalId);

    // Browse items come from a public catalogue; look the title up in
    // LazyLibrarian so the request uses its own book id.
    if (resolvedId.startsWith('ol:')) {
      if (kind !== 'book' && kind !== 'audiobook') {
        return next({ status: 400, message: 'Unsupported request.' });
      }

      try {
        const found = await createLazyLibrarian().findBook(
          [title, req.body.creator].filter(Boolean).join(' ')
        );
        const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
        const match =
          found.find((f) => norm(f.title) === norm(String(title))) ?? found[0];

        if (!match) {
          return next({
            status: 404,
            message: 'This title was not found. Try searching for it instead.',
          });
        }

        resolvedId = match.bookId;
      } catch (e) {
        logger.error('Failed to look up a browsed title', {
          label: 'Library Requests',
          errorMessage: e.message,
        });

        return next({
          status: 502,
          message: 'The title could not be looked up. Please try again.',
        });
      }
    }

    const repo = dataSource.getRepository(LibraryRequest);
    const requestKey = [req.user.id, kind, resolvedId].join('|');

    try {
      const existing = await repo.findOne({ where: { requestKey } });

      if (existing) {
        return res.status(200).json(mapRequest(existing));
      }

      const request = await repo.save(
        new LibraryRequest({
          kind,
          requestKey,
          externalId: resolvedId,
          title: String(title).slice(0, 300),
          creator: req.body.creator?.slice(0, 300),
          year: req.body.year?.slice(0, 20),
          coverUrl: req.body.coverUrl?.slice(0, 1000),
          status: 'pending',
          attempts: 0,
          requestedBy: req.user,
        })
      );

      // Sent in the background (adding a book can take a while). If it
      // fails, the sync job sends it again.
      void dispatchRequest(request);

      return res.status(201).json(mapRequest(request));
    } catch (e) {
      logger.error('Failed to save a library request', {
        label: 'Library Requests',
        errorMessage: e.message,
      });

      return next({ status: 500, message: 'Unable to save the request.' });
    }
  }
);

libraryRoutes.get<
  never,
  unknown,
  never,
  { take?: string; skip?: string; kind?: string }
>('/requests', async (req, res, next) => {
  const take = Math.min(Math.max(Number(req.query.take) || 20, 1), 100);
  const skip = Math.max(Number(req.query.skip) || 0, 0);
  const where: Record<string, unknown> = canSeeAll(req)
    ? {}
    : { requestedBy: { id: req.user?.id } };

  if (isKind(req.query.kind)) {
    where.kind = req.query.kind;
  }

  try {
    const [rows, total] = await dataSource
      .getRepository(LibraryRequest)
      .findAndCount({ where, order: { createdAt: 'DESC' }, take, skip });

    return res.status(200).json({
      pageInfo: {
        pages: Math.ceil(total / take),
        pageSize: take,
        results: total,
        page: Math.floor(skip / take) + 1,
      },
      results: rows.map(mapRequest),
    });
  } catch (e) {
    logger.error('Failed to load library requests', {
      label: 'Library Requests',
      errorMessage: e.message,
    });

    return next({ status: 500, message: 'Unable to load requests.' });
  }
});

const findOwned = async (req: Request) => {
  const request = await dataSource
    .getRepository(LibraryRequest)
    .findOne({ where: { id: Number(req.params.id) } });

  if (!request) {
    return { status: 404 as const };
  }

  if (!canManage(req) && request.requestedBy?.id !== req.user?.id) {
    return { status: 403 as const };
  }

  return { request };
};

libraryRoutes.post<{ id: string }>(
  '/requests/:id/retry',
  async (req, res, next) => {
    const found = await findOwned(req);

    if (!found.request) {
      return next({ status: found.status, message: 'Request not available.' });
    }

    if (found.request.status === 'available') {
      return next({
        status: 400,
        message: 'This request is already available.',
      });
    }

    void retryRequestNow(found.request);

    return res.status(202).json(mapRequest(found.request));
  }
);

libraryRoutes.delete<{ id: string }>(
  '/requests/:id',
  async (req, res, next) => {
    const found = await findOwned(req);

    if (!found.request) {
      return next({ status: found.status, message: 'Request not available.' });
    }

    // Only Seerr's record goes; nothing is removed from Kapowarr/LazyLibrarian.
    await dataSource.getRepository(LibraryRequest).remove(found.request);

    return res.status(204).send();
  }
);

export default libraryRoutes;
