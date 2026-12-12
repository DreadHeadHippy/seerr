import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Owned } from './library';
import { findBookFor, normalize, ownedStatus } from './library';

const owned = (): Owned => ({
  volumes: [
    { id: 1, comicvineId: 100, issueCount: 10, issuesDownloaded: 10 },
    { id: 2, comicvineId: 200, issueCount: 10, issuesDownloaded: 4 },
    { id: 3, comicvineId: 300, issueCount: 10, issuesDownloaded: 0 },
    { id: 4, comicvineId: 400, issueCount: 10, issuesDownloaded: 5 },
  ],
  queue: [{ volumeId: 4, state: 'downloading' }],
  books: new Map([
    [
      'b1',
      {
        bookId: 'b1',
        title: 'Atomic Habits',
        author: 'James Clear',
        ebookStatus: 'Open',
        audioStatus: 'Skipped',
      },
    ],
    [
      'b2',
      {
        bookId: 'b2',
        title: 'Dune',
        author: 'Frank Herbert',
        ebookStatus: 'Snatched',
        audioStatus: 'Open',
      },
    ],
  ]),
});

describe('library ownership', () => {
  it('reports comic volumes by how much is downloaded', () => {
    const o = owned();
    const status = (externalId: string) =>
      ownedStatus(o, { kind: 'comic', externalId, title: 'x' });

    assert.equal(status('100'), 'available');
    assert.equal(status('200'), 'partial');
    assert.equal(status('300'), 'processing');
    assert.equal(status('400'), 'processing');
    assert.equal(status('999'), undefined);
  });

  it('reports books per format', () => {
    const o = owned();

    assert.equal(
      ownedStatus(o, {
        kind: 'book',
        externalId: 'b1',
        title: 'Atomic Habits',
      }),
      'available'
    );
    assert.equal(
      ownedStatus(o, { kind: 'audiobook', externalId: 'b1', title: 'x' }),
      undefined
    );
    assert.equal(
      ownedStatus(o, { kind: 'book', externalId: 'b2', title: 'Dune' }),
      'processing'
    );
    assert.equal(
      ownedStatus(o, { kind: 'audiobook', externalId: 'b2', title: 'Dune' }),
      'available'
    );
  });

  it('matches a browsed title by name and author', () => {
    const o = owned();

    assert.equal(
      findBookFor(o, 'ol:/works/OL1W', 'atomic habits!', 'J. Clear')?.bookId,
      undefined
    );
    assert.equal(
      findBookFor(o, 'ol:/works/OL1W', 'Atomic Habits', 'James Clear')?.bookId,
      'b1'
    );
    assert.equal(
      findBookFor(o, 'ol:/works/OL1W', 'Atomic Habits')?.bookId,
      'b1'
    );
  });

  it('normalizes titles', () => {
    assert.equal(normalize('The  Dune: Part 1!'), 'thedunepart1');
  });
});
