import type { LazyLibrarianSettings } from '@server/lib/settings';
import type { AxiosInstance } from 'axios';
import axios from 'axios';

/**
 * Minimal LazyLibrarian client (books, audiobooks, magazines). Everything is
 * `/api?apikey=…&cmd=…`; simple commands answer with plain text ("OK"),
 * others with JSON. Result fields are read defensively.
 */

export type BookFormat = 'eBook' | 'AudioBook';

export interface LazyLibrarianBookResult {
  bookId: string;
  title: string;
  author?: string;
  year?: string;
  coverUrl?: string;
  description?: string;
}

export interface LazyLibrarianBook {
  bookId: string;
  title?: string;
  author?: string;
  description?: string;
  coverUrl?: string;
  genre?: string;
  pages?: number;
  publisher?: string;
  rating?: number;
  year?: string;
  ebookStatus?: string;
  audioStatus?: string;
}

export interface LazyLibrarianIssue {
  hasFile: boolean;
}

const str = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim() : undefined;

const toNum = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v;

  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined;
};

export const buildLazyLibrarianUrl = (
  settings: LazyLibrarianSettings
): string =>
  `${settings.useSsl ? 'https' : 'http'}://${settings.hostname}:${
    settings.port
  }${settings.baseUrl ?? ''}/api`;

/** Statuses that mean the file is in the library. */
export const HAVE_STATUSES = new Set(['open', 'have']);

export default class LazyLibrarianAPI {
  private axios: AxiosInstance;

  constructor(settings: LazyLibrarianSettings, timeout = 45000) {
    this.axios = axios.create({
      baseURL: buildLazyLibrarianUrl(settings),
      params: { apikey: settings.apiKey },
      timeout,
      // Plain "OK" answers are not JSON.
      transformResponse: (data) => {
        if (typeof data !== 'string') {
          return data;
        }
        try {
          return JSON.parse(data);
        } catch {
          return data;
        }
      },
    });
  }

  private async command<T = unknown>(
    cmd: string,
    params: Record<string, unknown> = {}
  ): Promise<T> {
    try {
      const { data } = await this.axios.get('', { params: { cmd, ...params } });

      return data as T;
    } catch (e) {
      throw Object.assign(
        new Error(`[LazyLibrarian] ${cmd} failed: ${e.message}`, {
          cause: e,
        }),
        { unreachable: !e?.response }
      );
    }
  }

  /** Plain-text commands: anything but OK is the error message. */
  private async mustBeOk(cmd: string, params: Record<string, unknown>) {
    const answer = await this.command(cmd, params);

    if (answer !== 'OK') {
      throw new Error(
        `[LazyLibrarian] ${cmd} failed: ${
          typeof answer === 'string' ? answer : JSON.stringify(answer)
        }`
      );
    }
  }

  public async testConnection(): Promise<void> {
    const answer = await this.command('getVersion');

    if (typeof answer === 'string') {
      // An invalid key answers with a plain-text message.
      throw new Error(`[LazyLibrarian] Connection test failed: ${answer}`);
    }
  }

  public async findBook(name: string): Promise<LazyLibrarianBookResult[]> {
    const answer = await this.command<unknown>('findBook', { name });
    const rows = Array.isArray(answer) ? answer : [];

    return rows
      .map((r: Record<string, unknown>) => ({
        bookId: str(r.bookid) ?? str(r.BookID) ?? '',
        title: str(r.bookname) ?? str(r.BookName) ?? '',
        author: str(r.authorname) ?? str(r.AuthorName),
        year: (str(r.bookdate) ?? str(r.BookDate))?.slice(0, 4),
        coverUrl: str(r.bookimg) ?? str(r.BookImg),
        description: str(r.bookdesc) ?? str(r.BookDesc),
      }))
      .filter((r) => r.bookId && r.title);
  }

  /**
   * Adds the book to LazyLibrarian's database. LazyLibrarian does this in
   * the background and answers OK straight away, so wait until the book is
   * listed before using it.
   */
  public async addBook(
    bookId: string,
    { timeoutMs = 90000, intervalMs = 3000 } = {}
  ): Promise<void> {
    if ((await this.getAllBooks()).has(bookId)) {
      return;
    }

    await this.mustBeOk('addBook', { id: bookId });

    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));

      if ((await this.getAllBooks()).has(bookId)) {
        return;
      }
    }

    throw new Error(
      '[LazyLibrarian] the book was not added to its library in time'
    );
  }

  public queueBook(bookId: string, type: BookFormat): Promise<void> {
    return this.mustBeOk('queueBook', { id: bookId, type });
  }

  public searchBook(bookId: string, type: BookFormat): Promise<void> {
    return this.mustBeOk('searchBook', { id: bookId, type });
  }

  public async getAllBooks(): Promise<Map<string, LazyLibrarianBook>> {
    const answer = await this.command<unknown>('getAllBooks');
    const rows = Array.isArray(answer) ? answer : [];
    const books = new Map<string, LazyLibrarianBook>();

    for (const r of rows as Record<string, unknown>[]) {
      const bookId = str(r.BookID) ?? str(r.bookid);

      if (bookId) {
        books.set(bookId, {
          bookId,
          title: str(r.BookName) ?? str(r.bookname),
          author: str(r.AuthorName) ?? str(r.authorname),
          description: str(r.BookDesc) ?? str(r.bookdesc),
          coverUrl: str(r.BookImg) ?? str(r.bookimg),
          genre: str(r.BookGenre) ?? str(r.bookgenre),
          pages: toNum(r.BookPages ?? r.bookpages),
          publisher: str(r.BookPub) ?? str(r.bookpub),
          rating: toNum(r.BookRate ?? r.bookrate),
          year: (str(r.BookDate) ?? str(r.bookdate))?.slice(0, 4),
          ebookStatus: str(r.Status) ?? str(r.status),
          audioStatus: str(r.AudioStatus) ?? str(r.audiostatus),
        });
      }
    }

    return books;
  }

  public addMagazine(name: string): Promise<void> {
    return this.mustBeOk('addMagazine', { name });
  }

  public forceMagazineSearch(): Promise<void> {
    return this.mustBeOk('forceMagSearch', {});
  }

  public async getMagazineIssues(name: string): Promise<LazyLibrarianIssue[]> {
    const answer = await this.command<unknown>('getIssues', { name });
    const issues =
      answer && typeof answer === 'object' && 'issues' in answer
        ? (answer as { issues: unknown }).issues
        : [];

    return (Array.isArray(issues) ? issues : []).map(
      (i: Record<string, unknown>) => ({
        hasFile: !!(str(i.IssueFile) ?? str(i.issuefile)),
      })
    );
  }
}
