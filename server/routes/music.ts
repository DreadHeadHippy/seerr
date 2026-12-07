import { getDeezer } from '@server/api/deezer';
import LastfmAPI from '@server/api/lastfm';
import ListenbrainzAPI from '@server/api/listenbrainz';
import LidarrAPI, {
  ARTIST_BLOCKLISTED,
  LIDARR_MONITOR_NEW_ITEMS_OPTIONS,
  LIDARR_MONITOR_OPTIONS,
} from '@server/api/servarr/lidarr';
import dataSource from '@server/datasource';
import { MusicBlocklist } from '@server/entity/MusicBlocklist';
import { MusicRequest } from '@server/entity/MusicRequest';
import type {
  MusicAlbumAddBody,
  MusicAlbumResult,
  MusicArtistAddBody,
  MusicArtistDetails,
  MusicArtistResult,
  MusicBlocklistAddBody,
  MusicBlocklistResponse,
  MusicPersonalResponse,
  MusicPreviewResponse,
  MusicRequestItem,
  MusicRequestsResponse,
  MusicSearchResponse,
} from '@server/interfaces/api/musicInterfaces';
import type { DiscoveryContext } from '@server/lib/music';
import {
  MUSIC_SLIDER_SIZE,
  createDiscoveryContext,
  createLidarrClient,
  fillMissingArtwork,
  getArtistDetails,
  getDefaultLidarr,
  getLibraryGenres,
  getNewFromLibraryArtists,
  getNewThisWeek,
  getPersonalSeeds,
  getRecentlyAddedArtists,
  getSimilarToArtist,
  getSimilarToLibraryArtists,
  mapArtist,
  resolveLastfmArtists,
} from '@server/lib/music';
import {
  getBlocklistedArtistIds,
  isArtistBlocklisted,
  removeBlocklisted,
} from '@server/lib/musicBlocklist';
import { attachDownloads, getMusicDownloads } from '@server/lib/musicDownloads';
import { Permission } from '@server/lib/permissions';
import type { LidarrSettings } from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { isAuthenticated } from '@server/middleware/auth';
import { sanitizeDisplayName } from '@server/subscriber/MediaRequestSubscriber';
import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';

const musicRoutes = Router();

type DiscoverSource = (
  context: DiscoveryContext,
  lastfm: LastfmAPI | undefined,
  req: Request
) => Promise<unknown> | unknown;

/**
 * Shared handler for the Music page rows. Every row needs Lidarr (for artwork
 * and library status); rows that use Last.fm also need its key.
 */
const discoverHandler =
  (source: DiscoverSource, requiresLastfm: boolean) =>
  async (req: Request, res: Response, next: NextFunction) => {
    const lidarrSettings = getDefaultLidarr();

    if (!lidarrSettings) {
      return next({ status: 404, message: 'No Lidarr server is configured.' });
    }

    const lastfmKey = getSettings().lastfm?.apiKey;

    if (requiresLastfm && !lastfmKey) {
      return next({
        status: 404,
        message: 'No Last.fm API key is configured.',
      });
    }

    try {
      const context = await createDiscoveryContext(
        lidarrSettings,
        !!req.user?.hasPermission(Permission.MANAGE_REQUESTS)
      );

      const [result, blocked, downloads] = await Promise.all([
        source(context, lastfmKey ? new LastfmAPI(lastfmKey) : undefined, req),
        getBlocklistedArtistIds(),
        getMusicDownloads(context.lidarr),
      ]);

      // Blocklisted artists are hidden from every row, for everyone.
      return res
        .status(200)
        .json(attachDownloads(removeBlocklisted(result, blocked), downloads));
    } catch (e) {
      logger.error('Failed to load music discovery results', {
        label: 'Music Discovery',
        path: req.path,
        errorMessage: e.message,
      });

      return next({
        status: 500,
        message: 'Unable to load music recommendations.',
      });
    }
  };

