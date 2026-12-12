import { getBrowseRows, getWork } from '@server/api/openlibrary';
import dataSource from '@server/datasource';
import type { LibraryKind } from '@server/entity/LibraryRequest';
import { LIBRARY_KINDS, LibraryRequest } from '@server/entity/LibraryRequest';
import type {
  LibraryDetail,
  LibraryRequestItem,
  LibraryResult,
  LibraryRow,
} from '@server/interfaces/api/libraryInterfaces';
import {
  annotate,
  findBookFor,
  findVolumeFor,
  forgetOwned,
  getOwned,
  normalize,
  progressFor,
} from '@server/lib/libraryRequests/library';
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
import { In } from 'typeorm';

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

const mapRequest = (
  row: LibraryRequest,
  progress?: number
): LibraryRequestItem => ({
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
  progress,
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

/**
 * Rows for a tab's front page, like the rows on Movies, Series and Music:
 * what was just requested, what is already in the library, and (books)
 * suggestions from Open Library.
 */
libraryRoutes.get('/browse', async (req, res, next) => {
  const kind = req.query.kind;

  if (!isKind(kind)) {
    return next({ status: 400, message: 'kind is required.' });
  }

  if (!isKindConfigured(kind)) {
    return next({ status: 404, message: 'This request type is not set up.' });
  }

  const rows: LibraryRow[] = [];

  try {
    const recent = await dataSource.getRepository(LibraryRequest).find({
      where: { kind },
      order: { createdAt: 'DESC' },
      take: 20,
    });

    rows.push({
      id: 'recent',
      title: 'Recently requested',
      items: await annotate(
        kind,
        recent.map((r) => ({
          kind,
          externalId: r.externalId,
          title: r.title,
          creator: r.creator ?? undefined,
          year: r.year ?? undefined,
          coverUrl: r.coverUrl ?? undefined,
        }))
      ),
    });

    const owned = await getOwned();
    const inLibrary: LibraryResult[] =
      kind === 'comic'
        ? [...owned.volumes]
            .sort((a, b) => b.id - a.id)
            .slice(0, 40)
            .map((v) => ({
              kind,
              externalId: String(v.comicvineId ?? ''),
              title: v.title ?? `Volume ${v.id}`,
              creator: v.publisher,
              year: v.year ? String(v.year) : undefined,
              coverUrl: `/api/v1/library/cover/comic/${v.id}`,
            }))
            .filter((v) => v.externalId)
        : kind === 'magazine'
          ? []
          : [...owned.books.values()]
              .filter((b) => b.title)
              .slice(-40)
              .reverse()
              .map((b) => ({
                kind,
                externalId: b.bookId,
                title: b.title as string,
                creator: b.author,
                year: b.year,
                coverUrl: b.coverUrl,
              }));

    rows.push({
      id: 'library',
      title: 'In your library',
      items: (await annotate(kind, inLibrary)).filter(
        (i) => i.status === 'available' || i.status === 'partial'
      ),
    });

    if (kind === 'book' || kind === 'audiobook') {
      for (const row of await getBrowseRows()) {
        rows.push({
          id: row.id,
          title: row.title,
          items: await annotate(
            kind,
            row.items.map((i) => ({ ...i, kind }))
          ),
        });
      }
    }
  } catch (e) {
    logger.error('Library browse failed', {
      label: 'Library Requests',
      errorMessage: e.message,
    });
  }

  return res.status(200).json(rows.filter((r) => r.items.length > 0));
});

/** A comic cover held by Kapowarr, passed through so the key stays here. */
libraryRoutes.get('/cover/comic/:volumeId', async (req, res) => {
  const id = Number(req.params.volumeId);

  if (!Number.isInteger(id) || !isKindConfigured('comic')) {
    return res.status(404).end();
  }

  try {
    const cover = await createKapowarr().getCover(id);

    res.setHeader(
      'Content-Type',
      String(cover.headers['content-type'] ?? 'image/jpeg')
    );
    res.setHeader('Cache-Control', 'private, max-age=86400');
    cover.data.pipe(res);
  } catch {
    res.status(404).end();
  }
});

libraryRoutes.get<
  never,
  LibraryDetail,
  never,
  { kind?: string; id?: string; title?: string; creator?: string }
>('/item', async (req, res, next) => {
  const { kind, id, title, creator } = req.query;

  if (!isKind(kind) || !id) {
    return next({ status: 400, message: 'kind and id are required.' });
  }

  if (!isKindConfigured(kind)) {
    return next({ status: 404, message: 'This request type is not set up.' });
  }

  const base: LibraryResult = {
    kind,
    externalId: id,
    title: title ?? id,
    creator,
  };
  const detail: Omit<LibraryDetail, 'requests'> = { ...base, subjects: [] };

  try {
    const owned = await getOwned();

    if (kind === 'comic') {
      const volume = findVolumeFor(owned, id);
      const found = (await createKapowarr().search(`cv:${id}`)).find(
        (r) => String(r.comicvineId) === id
      );

      detail.title = volume?.title ?? found?.title ?? detail.title;
      detail.creator = volume?.publisher ?? found?.publisher ?? creator;
      detail.year = String(volume?.year ?? found?.year ?? '') || undefined;
      detail.description = volume?.description ?? found?.description;
      detail.coverUrl =
        found?.coverUrl ??
        (volume ? `/api/v1/library/cover/comic/${volume.id}` : undefined);
      detail.issueCount = volume?.issueCount ?? found?.issueCount;
      detail.issuesDownloaded = volume?.issuesDownloaded;
      detail.publisher = detail.creator;
    } else if (kind === 'magazine') {
      const issues = await createLazyLibrarian().getMagazineIssues(id);

      detail.issueCount = issues.length;
      detail.issuesDownloaded = issues.filter((i) => i.hasFile).length;
    } else if (id.startsWith('ol:')) {
      const work = await getWork(id.slice(3));

      detail.description = work.description;
      detail.subjects = work.subjects;
      detail.year = work.year;
      detail.coverUrl = work.coverUrl;
    } else {
      const book = findBookFor(owned, id, title, creator);

      if (!book && title) {
        const found = (
          await createLazyLibrarian().findBook(
            [title, creator].filter(Boolean).join(' ')
          )
        ).find((f) => f.bookId === id);

        if (found) {
          detail.description = found.description;
          detail.coverUrl = found.coverUrl;
          detail.year = found.year;
          detail.creator = found.author ?? creator;
        }
      }

      if (book) {
        detail.title = book.title ?? detail.title;
        detail.creator = book.author ?? creator;
        detail.description = book.description;
        detail.coverUrl = book.coverUrl;
        detail.year = book.year;
        detail.pages = book.pages;
        detail.publisher = book.publisher;
        detail.rating = book.rating;
        detail.subjects = book.genre
          ? book.genre
              .split(/[,;]/)
              .map((g) => g.trim())
              .filter(Boolean)
          : [];
      }
    }
  } catch (e) {
    // Show what is known (the title and its status) if a source is down.
    logger.debug('Unable to load library item details', {
      label: 'Library Requests',
      errorMessage: e.message,
    });
  }

  const [annotated] = await annotate(kind, [detail]);
  const where = canSeeAll(req) ? {} : { requestedBy: { id: req.user?.id } };
  const rows = (
    await dataSource.getRepository(LibraryRequest).find({
      where: { kind, ...where },
      order: { createdAt: 'DESC' },
    })
  ).filter(
    (r) =>
      r.externalId === id ||
      (normalize(r.title) === normalize(detail.title) &&
        normalize(r.creator) === normalize(detail.creator))
  );
  const progressOwned = await getOwned();

  return res.status(200).json({
    ...detail,
    status: annotated.status,
    requests: rows.map((r) => mapRequest(r, progressFor(progressOwned, r))),
  });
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
        await annotate(
          kind,
          results.slice(0, 40).map((r) => ({
            kind,
            externalId: String(r.comicvineId),
            title: r.title,
            creator: r.publisher,
            year: r.year ? String(r.year) : undefined,
            coverUrl: r.coverUrl,
            description: r.description,
          }))
        )
      );
    }

    if (kind === 'magazine') {
      // LazyLibrarian adds magazines by name; there is no catalogue search.
      return res
        .status(200)
        .json(
          await annotate(kind, [
            { kind, externalId: query.trim(), title: query.trim() },
          ])
        );
    }

    const results = await createLazyLibrarian().findBook(query.trim());

    return res.status(200).json(
      await annotate(
        kind,
        results.slice(0, 40).map((r) => ({
          kind,
          externalId: r.bookId,
          title: r.title,
          creator: r.author,
          year: r.year,
          coverUrl: r.coverUrl,
          description: r.description,
        }))
      )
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
      forgetOwned();
      void dispatchRequest(request).then(forgetOwned);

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
  {
    take?: string;
    skip?: string;
    kind?: string;
    open?: string;
    requestedBy?: string;
  }
>('/requests', async (req, res, next) => {
  const take = Math.min(Math.max(Number(req.query.take) || 20, 1), 100);
  const skip = Math.max(Number(req.query.skip) || 0, 0);
  const where: Record<string, unknown> = canSeeAll(req)
    ? {}
    : { requestedBy: { id: req.user?.id } };

  if (isKind(req.query.kind)) {
    where.kind = req.query.kind;
  }

  if (req.query.requestedBy && canSeeAll(req)) {
    where.requestedBy = { id: Number(req.query.requestedBy) };
  }

  if (req.query.open === 'true') {
    where.status = In(['pending', 'searching', 'downloading', 'failed']);
  }

  try {
    const owned = await getOwned();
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
      results: rows.map((r) => mapRequest(r, progressFor(owned, r))),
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
