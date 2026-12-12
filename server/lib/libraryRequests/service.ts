import type { KapowarrQueueItem, KapowarrVolume } from '@server/api/kapowarr';
import KapowarrAPI from '@server/api/kapowarr';
import type { LazyLibrarianBook } from '@server/api/lazylibrarian';
import LazyLibrarianAPI, { HAVE_STATUSES } from '@server/api/lazylibrarian';
import dataSource from '@server/datasource';
import type { LibraryKind } from '@server/entity/LibraryRequest';
import { LibraryRequest } from '@server/entity/LibraryRequest';
import type { Observation } from '@server/lib/libraryRequests/logic';
import {
  UNREACHABLE_MESSAGE,
  applyObservation,
  isOpen,
  isRetryDue,
} from '@server/lib/libraryRequests/logic';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { In } from 'typeorm';

const LABEL = 'Library Requests';

export const isComicsConfigured = (): boolean =>
  !!getSettings().kapowarr?.hostname;

export const isBooksConfigured = (): boolean =>
  !!getSettings().lazylibrarian?.hostname;

export const isKindConfigured = (kind: LibraryKind): boolean =>
  kind === 'comic' ? isComicsConfigured() : isBooksConfigured();

export const createKapowarr = (): KapowarrAPI =>
  new KapowarrAPI(getSettings().kapowarr);

export const createLazyLibrarian = (): LazyLibrarianAPI =>
  new LazyLibrarianAPI(getSettings().lazylibrarian);

/**
 * Hands a request to Kapowarr or LazyLibrarian and starts a search. Safe to
 * call again for a retry: adding an item that is already there is skipped
 * and the search is simply started again.
 */
export const sendToDownstream = async (
  request: LibraryRequest
): Promise<{ downstreamId?: number }> => {
  if (!isKindConfigured(request.kind)) {
    throw new Error('The download app is not configured');
  }

  if (request.kind === 'comic') {
    const kapowarr = createKapowarr();

    if (request.downstreamId) {
      await kapowarr.searchVolume(request.downstreamId);

      return { downstreamId: request.downstreamId };
    }

    const rootFolderId = getSettings().kapowarr.rootFolderId;

    if (rootFolderId === undefined) {
      throw new Error('No Kapowarr root folder is set in Seerr');
    }

    try {
      return {
        downstreamId: await kapowarr.addVolume(
          Number(request.externalId),
          rootFolderId
        ),
      };
    } catch (e) {
      // Someone already requested it: find the existing volume.
      const existing = (await kapowarr.getVolumes()).find(
        (volume) => String(volume.comicvineId) === request.externalId
      );

      if (!existing) {
        throw e;
      }

      await kapowarr.searchVolume(existing.id);

      return { downstreamId: existing.id };
    }
  }

  const lazylibrarian = createLazyLibrarian();

  if (request.kind === 'magazine') {
    await lazylibrarian.addMagazine(request.externalId);
    await lazylibrarian.forceMagazineSearch();

    return {};
  }

  const format = request.kind === 'audiobook' ? 'AudioBook' : 'eBook';

  await lazylibrarian.addBook(request.externalId);
  await lazylibrarian.queueBook(request.externalId, format);
  await lazylibrarian.searchBook(request.externalId, format);

  return {};
};

/** Sends a request and records the outcome. Never throws. */
export const dispatchRequest = async (
  request: LibraryRequest,
  now = new Date()
): Promise<void> => {
  const repo = dataSource.getRepository(LibraryRequest);

  try {
    const { downstreamId } = await sendToDownstream(request);

    request.downstreamId = downstreamId ?? request.downstreamId;
    request.status = 'searching';
    request.attempts += 1;
    request.nextAttemptAt = null;
    request.lastError = null;
  } catch (e) {
    // Not counted as an attempt: the app was not reached. It stays pending
    // and goes out again on the next retry.
    request.status = request.attempts > 0 ? 'failed' : 'pending';
    request.nextAttemptAt =
      request.status === 'failed' ? new Date(now.getTime() + 15 * 60000) : null;
    // Say what happened: a network problem or an answer from the app.
    request.lastError = e?.unreachable
      ? UNREACHABLE_MESSAGE
      : `The download app reported a problem: ${String(e?.message ?? e)
          .replace(/^\[[^\]]+\]\s*/, '')
          .slice(0, 200)}`;

    logger.warn('Unable to send a request to its download app', {
      label: LABEL,
      requestId: request.id,
      kind: request.kind,
      errorMessage: e.message,
    });
  }

  request.lastAttemptAt = now;
  await repo.save(request);
};

