import Badge from '@app/components/Common/Badge';
import Button from '@app/components/Common/Button';
import Header from '@app/components/Common/Header';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import useSettings from '@app/hooks/useSettings';
import defineMessages from '@app/utils/defineMessages';
import type {
  LibraryRequestItem,
  LibraryResult,
} from '@server/interfaces/api/libraryInterfaces';
import axios from 'axios';
import { useState } from 'react';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

type Kind = LibraryResult['kind'];

const messages = defineMessages('components.Library', {
  title: 'Comics, Books, Audiobooks & Magazines',
  comic: 'Comics',
  book: 'Books',
  audiobook: 'Audiobooks',
  magazine: 'Magazines',
  searchPlaceholder: 'Search by title',
  magazinePlaceholder: 'Magazine title, as it is published',
  search: 'Search',
  request: 'Request',
  requested: 'Requested',
  requestFailed: 'The request could not be saved.',
  noResults: 'No results.',
  searchFailed: 'The search could not be completed. Please try again.',
  bookFormatNote: 'Books are requested as EPUB where available.',
  requests: 'Requests',
  noRequests: 'Nothing requested yet.',
  retry: 'Retry',
  remove: 'Remove',
  by: 'by {creator}',
  pending: 'Waiting to send',
  searching: 'Searching',
  downloading: 'Downloading',
  available: 'Available',
  failed: 'Not found yet',
  retryAt: 'Next try {when}',
  browse: 'Browse',
  browseNote: 'Suggestions come from Open Library. Search for anything else.',
  requestLookupFailed:
    'That title could not be requested. Try searching for it.',
});

const STATUS_TYPE: Record<
  LibraryRequestItem['status'],
  'default' | 'primary' | 'success' | 'warning' | 'danger'
> = {
  pending: 'default',
  searching: 'primary',
  downloading: 'primary',
  available: 'success',
  failed: 'warning',
};

