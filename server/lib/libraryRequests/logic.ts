import type { LibraryKind, LibraryStatus } from '@server/entity/LibraryRequest';

/**
 * Status and retry rules for comic, book, audiobook and magazine requests.
 * Pure functions, so the rules can be tested without Kapowarr or
 * LazyLibrarian.
 *
 * Neither app reports "no matches" in a way Seerr can read later (Kapowarr
 * only logs it; LazyLibrarian blocks a timed-out provider for an hour and
 * simply finds nothing). So a search that shows no progress within
 * SEARCH_GRACE_MS counts as a failed attempt and is retried on a schedule.
 */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** How long a search may run before "nothing yet" counts as a failure. */
export const SEARCH_GRACE_MS = 30 * MINUTE;

/** A request still `pending` this long was never sent; send it again. */
export const PENDING_RESEND_MS = 10 * MINUTE;

/** Waits before retry 1, 2, 3, ...; the last delay repeats. */
export const RETRY_DELAYS_MS = [
  15 * MINUTE,
  HOUR,
  6 * HOUR,
  24 * HOUR,
  7 * 24 * HOUR,
];

/** Automatic attempts before a request waits for someone to press Retry. */
export const MAX_ATTEMPTS = 8;

export const NO_MATCH_MESSAGE =
  'No matching release found yet. Seerr will try again automatically.';
export const DOWNLOAD_LOST_MESSAGE =
  'The download stopped before the file arrived. Seerr will try again automatically.';
export const GAVE_UP_MESSAGE =
  'No matching release was found after several tries. Use Retry to search again.';
export const UNREACHABLE_MESSAGE =
  'The download app could not be reached. Seerr will try again automatically.';

export interface RequestState {
  kind: LibraryKind;
  status: LibraryStatus;
  attempts: number;
  lastAttemptAt?: Date | null;
  nextAttemptAt?: Date | null;
  createdAt: Date;
}

/** What the download app currently shows for the request. */
export interface Observation {
  available: boolean;
  downloading: boolean;
}

export interface StatePatch {
  status?: LibraryStatus;
  attempts?: number;
  nextAttemptAt?: Date | null;
  lastError?: string | null;
}

export const retryDelay = (attempts: number): number =>
  RETRY_DELAYS_MS[Math.min(Math.max(attempts, 1), RETRY_DELAYS_MS.length) - 1];

/** Schedules the next retry after a failed attempt, or none when used up. */
export const scheduleRetry = (
  attempts: number,
  now: Date
): { nextAttemptAt: Date | null; lastError: string } =>
  attempts >= MAX_ATTEMPTS
    ? { nextAttemptAt: null, lastError: GAVE_UP_MESSAGE }
    : {
        nextAttemptAt: new Date(now.getTime() + retryDelay(attempts)),
        lastError: NO_MATCH_MESSAGE,
      };

/**
 * Moves a request along given what the download app shows. Returns the
 * fields to change (empty when nothing changes).
 */
export const applyObservation = (
  request: RequestState,
  observed: Observation,
  now: Date
): StatePatch => {
  if (request.status === 'available') {
    return {};
  }

  if (observed.available) {
    return { status: 'available', nextAttemptAt: null, lastError: null };
  }

  if (observed.downloading) {
    return request.status === 'downloading'
      ? {}
      : { status: 'downloading', nextAttemptAt: null, lastError: null };
  }

  const since = (request.lastAttemptAt ?? request.createdAt).getTime();

  if (
    (request.status === 'searching' || request.status === 'downloading') &&
    now.getTime() - since >= SEARCH_GRACE_MS
  ) {
    const lost = request.status === 'downloading';
    const retry = scheduleRetry(request.attempts, now);

    return {
      status: 'failed',
      ...retry,
      lastError:
        retry.nextAttemptAt === null
          ? retry.lastError
          : lost
            ? DOWNLOAD_LOST_MESSAGE
            : retry.lastError,
    };
  }

  return {};
};

/** Whether the request should be sent to the download app again now. */
export const isRetryDue = (request: RequestState, now: Date): boolean => {
  if (request.status === 'failed') {
    return (
      !!request.nextAttemptAt &&
      request.nextAttemptAt.getTime() <= now.getTime() &&
      request.attempts < MAX_ATTEMPTS
    );
  }

  if (request.status === 'pending') {
    const since = (request.lastAttemptAt ?? request.createdAt).getTime();

    return now.getTime() - since >= PENDING_RESEND_MS;
  }

  return false;
};

/** Open requests are the ones the sync job needs to look at. */
export const isOpen = (status: LibraryStatus): boolean =>
  status !== 'available';
