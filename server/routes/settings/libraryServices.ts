import KapowarrAPI from '@server/api/kapowarr';
import LazyLibrarianAPI from '@server/api/lazylibrarian';
import type {
  KapowarrSettings,
  LazyLibrarianSettings,
  LibraryServiceSettings,
} from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { Router } from 'express';

/**
 * Connection settings for Kapowarr (comics) and LazyLibrarian (books,
 * audiobooks, magazines). One server of each.
 */
const libraryServiceRoutes = Router();

type ServiceName = 'kapowarr' | 'lazylibrarian';

const isService = (value: string): value is ServiceName =>
  value === 'kapowarr' || value === 'lazylibrarian';

const clean = (
  body: Partial<KapowarrSettings>,
  stored: KapowarrSettings
): KapowarrSettings => ({
  hostname: String(body.hostname ?? '').trim(),
  port: Number(body.port) || stored.port,
  // Keep the saved key when the form leaves it blank.
  apiKey: body.apiKey ? String(body.apiKey) : stored.apiKey,
  useSsl: !!body.useSsl,
  baseUrl: body.baseUrl ? String(body.baseUrl) : undefined,
  externalUrl: body.externalUrl ? String(body.externalUrl) : undefined,
  rootFolderId:
    body.rootFolderId !== undefined && body.rootFolderId !== null
      ? Number(body.rootFolderId)
      : undefined,
});

libraryServiceRoutes.get('/:service', (req, res, next) => {
  if (!isService(req.params.service)) {
    return next({ status: 404, message: 'Unknown service.' });
  }

  const { apiKey, ...settings } = getSettings()[req.params.service];

  // The saved key is never sent back; a blank key on save keeps it.
  return res.status(200).json({ ...settings, hasApiKey: !!apiKey });
});

libraryServiceRoutes.post('/:service/test', async (req, res, next) => {
  const { service } = req.params;

  if (!isService(service)) {
    return next({ status: 404, message: 'Unknown service.' });
  }

  const candidate = clean(req.body, getSettings()[service]);

  try {
    if (service === 'kapowarr') {
      const kapowarr = new KapowarrAPI(candidate);
      await kapowarr.testConnection();

      return res
        .status(200)
        .json({ rootFolders: await kapowarr.getRootFolders() });
    }

    await new LazyLibrarianAPI(
      candidate as LazyLibrarianSettings
    ).testConnection();

    return res.status(200).json({});
  } catch (e) {
    logger.error(`Failed to test ${service}`, {
      label: 'Library Services',
      errorMessage: e.message,
    });

    return next({ status: 500, message: `Failed to connect to ${service}.` });
  }
});

libraryServiceRoutes.put('/:service', async (req, res, next) => {
  const { service } = req.params;

  if (!isService(service)) {
    return next({ status: 404, message: 'Unknown service.' });
  }

  const settings = getSettings();
  const updated = clean(req.body, settings[service]);

  if (service === 'kapowarr') {
    settings.kapowarr = updated;
  } else {
    settings.lazylibrarian = {
      ...updated,
      rootFolderId: undefined,
    } as LibraryServiceSettings;
  }

  await settings.save();

  return res.status(200).json(updated);
});

export default libraryServiceRoutes;
