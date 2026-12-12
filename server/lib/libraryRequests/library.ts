import type { KapowarrQueueItem, KapowarrVolume } from '@server/api/kapowarr';
import type { LazyLibrarianBook } from '@server/api/lazylibrarian';
import { HAVE_STATUSES } from '@server/api/lazylibrarian';
import dataSource from '@server/datasource';
import type { LibraryKind } from '@server/entity/LibraryRequest';
import { LibraryRequest } from '@server/entity/LibraryRequest';
import type {
  LibraryItemStatus,
  LibraryResult,
} from '@server/interfaces/api/libraryInterfaces';
import {
  createKapowarr,
  createLazyLibrarian,
  isBooksConfigured,
  isComicsConfigured,
} from '@server/lib/libraryRequests/service';
import logger from '@server/logger';

/**
 * What Kapowarr and LazyLibrarian already hold, kept for a minute so cards,
 * search results and detail pages can say "Available" the way Movies, Series
 * and Music do. An app that cannot be reached is left out, not an error.
 */
export interface Owned {
  volumes: KapowarrVolume[];
  queue: KapowarrQueueItem[];
  books: Map<string, LazyLibrarianBook>;
}

const TTL_MS = 60 * 1000;
let cache: { at: number; owned: Promise<Owned> } | undefined;

const softly = async <T>(load: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await load();
  } catch (e) {
    logger.debug('Unable to read a download app', {
      label: 'Library',
      errorMessage: e.message,
    });

    return fallback;
  }
};

export const getOwned = (): Promise<Owned> => {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    cache = {
      at: Date.now(),
      owned: (async () => {
        const [volumes, queue, books] = await Promise.all([
          isComicsConfigured()
            ? softly(() => createKapowarr().getVolumes(), [])
            : [],
          isComicsConfigured()
            ? softly(() => createKapowarr().getQueue(), [])
            : [],
          isBooksConfigured()
            ? softly(
                () => createLazyLibrarian().getAllBooks(),
                new Map<string, LazyLibrarianBook>()
              )
            : new Map<string, LazyLibrarianBook>(),
        ]);

        return { volumes, queue, books };
      })(),
    };
  }

  return cache.owned;
};

/** Drop the cache, e.g. right after a request was sent. */
export const forgetOwned = (): void => {
  cache = undefined;
};

export const normalize = (value?: string | null): string =>
  (value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

const sameCreator = (a?: string | null, b?: string | null): boolean => {
  const x = normalize(a);
  const y = normalize(b);

  return !x || !y || x.includes(y) || y.includes(x);
};

const bookStatusOf = (
  book: LazyLibrarianBook | undefined,
  kind: LibraryKind
): LibraryItemStatus | undefined => {
  const status = (
    kind === 'audiobook' ? book?.audioStatus : book?.ebookStatus
  )?.toLowerCase();

  if (!status) {
    return undefined;
  }

  if (HAVE_STATUSES.has(status)) {
    return 'available';
  }

  return status === 'snatched' || status === 'wanted'
    ? 'processing'
    : undefined;
};

export const findBookFor = (
  owned: Owned,
  externalId: string,
  title?: string,
  creator?: string
): LazyLibrarianBook | undefined =>
  owned.books.get(externalId) ??
  [...owned.books.values()].find(
    (b) =>
      !!title &&
      normalize(b.title) === normalize(title) &&
      sameCreator(b.author, creator)
  );

export const findVolumeFor = (
  owned: Owned,
  externalId: string
): KapowarrVolume | undefined =>
  owned.volumes.find((v) => String(v.comicvineId) === externalId);

/** What the download apps say about a title, without looking at requests. */
export const ownedStatus = (
  owned: Owned,
  item: Pick<LibraryResult, 'kind' | 'externalId' | 'title' | 'creator'>
): LibraryItemStatus | undefined => {
  if (item.kind === 'comic') {
    const volume = findVolumeFor(owned, item.externalId);

    if (!volume) {
      return undefined;
    }

    if (
      owned.queue.some((q) => q.volumeId === volume.id && q.state !== 'failed')
    ) {
      return 'processing';
    }

    if (volume.issueCount > 0 && volume.issuesDownloaded >= volume.issueCount) {
      return 'available';
    }

    return volume.issuesDownloaded > 0 ? 'partial' : 'processing';
  }

  if (item.kind === 'magazine') {
    return undefined;
  }

  return bookStatusOf(
    findBookFor(owned, item.externalId, item.title, item.creator),
    item.kind
  );
};

const requestStatus = (row: LibraryRequest): LibraryItemStatus =>
  row.status === 'available'
    ? 'available'
    : row.status === 'downloading'
      ? 'processing'
      : row.status === 'failed'
        ? 'failed'
        : 'requested';

const RANK: Record<LibraryItemStatus, number> = {
  available: 5,
  partial: 4,
  processing: 3,
  requested: 2,
  failed: 1,
};

/** Adds the status Movies, Series and Music cards show to each result. */
export const annotate = async (
  kind: LibraryKind,
  items: LibraryResult[]
): Promise<LibraryResult[]> => {
  if (items.length === 0) {
    return items;
  }

  const [owned, requests] = await Promise.all([
    getOwned(),
    dataSource.getRepository(LibraryRequest).find({ where: { kind } }),
  ]);

  return items.map((item) => {
    const found = ownedStatus(owned, item);
    const mine = requests
      .filter(
        (r) =>
          r.externalId === item.externalId ||
          (normalize(r.title) === normalize(item.title) &&
            sameCreator(r.creator, item.creator))
      )
      .map(requestStatus);
    const best = [found, ...mine]
      .filter((s): s is LibraryItemStatus => !!s)
      .sort((a, b) => RANK[b] - RANK[a])[0];

    return best ? { ...item, status: best } : item;
  });
};

/** Download progress for a comic request, when Kapowarr reports it. */
export const progressFor = (
  owned: Owned,
  request: Pick<LibraryRequest, 'kind' | 'downstreamId'>
): number | undefined =>
  request.kind === 'comic' && request.downstreamId
    ? owned.queue.find((q) => q.volumeId === request.downstreamId)?.progress
    : undefined;
