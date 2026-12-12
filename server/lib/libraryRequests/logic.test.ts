import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  GAVE_UP_MESSAGE,
  MAX_ATTEMPTS,
  PENDING_RESEND_MS,
  RETRY_DELAYS_MS,
  SEARCH_GRACE_MS,
  applyObservation,
  isRetryDue,
  retryDelay,
  scheduleRetry,
  type RequestState,
} from '@server/lib/libraryRequests/logic';

const NOW = new Date('2026-01-01T12:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);

const request = (overrides: Partial<RequestState> = {}): RequestState => ({
  kind: 'comic',
  status: 'searching',
  attempts: 1,
  lastAttemptAt: ago(1000),
  nextAttemptAt: null,
  createdAt: ago(1000),
  ...overrides,
});

describe('retry schedule', () => {
  it('backs off and repeats the last delay', () => {
    assert.equal(retryDelay(1), RETRY_DELAYS_MS[0]);
    assert.equal(retryDelay(3), RETRY_DELAYS_MS[2]);
    assert.equal(retryDelay(7), RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]);
  });

  it('stops scheduling after the attempt limit', () => {
    const last = scheduleRetry(MAX_ATTEMPTS, NOW);
    assert.equal(last.nextAttemptAt, null);
    assert.equal(last.lastError, GAVE_UP_MESSAGE);
    assert.ok(scheduleRetry(MAX_ATTEMPTS - 1, NOW).nextAttemptAt);
  });
});

describe('applyObservation', () => {
  it('marks a request available when the file arrived', () => {
    const patch = applyObservation(
      request(),
      { available: true, downloading: false },
      NOW
    );
    assert.equal(patch.status, 'available');
  });

  it('follows a download', () => {
    const patch = applyObservation(
      request(),
      { available: false, downloading: true },
      NOW
    );
    assert.equal(patch.status, 'downloading');
    assert.deepEqual(
      applyObservation(
        request({ status: 'downloading' }),
        { available: false, downloading: true },
        NOW
      ),
      {}
    );
  });

  it('waits during the search grace period', () => {
    assert.deepEqual(
      applyObservation(
        request({ lastAttemptAt: ago(SEARCH_GRACE_MS - 1000) }),
        { available: false, downloading: false },
        NOW
      ),
      {}
    );
  });

  it('turns a search that found nothing into a retryable failure', () => {
    const patch = applyObservation(
      request({ lastAttemptAt: ago(SEARCH_GRACE_MS + 1000) }),
      { available: false, downloading: false },
      NOW
    );
    assert.equal(patch.status, 'failed');
    assert.ok(patch.nextAttemptAt && patch.nextAttemptAt > NOW);
  });

  it('reports a vanished download as retryable too', () => {
    const patch = applyObservation(
      request({
        status: 'downloading',
        lastAttemptAt: ago(SEARCH_GRACE_MS + 1000),
      }),
      { available: false, downloading: false },
      NOW
    );
    assert.equal(patch.status, 'failed');
    assert.match(patch.lastError ?? '', /stopped/);
  });

  it('leaves an exhausted request waiting for a manual retry', () => {
    const patch = applyObservation(
      request({
        attempts: MAX_ATTEMPTS,
        lastAttemptAt: ago(SEARCH_GRACE_MS + 1000),
      }),
      { available: false, downloading: false },
      NOW
    );
    assert.equal(patch.status, 'failed');
    assert.equal(patch.nextAttemptAt, null);
  });

  it('never moves an available request', () => {
    assert.deepEqual(
      applyObservation(
        request({ status: 'available' }),
        { available: false, downloading: false },
        NOW
      ),
      {}
    );
  });
});

describe('isRetryDue', () => {
  it('retries a failed request once its time comes', () => {
    assert.equal(
      isRetryDue(
        request({ status: 'failed', nextAttemptAt: ago(1000), attempts: 2 }),
        NOW
      ),
      true
    );
    assert.equal(
      isRetryDue(
        request({
          status: 'failed',
          nextAttemptAt: new Date(NOW.getTime() + 1000),
        }),
        NOW
      ),
      false
    );
  });

  it('does not retry a request that used up its attempts', () => {
    assert.equal(
      isRetryDue(
        request({
          status: 'failed',
          nextAttemptAt: null,
          attempts: MAX_ATTEMPTS,
        }),
        NOW
      ),
      false
    );
  });

  it('resends a request that was never sent', () => {
    assert.equal(
      isRetryDue(
        request({
          status: 'pending',
          attempts: 0,
          lastAttemptAt: null,
          createdAt: ago(PENDING_RESEND_MS + 1000),
        }),
        NOW
      ),
      true
    );
    assert.equal(isRetryDue(request({ status: 'pending' }), NOW), false);
  });
});