/** Wraps an artist row: fills in missing artwork and returns `{ results }`. */
const artistRow =
  (
    source: (
      context: DiscoveryContext,
      lastfm: LastfmAPI,
      req: Request
    ) => Promise<MusicArtistResult[]> | MusicArtistResult[]
  ): DiscoverSource =>
  async (context, lastfm, req) =>
    ({
      results: await fillMissingArtwork(
        await source(context, lastfm as LastfmAPI, req)
      ),
    }) as MusicSearchResponse;

musicRoutes.get(
  '/discover/recent',
  discoverHandler(
    artistRow((context) => getRecentlyAddedArtists(context)),
    false
  )
);

musicRoutes.get(
  '/discover/similar',
  discoverHandler(
    artistRow((context, lastfm) => getSimilarToLibraryArtists(context, lastfm)),
    true
  )
);

musicRoutes.get(
  '/discover/similar/:foreignArtistId',
  discoverHandler(
    artistRow((context, lastfm, req) =>
      getSimilarToArtist(context, lastfm, String(req.params.foreignArtistId))
    ),
    true
  )
);

musicRoutes.get(
  '/discover/top',
  discoverHandler(
    artistRow(async (context, lastfm) =>
      resolveLastfmArtists(
        context,
        await lastfm.getTopArtists({ limit: MUSIC_SLIDER_SIZE })
      )
    ),
    true
  )
);

musicRoutes.get(
  '/discover/genre/:genre',
  discoverHandler(
    artistRow(async (context, lastfm, req) =>
      resolveLastfmArtists(
        context,
        await lastfm.getTopArtistsByTag({
          tag: String(req.params.genre),
          limit: MUSIC_SLIDER_SIZE,
        })
      )
    ),
    true
  )
);

musicRoutes.get(
  '/discover/personal',
  discoverHandler(
    (context): MusicPersonalResponse => ({
      seeds: getPersonalSeeds(context),
      genres: getLibraryGenres(context),
    }),
    false
  )
);

musicRoutes.get(
  '/discover/new-from-library',
  discoverHandler(
    async (context) => ({
      results: await getNewFromLibraryArtists(context, new ListenbrainzAPI()),
    }),
    false
  )
);

musicRoutes.get(
  '/discover/new-this-week',
  discoverHandler(
    async (context, lastfm) => ({
      results: await getNewThisWeek(
        context,
        lastfm as LastfmAPI,
        new ListenbrainzAPI()
      ),
    }),
    true
  )
);

/** The artist's most popular tracks as 30 second preview clips, from Deezer. */
musicRoutes.get<never, MusicPreviewResponse, never, { artist?: string }>(
  '/preview',
  async (req, res, next) => {
    const artist = (req.query.artist ?? '').toString().trim();

    if (!artist) {
      return next({ status: 400, message: 'artist is required.' });
    }

    try {
      return res
        .status(200)
        .json({ tracks: await getDeezer().getTopTracks(artist) });
    } catch (e) {
      logger.error('Failed to load artist preview tracks', {
        label: 'Music Discovery',
        artist,
        errorMessage: e.message,
      });

      return next({
        status: 500,
        message: 'Unable to load preview tracks.',
      });
    }
  }
);

