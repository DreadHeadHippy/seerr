import type { KapowarrSettings } from '@server/lib/settings';
import type { AxiosInstance } from 'axios';
import axios from 'axios';

/**
 * Minimal Kapowarr client (comics). Paths follow Kapowarr's own API
 * (`/api/...?api_key=`); responses are wrapped as `{ error, result }`.
 * Read results defensively: Kapowarr does not publish response schemas.
 */

export interface KapowarrSearchResult {
  comicvineId: number;
  title: string;
  year?: number;
  volumeNumber?: number;
  publisher?: string;
  issueCount?: number;
  description?: string;
  coverUrl?: string;
}

export interface KapowarrVolume {
  id: number;
  comicvineId?: number;
  title?: string;
  year?: number;
  publisher?: string;
  description?: string;
  issueCount: number;
  issuesDownloaded: number;
}

export interface KapowarrQueueItem {
  volumeId?: number;
  state?: string;
  /** 0-100, when Kapowarr reports it. */
  progress?: number;
  sizeBytes?: number;
  speedBytesPerSecond?: number;
}

interface Envelope<T> {
  error: string | null;
  result: T;
}

const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v ? v : undefined;
const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};

export const buildKapowarrUrl = (settings: KapowarrSettings): string =>
  `${settings.useSsl ? 'https' : 'http'}://${settings.hostname}:${
    settings.port
  }${settings.baseUrl ?? ''}/api`;

export default class KapowarrAPI {
  private axios: AxiosInstance;

  constructor(settings: KapowarrSettings, timeout = 20000) {
    this.axios = axios.create({
      baseURL: buildKapowarrUrl(settings),
      params: { api_key: settings.apiKey },
      timeout,
    });
  }

  private async unwrap<T>(
    request: Promise<{ data: Envelope<T> }>,
    action: string
  ): Promise<T> {
    try {
      const { data } = await request;

      if (data?.error) {
        throw new Error(String(data.error));
      }

      return data.result;
    } catch (e) {
      const apiError = e?.response?.data?.error;
      throw Object.assign(
        new Error(`[Kapowarr] ${action} failed: ${apiError ?? e.message}`, {
          cause: e,
        }),
        { unreachable: !e?.response && !apiError }
      );
    }
  }

  /** Validates reachability and the API key. */
  public async testConnection(): Promise<void> {
    await this.unwrap(this.axios.post('/auth/check'), 'Connection test');
  }

  public async getRootFolders(): Promise<{ id: number; folder: string }[]> {
    const folders = await this.unwrap<{ id: number; folder: string }[]>(
      this.axios.get('/rootfolder'),
      'Loading root folders'
    );

    return folders ?? [];
  }

  public async search(query: string): Promise<KapowarrSearchResult[]> {
    const results = await this.unwrap<Record<string, unknown>[]>(
      this.axios.get('/volumes/search', { params: { query } }),
      'Search'
    );

    return (results ?? [])
      .map((r) => ({
        comicvineId: num(r.comicvine_id) ?? NaN,
        title: str(r.title) ?? '',
        year: num(r.year),
        volumeNumber: num(r.volume_number),
        publisher: str(r.publisher),
        issueCount: num(r.issue_count),
        description: str(r.description),
        coverUrl: str(r.cover_link) ?? str(r.cover),
      }))
      .filter((r) => Number.isFinite(r.comicvineId) && r.title);
  }

  /** Adds a volume (Kapowarr searches for it straight away). */
  public async addVolume(
    comicvineId: number,
    rootFolderId: number
  ): Promise<number> {
    const result = await this.unwrap<Record<string, unknown>>(
      this.axios.post('/volumes', {
        comicvine_id: comicvineId,
        root_folder_id: rootFolderId,
        monitor: true,
        auto_search: true,
      }),
      'Adding volume'
    );
    const id = num(result?.id);

    if (id === undefined) {
      throw new Error('[Kapowarr] Adding volume returned no id');
    }

    return id;
  }

  public async getVolumes(): Promise<KapowarrVolume[]> {
    const volumes = await this.unwrap<Record<string, unknown>[]>(
      this.axios.get('/volumes'),
      'Loading volumes'
    );

    return (volumes ?? [])
      .map(toVolume)
      .filter((v): v is KapowarrVolume => !!v);
  }

  public async getVolume(id: number): Promise<KapowarrVolume | undefined> {
    const volume = await this.unwrap<Record<string, unknown>>(
      this.axios.get(`/volumes/${id}`),
      'Loading volume'
    );

    return toVolume(volume);
  }

  /** Starts another automatic search for a volume's missing issues. */
  public async searchVolume(volumeId: number): Promise<void> {
    await this.unwrap(
      this.axios.post('/system/tasks', {
        cmd: 'auto_search',
        volume_id: volumeId,
      }),
      'Starting search'
    );
  }

  /** The cover image of a volume in Kapowarr, as a stream. */
  public async getCover(volumeId: number) {
    return this.axios.get(`/volumes/${volumeId}/cover`, {
      responseType: 'stream',
    });
  }

  public async getQueue(): Promise<KapowarrQueueItem[]> {
    const queue = await this.unwrap<Record<string, unknown>[]>(
      this.axios.get('/activity/queue'),
      'Loading queue'
    );

    return (queue ?? []).map((item) => ({
      volumeId: num(item.volume_id),
      state: str(item.state) ?? str(item.status),
      progress: num(item.progress),
      sizeBytes: num(item.size),
      speedBytesPerSecond: num(item.speed),
    }));
  }
}

const toVolume = (v: Record<string, unknown>): KapowarrVolume | undefined => {
  const id = num(v?.id);

  if (id === undefined) {
    return undefined;
  }

  return {
    id,
    comicvineId: num(v.comicvine_id),
    title: str(v.title),
    year: num(v.year),
    publisher: str(v.publisher),
    description: str(v.description),
    issueCount: num(v.issue_count) ?? 0,
    issuesDownloaded: num(v.issues_downloaded) ?? 0,
  };
};