/** What each download app shows right now, loaded once per sync. */
class Snapshot {
  private volumes?: Promise<Map<number, KapowarrVolume>>;
  private queue?: Promise<KapowarrQueueItem[]>;
  private books?: Promise<Map<string, LazyLibrarianBook>>;

  public getVolumes() {
    this.volumes ??= createKapowarr()
      .getVolumes()
      .then((list) => new Map(list.map((v) => [v.id, v])));

    return this.volumes;
  }

  public getQueue() {
    this.queue ??= createKapowarr().getQueue();

    return this.queue;
  }

  public getBooks() {
    this.books ??= createLazyLibrarian().getAllBooks();

    return this.books;
  }
}

const observe = async (
  request: LibraryRequest,
  snapshot: Snapshot
): Promise<Observation> => {
  if (request.kind === 'comic') {
    if (!request.downstreamId) {
      return { available: false, downloading: false };
    }

    const [volumes, queue] = await Promise.all([
      snapshot.getVolumes(),
      snapshot.getQueue(),
    ]);
    const downloading = queue.some(
      (item) =>
        item.volumeId === request.downstreamId && item.state !== 'failed'
    );

    return {
      downloading,
      available:
        !downloading &&
        (volumes.get(request.downstreamId)?.issuesDownloaded ?? 0) > 0,
    };
  }

  if (request.kind === 'magazine') {
    const issues = await createLazyLibrarian().getMagazineIssues(
      request.externalId
    );

    return { downloading: false, available: issues.some((i) => i.hasFile) };
  }

  const book = (await snapshot.getBooks()).get(request.externalId);
  const status = (
    request.kind === 'audiobook' ? book?.audioStatus : book?.ebookStatus
  )?.toLowerCase();

  return {
    available: !!status && HAVE_STATUSES.has(status),
    downloading: status === 'snatched',
  };
};

let syncing = false;

/**
 * Brings every open request in line with Kapowarr and LazyLibrarian, then
 * resends the ones that are due for a retry. Runs from the scheduled job.
 */
export const syncLibraryRequests = async (now = new Date()): Promise<void> => {
  if (syncing) {
    return;
  }

  syncing = true;

  try {
    const repo = dataSource.getRepository(LibraryRequest);
    const open = await repo.find({
      where: {
        status: In(['pending', 'searching', 'downloading', 'failed']),
      },
    });
    const snapshot = new Snapshot();

    for (const request of open.filter((r) => isOpen(r.status))) {
      try {
        if (isRetryDue(request, now)) {
          await dispatchRequest(request, now);
          continue;
        }

        if (request.status === 'pending' || request.status === 'failed') {
          continue;
        }

        const patch = applyObservation(
          request,
          await observe(request, snapshot),
          now
        );

        if (Object.keys(patch).length > 0) {
          Object.assign(request, patch);
          await repo.save(request);
        }
      } catch (e) {
        // The app could not be read; leave the request as it is.
        logger.debug('Unable to check a library request', {
          label: LABEL,
          requestId: request.id,
          errorMessage: e.message,
        });
      }
    }
  } finally {
    syncing = false;
  }
};

/** Retry now, for the Retry button: resets the schedule and resends. */
export const retryRequestNow = async (
  request: LibraryRequest
): Promise<void> => {
  request.attempts = Math.min(request.attempts, 1);
  await dispatchRequest(request);
};