musicRoutes.get<never, MusicSearchResponse, never, { query?: string }>(
  '/search',
  async (req, res, next) => {
    const query = (req.query.query ?? '').toString().trim();

    if (!query) {
      return res.status(200).json({ results: [] });
    }

    const lidarrSettings = getDefaultLidarr();

    if (!lidarrSettings) {
      return next({
        status: 404,
        message: 'No Lidarr server is configured.',
      });
    }

    const lidarr = createLidarrClient(lidarrSettings);

    try {
      const [artists, blocked, downloads] = await Promise.all([
        lidarr.searchArtists(query),
        getBlocklistedArtistIds(),
        getMusicDownloads(lidarr),
      ]);
      const showLidarrUrl = !!req.user?.hasPermission(
        Permission.MANAGE_REQUESTS
      );
      // Admins still find blocklisted artists, marked, so they can unblock
      // them; everyone else never sees them.
      const isAdmin = !!req.user?.hasPermission(Permission.ADMIN);
      const results = artists
        .map((artist) => mapArtist(artist, lidarrSettings, showLidarrUrl))
        .flatMap((artist) =>
          !blocked.has(artist.foreignArtistId)
            ? [artist]
            : isAdmin
              ? [{ ...artist, blocklisted: true }]
              : []
        );

      return res
        .status(200)
        .json(
          attachDownloads(
            { results: await fillMissingArtwork(results) },
            downloads
          )
        );
    } catch (e) {
      logger.error('Failed to search Lidarr for artists', {
        label: 'API',
        errorMessage: e.message,
        query,
      });

      return next({
        status: 500,
        message: 'Unable to search Lidarr for artists.',
      });
    }
  }
);

/** Everyone sees their own music requests; these permissions see all of them. */
const canSeeAllMusicRequests = (req: Request) =>
  !!req.user?.hasPermission(
    [Permission.MANAGE_REQUESTS, Permission.REQUEST_VIEW],
    { type: 'or' }
  );

const mapMusicRequest = (
  row: MusicRequest,
  extra: Partial<MusicRequestItem> = {}
): MusicRequestItem => ({
  id: row.id,
  foreignArtistId: row.foreignArtistId,
  artistName: row.artistName,
  foreignAlbumId: row.foreignAlbumId ?? undefined,
  albumTitle: row.albumTitle ?? undefined,
  // Music is always auto-approved: the request goes straight to Lidarr.
  status: 'approved',
  ...extra,
  createdAt: new Date(row.createdAt).toISOString(),
  requestedBy: row.requestedBy
    ? {
        id: row.requestedBy.id,
        displayName: row.requestedBy.displayName,
        avatar: row.requestedBy.avatar,
      }
    : undefined,
});

/**
 * Logs who requested what: one row per user per artist or album, so asking
 * again is a no-op. Never fails the request itself.
 */
const recordMusicRequest = async (
  req: Request,
  details: Pick<MusicRequest, 'foreignArtistId' | 'artistName' | 'serverId'> &
    Partial<Pick<MusicRequest, 'foreignAlbumId' | 'albumTitle'>>
) => {
  if (!req.user || !details.foreignArtistId) {
    return;
  }

  const requestKey = [
    req.user.id,
    details.foreignArtistId,
    details.foreignAlbumId ?? '',
  ].join('|');

  try {
    const repo = dataSource.getRepository(MusicRequest);

    if (await repo.exist({ where: { requestKey } })) {
      return;
    }

    await repo.save(
      new MusicRequest({ ...details, requestKey, requestedBy: req.user })
    );
  } catch (e) {
    // A concurrent duplicate hits the unique key; anything else is worth a log.
    if (
      await dataSource
        .getRepository(MusicRequest)
        .exist({ where: { requestKey } })
        .catch(() => false)
    ) {
      return;
    }

    logger.error('Failed to record music request', {
      label: 'API',
      errorMessage: e.message,
      foreignArtistId: details.foreignArtistId,
    });
  }
};

/**
 * Adds artwork and live status from Lidarr to a page of requests. Best
 * effort: if Lidarr is unreachable the requests still list, as approved.
 */