const Library = () => {
  const intl = useIntl();
  const { currentSettings } = useSettings();
  const kinds: Kind[] = [
    ...(currentSettings.comicsEnabled ? (['comic'] as const) : []),
    ...(currentSettings.booksEnabled
      ? (['book', 'audiobook', 'magazine'] as const)
      : []),
  ];
  const [kind, setKind] = useState<Kind | undefined>(undefined);
  const activeKind = kind && kinds.includes(kind) ? kind : kinds[0];
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LibraryResult[] | undefined>();
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [sent, setSent] = useState<Set<string>>(new Set());

  const { data: requests, mutate } = useSWR<{
    results: LibraryRequestItem[];
  }>('/api/v1/library/requests?take=50', { refreshInterval: 15000 });

  const search = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!activeKind || !query.trim()) {
      return;
    }

    setSearching(true);
    setError(undefined);

    try {
      const { data } = await axios.get<LibraryResult[]>(
        '/api/v1/library/search',
        { params: { kind: activeKind, query: query.trim() } }
      );
      setResults(data);
    } catch {
      setResults(undefined);
      setError(intl.formatMessage(messages.searchFailed));
    } finally {
      setSearching(false);
    }
  };

  const browsable = activeKind === 'book' || activeKind === 'audiobook';
  const { data: browseRows } = useSWR<
    {
      id: string;
      title: string;
      items: Omit<LibraryResult, 'kind'>[];
    }[]
  >(browsable ? `/api/v1/library/browse?kind=${activeKind}` : null, {
    revalidateOnFocus: false,
  });

  const request = async (result: LibraryResult) => {
    const key = `${result.kind}:${result.externalId}`;

    try {
      await axios.post('/api/v1/library/request', result);
      setSent((current) => new Set(current).add(key));
      mutate();
    } catch {
      setError(
        intl.formatMessage(
          result.externalId.startsWith('ol:')
            ? messages.requestLookupFailed
            : messages.requestFailed
        )
      );
    }
  };

  const retry = async (id: number) => {
    await axios.post(`/api/v1/library/requests/${id}/retry`);
    mutate();
  };

  const remove = async (id: number) => {
    await axios.delete(`/api/v1/library/requests/${id}`);
    mutate();
  };

  const alreadyRequested = (result: LibraryResult) =>
    sent.has(`${result.kind}:${result.externalId}`) ||
    !!requests?.results.some(
      (r) => r.kind === result.kind && r.externalId === result.externalId
    );

  return (
    <>
      <PageTitle title={intl.formatMessage(messages.title)} />
      <div className="mb-5 mt-1">
        <Header>{intl.formatMessage(messages.title)}</Header>
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        {kinds.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              setKind(k);
              setResults(undefined);
              setError(undefined);
            }}
            className={`rounded-full border px-3 py-1 text-sm font-medium transition duration-150 ${
              activeKind === k
                ? 'border-indigo-500 bg-indigo-600 text-white'
                : 'border-gray-600 bg-gray-800 text-gray-300 hover:border-gray-500 hover:bg-gray-700'
            }`}
          >
            {intl.formatMessage(messages[k])}
          </button>
        ))}
      </div>
      {activeKind === 'book' && (
        <p className="mb-3 text-sm text-gray-400">
          {intl.formatMessage(messages.bookFormatNote)}
        </p>
      )}
      <form onSubmit={search} className="mb-6 flex gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={intl.formatMessage(
            activeKind === 'magazine'
              ? messages.magazinePlaceholder
              : messages.searchPlaceholder
          )}
          className="flex-1"
        />
        <Button buttonType="primary" type="submit" disabled={searching}>
          {intl.formatMessage(messages.search)}
        </Button>
      </form>
      {error && <p className="mb-4 text-red-400">{error}</p>}
      {searching && <LoadingSpinner />}
      {results && results.length === 0 && (
        <p className="mb-6 text-gray-400">
          {intl.formatMessage(messages.noResults)}
        </p>
      )}
      {results && results.length > 0 && (
        <ul className="mb-10 divide-y divide-gray-700 rounded-lg bg-gray-800">
          {results.map((result) => (
            <li
              key={`${result.kind}:${result.externalId}`}
              className="flex items-center gap-4 p-3"
            >
              {result.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={result.coverUrl}
                  alt=""
                  className="h-20 w-14 flex-shrink-0 rounded object-cover"
                  loading="lazy"
                />
              ) : (
                <div className="h-20 w-14 flex-shrink-0 rounded bg-gray-700" />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-white">
                  {result.title}
                  {result.year ? ` (${result.year})` : ''}
                </div>
                {result.creator && (
                  <div className="truncate text-sm text-gray-400">
                    {intl.formatMessage(messages.by, {
                      creator: result.creator,
                    })}
                  </div>
                )}
              </div>
              <Button
                buttonType="primary"
                disabled={alreadyRequested(result)}
                onClick={() => request(result)}
              >
                {intl.formatMessage(
                  alreadyRequested(result)
                    ? messages.requested
                    : messages.request
                )}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {!results && browsable && browseRows && browseRows.length > 0 && (
        <div className="mb-10">
          <h2 className="mb-1 text-xl font-semibold text-white">
            {intl.formatMessage(messages.browse)}
          </h2>
          <p className="mb-3 text-sm text-gray-400">
            {intl.formatMessage(messages.browseNote)}
          </p>
          {browseRows.map((row) => (
            <div key={row.id} className="mb-6">
              <h3 className="mb-2 text-lg font-semibold text-gray-200">
                {row.title}
              </h3>
              <ul className="flex gap-3 overflow-x-auto pb-2">
                {row.items.map((item) => {
                  const result: LibraryResult = {
                    ...item,
                    kind: activeKind as Kind,
                  };
                  const done = sent.has(`${result.kind}:${result.externalId}`);

                  return (
                    <li
                      key={item.externalId}
                      className="w-36 flex-shrink-0 rounded-lg bg-gray-800 p-2"
                    >
                      {item.coverUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.coverUrl}
                          alt=""
                          className="mb-2 h-48 w-full rounded object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="mb-2 h-48 w-full rounded bg-gray-700" />
                      )}
                      <div className="truncate text-sm font-semibold text-white">
                        {item.title}
                      </div>
                      <div className="mb-2 truncate text-xs text-gray-400">
                        {item.creator}
                      </div>
                      <Button
                        buttonType="primary"
                        className="w-full"
                        disabled={done}
                        onClick={() => request(result)}
                      >
                        {intl.formatMessage(
                          done ? messages.requested : messages.request
                        )}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
      <h2 className="mb-3 text-xl font-semibold text-white">
        {intl.formatMessage(messages.requests)}
      </h2>
      {!requests && <LoadingSpinner />}
      {requests && requests.results.length === 0 && (
        <p className="text-gray-400">
          {intl.formatMessage(messages.noRequests)}
        </p>
      )}
      {requests && requests.results.length > 0 && (
        <ul className="divide-y divide-gray-700 rounded-lg bg-gray-800">
          {requests.results.map((item) => (
            <li key={item.id} className="flex items-center gap-4 p-3">
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-white">
                  {item.title}
                  {item.year ? ` (${item.year})` : ''}
                </div>
                <div className="truncate text-sm text-gray-400">
                  {intl.formatMessage(messages[item.kind])}
                  {item.requestedBy ? ` · ${item.requestedBy.displayName}` : ''}
                </div>
                {item.status !== 'available' && item.lastError && (
                  <div className="text-sm text-yellow-400">
                    {item.lastError}
                    {item.nextAttemptAt &&
                      ` ${intl.formatMessage(messages.retryAt, {
                        when: intl.formatDate(item.nextAttemptAt, {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        } as Intl.DateTimeFormatOptions),
                      })}`}
                  </div>
                )}
              </div>
              <Badge badgeType={STATUS_TYPE[item.status]}>
                {intl.formatMessage(messages[item.status])}
              </Badge>
              {item.status !== 'available' && (
                <Button onClick={() => retry(item.id)}>
                  {intl.formatMessage(messages.retry)}
                </Button>
              )}
              <Button buttonType="danger" onClick={() => remove(item.id)}>
                {intl.formatMessage(messages.remove)}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
};

export default Library;
