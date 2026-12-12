import { getRepository } from '@server/datasource';
import { User } from '@server/entity/User';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';
import express from 'express';
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import request from 'supertest';
import libraryRoutes from './library';

let app: express.Express;

describe('library routes', () => {
  setupTestDb();

  before(async () => {
    const settings = getSettings();
    // Nothing listens here: the download apps count as unreachable.
    settings.kapowarr = {
      hostname: '127.0.0.1',
      port: 1,
      apiKey: 'x',
      useSsl: false,
      rootFolderId: 1,
    };
    settings.lazylibrarian = {
      hostname: '127.0.0.1',
      port: 1,
      apiKey: 'x',
      useSsl: false,
    };

    app = express();
    app.use(express.json());
    app.use(async (req, _res, next) => {
      req.user = (await getRepository(User).find({ take: 1 }))[0];
      next();
    });
    app.use('/library', libraryRoutes);
    app.use(
      (
        err: { status?: number; message?: string },
        _req: express.Request,
        res: express.Response,
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        _next: express.NextFunction
      ) => {
        res.status(err.status ?? 500).json({ message: err.message });
      }
    );
  });

  it('serves details for every kind even when the apps are down', async () => {
    for (const [kind, id] of [
      ['comic', '4050-123'],
      ['book', 'abc123'],
      ['audiobook', 'abc123'],
      ['magazine', 'Wired'],
    ]) {
      const res = await request(app)
        .get('/library/item')
        .query({ kind, id, title: 'Some Title', creator: 'Someone' });

      assert.equal(res.status, 200, `${kind} ${id}: ${res.text}`);
      assert.equal(res.body.kind, kind);
      assert.ok(Array.isArray(res.body.subjects));
      assert.ok(Array.isArray(res.body.requests));
    }
  });

  it('serves browse rows for every kind', async () => {
    // Book rows come from Open Library, which tests may not reach.
    for (const kind of ['comic', 'magazine']) {
      const res = await request(app).get('/library/browse').query({ kind });

      assert.equal(res.status, 200, `${kind}: ${res.text}`);
      assert.ok(Array.isArray(res.body));
    }
  });
});