const enrichMusicRequests = async (
  rows: MusicRequest[]
): Promise<MusicRequestItem[]> => {
  const lidarrSettings = getDefaultLidarr();

  if (!lidarrSettings || rows.length === 0) {
    return rows.map((row) => mapMusicRequest(row));
  }

  try {
    const lidarr = createLidarrClient(lidarrSettings);
    const [library, downloads] = await Promise.all([
      lidarr.getLibraryArtists(),
      getMusicDownloads(lidarr),
    ]);
    const artists = new Map(library.map((a) => [a.foreignArtistId, a]));
    const albumHasFiles = new Map<string, boolean>();

    await Promise.all(
      [...new Set(rows.map((row) => row.foreignAlbumId).filter(Boolean))].map(
        async (id) => {
          const album = await lidarr
            .getLibraryAlbum(id as string)
            .catch(() => undefined);

          albumHasFiles.set(
            id as string,
            (album?.statistics?.trackFileCount ?? 0) > 0
          );
        }
      )
    );

    return rows.map((row) => {
      const artist = artists.get(row.foreignArtistId);
      const download = row.foreignAlbumId
        ? downloads.albums.get(row.foreignAlbumId)
        : downloads.artists.get(row.foreignArtistId);
      const available = row.foreignAlbumId
        ? !!albumHasFiles.get(row.foreignAlbumId)
        : (artist?.statistics?.trackFileCount ?? 0) > 0;

      return mapMusicRequest(row, {
        posterUrl: artist
          ? (mapArtist(artist, lidarrSettings, false).posterUrl ??
            mapArtist(artist, lidarrSettings, false).fanartUrl)
          : undefined,
        download,
        status: download ? 'processing' : available ? 'available' : 'approved',
      });
    });
  } catch (e) {
    logger.warn('Could not load Lidarr status for music requests', {
      label: 'API',
      errorMessage: e.message,
    });

    return rows.map((row) => mapMusicRequest(row));
  }
};

/** An artist's request history, limited to what this user may see. */
const getArtistRequests = async (req: Request, foreignArtistId: string) => {
  const rows = await dataSource.getRepository(MusicRequest).find({
    where: canSeeAllMusicRequests(req)
      ? { foreignArtistId }
      : { foreignArtistId, requestedBy: { id: req.user?.id } },
    order: { createdAt: 'DESC' },
  });

  return enrichMusicRequests(rows);
};

interface RequestOverrides {
  serverId?: number;
  profileId?: number;
  metadataProfileId?: number;
  rootFolder?: string;
  tags?: number[];
}

/**
 * Shared setup for artist and album requests: checks the Request Music
 * permission, picks the Lidarr server and profiles (overrides are only
 * honored for users with advanced request or manage request permissions,
 * the same rule as movie and series requests) and adds the requester's tag
 * when the server has Tag Requests enabled.
 */
const prepareLidarrRequest = async (
  req: Request,
  overrides: RequestOverrides
): Promise<
  | { error: { status: number; message: string } }
  | {
      lidarrSettings: LidarrSettings;
      lidarr: ReturnType<typeof createLidarrClient>;
      qualityProfileId: number;
      metadataProfileId: number;
      rootFolderPath: string;
      tags: number[];
      searchNow: boolean;
    }
> => {
  const user = req.user;

  if (
    !user?.hasPermission([Permission.REQUEST, Permission.REQUEST_MUSIC], {
      type: 'or',
    })
  ) {
    return {
      error: {
        status: 403,
        message: 'You do not have permission to request music.',
      },
    };
  }

  const canOverride = user.hasPermission(
    [Permission.REQUEST_ADVANCED, Permission.MANAGE_REQUESTS],
    { type: 'or' }
  );
  const lidarrSettings =
    canOverride && overrides.serverId !== undefined
      ? getSettings().lidarr.find((server) => server.id === overrides.serverId)
      : getDefaultLidarr();

  if (!lidarrSettings) {
    return {
      error: { status: 404, message: 'No Lidarr server is configured.' },
    };
  }

  const lidarr = createLidarrClient(lidarrSettings);
  const tags = [
    ...((canOverride ? overrides.tags : undefined) ??
      lidarrSettings.tags ??
      []),
  ];

  if (lidarrSettings.tagRequests) {
    const lidarrTags = await lidarr.getTags();
    const label = `${user.id}-${sanitizeDisplayName(user.displayName)}`;
    let userTag =
      lidarrTags.find((tag) => tag.label.startsWith(`${user.id} - `)) ??
      lidarrTags.find((tag) => tag.label.startsWith(`${user.id}-`));

    if (!userTag) {
      logger.info('Requester has no active tag. Creating new', {
        label: 'Lidarr',
        userId: user.id,
        newTag: label,
      });
      userTag = await lidarr.createTag({ label });
    }

    if (userTag.id && !tags.includes(userTag.id)) {
      tags.push(userTag.id);
    }
  }

  return {
    lidarrSettings,
    lidarr,
    qualityProfileId:
      (canOverride ? overrides.profileId : undefined) ??
      lidarrSettings.activeProfileId,
    metadataProfileId:
      (canOverride ? overrides.metadataProfileId : undefined) ??
      lidarrSettings.activeMetadataProfileId,
    rootFolderPath:
      (canOverride ? overrides.rootFolder : undefined) ??
      lidarrSettings.activeDirectory,
    tags,
    searchNow: !lidarrSettings.preventSearch,
  };
};

