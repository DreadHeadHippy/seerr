import Header from '@app/components/Common/Header';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import LibraryCard from '@app/components/Library/LibraryCard';
import LibrarySlider from '@app/components/Library/LibrarySlider';
import { encodeURIExtraParams } from '@app/hooks/useDiscover';
import useSettings from '@app/hooks/useSettings';
import defineMessages from '@app/utils/defineMessages';
import type {
  LibraryResult,
  LibraryRow,
} from '@server/interfaces/api/libraryInterfaces';
import { useRouter } from 'next/router';
import { useState } from 'react';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

type Kind = LibraryResult['kind'];

const messages = defineMessages('components.Library', {
  title: 'Reading',
  comic: 'Comics',
  book: 'Books',
  audiobook: 'Audiobooks',
  magazine: 'Magazines',
  searchResults: 'Search Results',
  noResults: 'No results.',
  nothingYet:
    'Nothing to show yet. Search for a title above, or request something to get started.',
  bookFormatNote: 'Books are requested as EPUB where available.',
  magazineNote:
    'Type a magazine title as it is published in the top search bar.',
  browseNote: 'Suggestions come from Open Library.',
});

const Library = () => {
  const intl = useIntl();
  const router = useRouter();
  const { currentSettings } = useSettings();
  const kinds: Kind[] = [
    ...(currentSettings.comicsEnabled ? (['comic'] as const) : []),
    ...(currentSettings.booksEnabled
      ? (['book', 'audiobook', 'magazine'] as const)
      : []),
  ];
  const [kind, setKind] = useState<Kind | undefined>(undefined);
  const activeKind = kind && kinds.includes(kind) ? kind : kinds[0];
  // The top bar search keeps the query in the URL, as it does on Music.
  const query =
    typeof router.query.query === 'string' ? router.query.query.trim() : '';

  const { data: results, error: searchError } = useSWR<LibraryResult[]>(
    activeKind && query
      ? `/api/v1/library/search?kind=${activeKind}&query=${encodeURIExtraParams(
          query
        )}`
      : null,
    { revalidateOnFocus: false }
  );
  const { data: rows } = useSWR<LibraryRow[]>(
    activeKind && !query ? `/api/v1/library/browse?kind=${activeKind}` : null,
    { revalidateOnFocus: false, refreshInterval: 30000 }
  );

  const title = intl.formatMessage(messages.title);

  return (
    <>
      <PageTitle title={title} />
      <div className="mb-4 mt-1">
        <Header>{title}</Header>
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        {kinds.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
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
      {activeKind === 'magazine' && (
        <p className="mb-3 text-sm text-gray-400">
          {intl.formatMessage(messages.magazineNote)}
        </p>
      )}

      {query ? (
        <>
          <div className="slider-header">
            <div className="slider-title">
              <span>{intl.formatMessage(messages.searchResults)}</span>
            </div>
          </div>
          {!results && !searchError && <LoadingSpinner />}
          {searchError && (
            <p className="text-red-400">
              {intl.formatMessage(messages.noResults)}
            </p>
          )}
          {results && results.length === 0 && (
            <p className="text-gray-400">
              {intl.formatMessage(messages.noResults)}
            </p>
          )}
          {results && results.length > 0 && (
            <ul className="cards-vertical">
              {results.map((item) => (
                <li key={`${item.kind}-${item.externalId}`}>
                  <LibraryCard item={item} canExpand />
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          {!rows && <LoadingSpinner />}
          {rows && rows.length === 0 && (
            <p className="text-gray-400">
              {intl.formatMessage(messages.nothingYet)}
            </p>
          )}
          {rows?.map((row) => (
            <LibrarySlider key={row.id} row={row} />
          ))}
          {rows &&
            rows.length > 0 &&
            (activeKind === 'book' || activeKind === 'audiobook') && (
              <p className="mt-2 text-xs text-gray-500">
                {intl.formatMessage(messages.browseNote)}
              </p>
            )}
        </>
      )}
    </>
  );
};

export default Library;
