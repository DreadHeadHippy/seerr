export type LibraryKind = 'comic' | 'book' | 'audiobook' | 'magazine';

export type LibraryStatus =
  | 'pending'
  | 'searching'
  | 'downloading'
  | 'available'
  | 'failed';

export interface LibraryResult {
  kind: LibraryKind;
  externalId: string;
  title: string;
  creator?: string;
  year?: string;
  coverUrl?: string;
  description?: string;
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
  createdAt: string;
  requestedBy?: { id: number; displayName: string; avatar?: string };
}