/** An artist's page: bio, links and full discography. */
musicRoutes.get<{ foreignArtistId: string }, MusicArtistDetails>(
  '/artist/:foreignArtistId',
  async (req, res, next) => {
    const { foreignArtistId } = req.params;
    const lidarrSettings = getDefaultLidarr();

    if (!lidarrSettings) {
      return next({ status: 404, message: 'No Lidarr server is configured.' });
    }

    try {
      const blocklisted = await isArtistBlocklisted(foreignArtistId);
      const isAdmin = !!req.user?.hasPermission(Permission.ADMIN);

      // Only admins can see a blocklisted artist (to unblock it).
      if (blocklisted && !isAdmin) {
        return next({ status: 404, message: 'Artist not found.' });
      }

      const context = await createDiscoveryContext(
        lidarrSettings,
        !!req.user?.hasPermission(Permission.MANAGE_REQUESTS)
      );
      const [details, downloads, requests] = await Promise.all([
        getArtistDetails(context, foreignArtistId),
        getMusicDownloads(context.lidarr),
        getArtistRequests(req, foreignArtistId),
      ]);

      return res.status(200).json(
        attachDownloads(
          {
            ...details,
            requests,
            artist: {
              ...details.artist,
              blocklisted: blocklisted || undefined,
            },
          },
          downloads
        )
      );
    } catch (e) {
      if (e.message === 'Artist not found') {
        return next({ status: 404, message: 'Artist not found.' });
      }

      logger.error('Failed to load artist details', {
        label: 'Music Discovery',
        foreignArtistId,
        errorMessage: e.message,
      });

      return next({ status: 500, message: 'Unable to load artist.' });
    }
  }
);

musicRoutes.post<never, MusicArtistResult, MusicArtistAddBody>(
  '/artist',
  async (req, res, next) => {
    const {
      foreignArtistId,
      monitor = 'all',
      monitorNewItems = 'all',
    } = req.body;

    if (!foreignArtistId || typeof foreignArtistId !== 'string') {
      return next({ status: 400, message: 'foreignArtistId is required.' });
    }

    if (
      !LIDARR_MONITOR_OPTIONS.includes(monitor) ||
      !LIDARR_MONITOR_NEW_ITEMS_OPTIONS.includes(monitorNewItems)
    ) {
      return next({ status: 400, message: 'Invalid monitor option.' });
    }

    try {
      if (await isArtistBlocklisted(foreignArtistId)) {
        return next({ status: 403, message: 'This artist is blocklisted.' });
      }

      const prepared = await prepareLidarrRequest(req, req.body);

      if ('error' in prepared) {
        return next(prepared.error);
      }

      const { lidarr, lidarrSettings, ...options } = prepared;
      const artist = await lidarr.addArtist({
        ...options,
        foreignArtistId,
        monitor,
        monitorNewItems,
      });

      await recordMusicRequest(req, {
        foreignArtistId,
        artistName: artist.artistName,
        serverId: lidarrSettings.id,
      });

      logger.info('Artist added to Lidarr', {
        label: 'Lidarr',
        userId: req.user?.id,
        artistName: artist.artistName,
        foreignArtistId,
        monitor,
      });

      return res
        .status(201)
        .json(
          mapArtist(
            artist,
            lidarrSettings,
            !!req.user?.hasPermission(Permission.MANAGE_REQUESTS)
          )
        );
    } catch (e) {
      logger.error('Failed to add artist to Lidarr', {
        label: 'API',
        errorMessage: e.message,
        foreignArtistId,
      });

      return next({
        status: 500,
        message: 'Unable to add artist to Lidarr.',
      });
    }
  }
);

