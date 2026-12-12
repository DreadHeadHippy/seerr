import axios from 'axios';

/**
 * Open Library (public, no key) is only used to fill the browse view for
 * books. Requests still go through LazyLibrarian.
 */
export interface BrowseRow {
  id: string;
  title: string;
  items: {
    externalId: string;
    title: string;
    creator?: string;
    year?: string;
    coverUrl?: string;
  }[];
}

const BASE = 'https://openlibrary.org';
const CACHE_MS = 60 * 60 * 1000;

const SUBJECTS: { id: string; title: string; subject: string }[] = [
  { id: 'fantasy', title: 'Fantasy', subject: 'fantasy' },
  { id: 'scifi', title: 'Science fiction', subject: 'science_fiction' },
  {
    id: 'mystery',
    title: 'Mystery',
    subject: 'mystery_and_detective_stories',
  },
  { id: 'thriller', title: 'Thrillers', subject: 'thrillers' },
  { id: 'romance', title: 'Romance', subject: 'romance' },
  { id: 'horror', title: 'Horror', subject: 'horror' },
];

const cover = (id?: number) =>
  id ? `https://covers.openlibrary.org/b/id/${id}-M.jpg` : undefined;

let cache: { at: number; rows: BrowseRow[] } | undefined;

const get = async <T>(path: string): Promise<T> =>
  (await axios.get<T>(`${BASE}${path}`, { timeout: 10000 })).data;

const trending = async (): Promise<BrowseRow> => {
  const data = await get<{
    works?: {
      key: string;
      title: string;
      author_name?: string[];
      first_publish_year?: number;
      cover_i?: number;
    }[];
  }>('/trending/daily.json?limit=30');

  return {
    id: 'trending',
    title: 'Trending',
    items: (data.works ?? []).map((w) => ({
      externalId: `ol:${w.key}`,
      title: w.title,
      creator: w.author_name?.[0],
      year: w.first_publish_year ? String(w.first_publish_year) : undefined,
      coverUrl: cover(w.cover_i),
    })),
  };
};

const bySubject = async (s: (typeof SUBJECTS)[number]): Promise<BrowseRow> => {
  const data = await get<{
    works?: {
      key: string;
      title: string;
      authors?: { name: string }[];
      first_publish_year?: number;
      cover_id?: number;
    }[];
  }>(`/subjects/${s.subject}.json?limit=24`);

  return {
    id: s.id,
    title: s.title,
    items: (data.works ?? []).map((w) => ({
      externalId: `ol:${w.key}`,
      title: w.title,
      creator: w.authors?.[0]?.name,
      year: w.first_publish_year ? String(w.first_publish_year) : undefined,
      coverUrl: cover(w.cover_id),
    })),
  };
};

/** Rows that fail to load are left out; the rest are still returned. */
export const getBrowseRows = async (): Promise<BrowseRow[]> => {
  if (cache && Date.now() - cache.at < CACHE_MS) {
    return cache.rows;
  }

  const settled = await Promise.allSettled([
    trending(),
    ...SUBJECTS.map(bySubject),
  ]);
  const rows = settled
    .flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
    .filter((r) => r.items.length > 0);

  if (rows.length > 0) {
    cache = { at: Date.now(), rows };
  }

  return rows;
};

export interface WorkInfo {
  description?: string;
  subjects: string[];
  year?: string;
  coverUrl?: string;
}

/** Description and subjects for a work key such as /works/OL123W. */
export const getWork = async (key: string): Promise<WorkInfo> => {
  if (!/^\/works\/OL\w+$/.test(key)) {
    throw new Error('Not an Open Library work key');
  }

  const work = await get<{
    description?: string | { value?: string };
    subjects?: string[];
    first_publish_date?: string;
    covers?: number[];
  }>(`${key}.json`);
  const description =
    typeof work.description === 'string'
      ? work.description
      : work.description?.value;

  return {
    description: description?.split('\r\n----------')[0].trim() || undefined,
    subjects: (work.subjects ?? []).slice(0, 12),
    year: work.first_publish_date?.match(/\d{4}/)?.[0],
    coverUrl: cover(work.covers?.find((c) => c > 0)),
  };
};
