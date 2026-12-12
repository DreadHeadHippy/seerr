import { MediaStatus } from '@server/constants/media';
import type {
  LibraryItemStatus,
  LibraryResult,
} from '@server/interfaces/api/libraryInterfaces';
import axios from 'axios';
import { useState } from 'react';
import { useSWRConfig } from 'swr';

export type LibraryKindName = LibraryResult['kind'];

/** One page for every title, like /movie/123 and /music/artist/123. */
export const libraryHref = (
  item: Pick<LibraryResult, 'kind' | 'externalId' | 'title' | 'creator'>
): string => {
  const params = new URLSearchParams({
    kind: item.kind,
    id: item.externalId,
    title: item.title,
  });

  if (item.creator) {
    params.set('creator', item.creator);
  }

  return `/library/item?${params.toString()}`;
};

/** The same badges the movie, series and music cards use. */
export const toMediaStatus = (
  status?: LibraryItemStatus
): MediaStatus | undefined => {
  switch (status) {
    case 'available':
      return MediaStatus.AVAILABLE;
    case 'partial':
      return MediaStatus.PARTIALLY_AVAILABLE;
    case 'processing':
      return MediaStatus.PROCESSING;
    case 'requested':
    case 'failed':
      return MediaStatus.PENDING;
    default:
      return undefined;
  }
};

/** Sends a request and refreshes every library list that shows it. */
export const useLibraryRequest = () => {
  const { mutate } = useSWRConfig();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sent, setSent] = useState<Set<string>>(new Set());

  const request = async (item: LibraryResult): Promise<boolean> => {
    setBusy(true);
    setFailed(false);

    try {
      await axios.post('/api/v1/library/request', item);
      setSent((current) => new Set(current).add(item.externalId));
      await mutate(
        (key) => typeof key === 'string' && key.startsWith('/api/v1/library/')
      );

      return true;
    } catch {
      setFailed(true);

      return false;
    } finally {
      setBusy(false);
    }
  };

  return { request, busy, failed, sent };
};