musicRoutes.post<never, Partial<MusicAlbumResult>, MusicAlbumAddBody>(
  '/album',
  async (req, res, next) => {
    const { foreignAlbumId } = req.body;

    if (!foreignAlbumId || typeof foreignAlbumId !== 'string') {
      return next({ status: 400, message: 'foreignAlbumId is required.' });
    }

    try {
      const prepared = await prepareLidarrRequest(req, req.body);

      if ('error' in prepared) {
        return next(prepared.error);
      }

      const { lidarr, lidarrSettings, ...options } = prepared;
      const album = await lidarr.requestAlbum({
        ...options,
        foreignAlbumId,
        isArtistBlocked: isArtistBlocklisted,
      });
      const lidarrUrl = req.user?.hasPermission(Permission.MANAGE_REQUESTS)
        ? `${(
            lidarrSettings.externalUrl || LidarrAPI.buildUrl(lidarrSettings)
          ).replace(/\/$/, '')}/album/${foreignAlbumId}`
        : undefined;

      await recordMusicRequest(req, {
        foreignArtistId:
          album.artist?.foreignArtistId ?? req.body.foreignArtistId ?? '',
        artistName:
          album.artist?.artistName ?? req.body.artistName ?? 'Unknown artist',
        foreignAlbumId,
        albumTitle: album.title,
        serverId: lidarrSettings.id,
      });

      logger.info('Album requested in Lidarr', {
        label: 'Lidarr',
        userId: req.user?.id,
        albumTitle: album.title,
        foreignAlbumId,
      });

      return res.status(201).json({
        foreignAlbumId,
        title: album.title,
        inLidarr: true,
        monitored: true,
        hasFiles: (album.statistics?.trackFileCount ?? 0) > 0,
        lidarrUrl,
      });
    } catch (e) {
      logger.error('Failed to request album in Lidarr', {
        label: 'API',
        errorMessage: e.message,
        foreignAlbumId,
      });

      if (e.message === ARTIST_BLOCKLISTED) {
        return next({ status: 403, message: 'This artist is blocklisted.' });
      }

      return next({
        status: 500,
        message:
          e.message === 'Album not found in Lidarr metadata'
            ? "Lidarr doesn't know this release yet. Try again in a day or two."
            : 'Unable to request album in Lidarr.',
      });
    }
  }
);

/**
 * Music requests, newest first. Users see their own; anyone with Manage
 * Requests or View Requests sees everyone's (optionally filtered).
 */
musicRoutes.get<
  never,
  MusicRequestsResponse,
  never,
  { take?: string; skip?: string; requestedBy?: string; artist?: string }
