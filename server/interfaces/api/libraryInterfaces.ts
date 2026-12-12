export type LibraryKind = 'comic' | 'book' | 'audiobook' | 'magazine';

export type LibraryStatus =
  | 'pending'
  | 'searching'
  | 'downloading'
  | 'available'
  | 'failed';

/** How a title stands, as Movies, Series and Music show it on a card. */
export type LibraryItemStatus =
  | 'available'
  | 'partial'
  | 'processing'
  | 'requested'
  | 'failed';

export interface LibraryResult {
  kind: LibraryKind;
  externalId: string;
  title: string;
  creator?: string;
  year?: string;
  coverUrl?: string;
  description?: string;
  status?: LibraryItemStatus;
}

export interface LibraryRow {
  id: string;
  title: string;
  items: LibraryResult[];
}

export interface LibraryDetail extends LibraryResult {
  subjects: string[];
  pages?: number;
  publisher?: string;
  rating?: number;
  issueCount?: number;
  issuesDownloaded?: number;
  requests: LibraryRequestItem[];
}

export interface LibraryRequestItem {
  id: number;
  kind: LibraryKind;
  externalId: string;
  title: string;
  creator?: string;
  year?: string;
  coverUrl?: string;
  status: LibraryStatus;
  attempts: number;
  lastError?: string;
  nextAttemptAt?: string;
  /** 0-100 while Kapowarr reports a download. */
  progress?: number;
  createdAt: string;
  requestedBy?: { id: number; displayName: string; avatar?: string };
}