>('/requests', async (req, res, next) => {
  const take = Math.min(Math.max(Number(req.query.take) || 20, 1), 100);
  const skip = Math.max(Number(req.query.skip) || 0, 0);
  const requestedBy = Number(req.query.requestedBy) || undefined;

  try {
    const where: Record<string, unknown> = {};

    if (canSeeAllMusicRequests(req)) {
      if (requestedBy) {
        where.requestedBy = { id: requestedBy };
      }
    } else {
      where.requestedBy = { id: req.user?.id };
    }

    if (typeof req.query.artist === 'string' && req.query.artist) {
      where.foreignArtistId = req.query.artist;
    }

    const [rows, total] = await dataSource
      .getRepository(MusicRequest)
      .findAndCount({
        where,
        order: { createdAt: 'DESC' },
        take,
        skip,
      });

    return res.status(200).json({
      pageInfo: {
        pages: Math.ceil(total / take),
        pageSize: take,
        results: total,
        page: Math.floor(skip / take) + 1,
      },
      results: await enrichMusicRequests(rows),
    });
  } catch (e) {
    logger.error('Failed to load music requests', {
      label: 'API',
      errorMessage: e.message,
    });

    return next({ status: 500, message: 'Unable to load music requests.' });
  }
});

/** Blocklisted artists. Managing the music blocklist is admin only. */
musicRoutes.get<never, MusicBlocklistResponse>(
  '/blocklist',
  isAuthenticated(Permission.ADMIN),
  async (_req, res, next) => {
    try {
      const rows = await dataSource
        .getRepository(MusicBlocklist)
        .find({ order: { createdAt: 'DESC' } });

      return res.status(200).json({
        results: rows.map((row) => ({
          id: row.id,
          foreignArtistId: row.foreignArtistId,
          artistName: row.artistName,
          createdAt: new Date(row.createdAt).toISOString(),
          user: row.user
            ? {
                id: row.user.id,
                displayName: row.user.displayName,
                avatar: row.user.avatar,
              }
            : undefined,
        })),
      });
    } catch (e) {
      logger.error('Failed to load the music blocklist', {
        label: 'API',
        errorMessage: e.message,
      });

      return next({ status: 500, message: 'Unable to load the blocklist.' });
    }
  }
);

musicRoutes.post<never, unknown, MusicBlocklistAddBody>(
  '/blocklist',
  isAuthenticated(Permission.ADMIN),
  async (req, res, next) => {
    const { foreignArtistId, artistName } = req.body;

    if (!foreignArtistId || !artistName) {
      return next({
        status: 400,
        message: 'foreignArtistId and artistName are required.',
      });
    }

    try {
      if (await isArtistBlocklisted(foreignArtistId)) {
        return next({ status: 412, message: 'Artist is already blocklisted.' });
      }

      await dataSource.getRepository(MusicBlocklist).save(
        new MusicBlocklist({
          foreignArtistId,
          artistName,
          user: req.user,
        })
      );

      logger.info('Artist added to the music blocklist', {
        label: 'API',
        userId: req.user?.id,
        artistName,
        foreignArtistId,
      });

      return res.status(201).send();
    } catch (e) {
      logger.error('Failed to blocklist artist', {
        label: 'API',
        errorMessage: e.message,
        foreignArtistId,
      });

      return next({ status: 500, message: 'Unable to blocklist artist.' });
    }
  }
);

musicRoutes.delete<{ foreignArtistId: string }>(
  '/blocklist/:foreignArtistId',
  isAuthenticated(Permission.ADMIN),
  async (req, res, next) => {
    try {
      const result = await dataSource
        .getRepository(MusicBlocklist)
        .delete({ foreignArtistId: req.params.foreignArtistId });

      if (!result.affected) {
        return next({ status: 404, message: 'Artist is not blocklisted.' });
      }

      logger.info('Artist removed from the music blocklist', {
        label: 'API',
        userId: req.user?.id,
        foreignArtistId: req.params.foreignArtistId,
      });

      return res.status(204).send();
    } catch (e) {
      logger.error('Failed to remove artist from the blocklist', {
        label: 'API',
        errorMessage: e.message,
        foreignArtistId: req.params.foreignArtistId,
      });

      return next({
        status: 500,
        message: 'Unable to remove artist from the blocklist.',
      });
    }
  }
);

export default musicRoutes;
