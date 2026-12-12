import Header from '@app/components/Common/Header';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import LibraryCard from '@app/components/Library/LibraryCard';
import TmdbTitleCard from '@app/components/TitleCard/TmdbTitleCard';
import useMediaAccess from '@app/hooks/useMediaAccess';
import defineMessages from '@app/utils/defineMessages';
import { downloadEtaMessages } from '@app/utils/downloadEta';
import type { LibraryRequestItem } from '@server/interfaces/api/libraryInterfaces';
import type { InProgressItem, InProgressPhase } from '@server/lib/inProgress';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

export const inProgressMessages = defineMessages('components.InProgress', {
  inProgress: 'In Progress',
  subtext:
    "Everything requested that isn't in the library yet, live from the download client.",
  downloading: 'Downloading',
  importing: 'Importing',
  searching: 'Searching',
  unreleased: 'Not Out Yet',
  inTheaters: 'In Theaters',
  notSent: 'Not Sent to Radarr/Sonarr',
  nothing: 'Nothing in progress right now.',
  reading: 'Comics, Books, Audiobooks & Magazines',
});

/** Comic, book, audiobook and magazine requests that are not in yet. */
export const useReadingInProgress = (refreshInterval: number) => {
  const mediaAccess = useMediaAccess();

  return useSWR<{ results: LibraryRequestItem[] }>(
    mediaAccess.library ? '/api/v1/library/requests?open=true&take=100' : null,
    { refreshInterval }
  );
};

/** The list behind the page and the sidebar count. */
export const useInProgress = (refreshInterval: number) =>
  useSWR<{ results: InProgressItem[] }>('/api/v1/downloads/active', {
    refreshInterval,
  });

const PHASES: InProgressPhase[] = [
  'downloading',
  'importing',
  'searching',
  'inTheaters',
  'unreleased',
  'notSent',
];

/** What a card in these groups says instead of "Searching…". */
const WAITING_LABELS: Partial<
  Record<InProgressPhase, keyof typeof downloadEtaMessages>
> = {
  unreleased: 'notReleased',
  inTheaters: 'inTheaters',
  notSent: 'notSent',
};

/**
 * Everything downloading, importing or still being searched for, as the
 * same title cards the rest of the app uses: each follows its own download
 * live, with the ring, season segments and ETA tag.
 */
const InProgress = () => {
  const intl = useIntl();
  // Phases change as downloads start and finish; the cards themselves
  // update live.
  const { data, error } = useInProgress(30 * 1000);
  const { data: reading } = useReadingInProgress(30 * 1000);
  const readingItems = reading?.results ?? [];
  const title = intl.formatMessage(inProgressMessages.inProgress);

  return (
    <>
      <PageTitle title={title} />
      <div className="mb-4">
        <Header subtext={intl.formatMessage(inProgressMessages.subtext)}>
          {title}
        </Header>
      </div>
      {!data && !error && <LoadingSpinner />}
      {data && data.results.length === 0 && readingItems.length === 0 && (
        <div className="mt-32 w-full text-center text-2xl text-gray-400">
          {intl.formatMessage(inProgressMessages.nothing)}
        </div>
      )}
      {PHASES.map((phase) => {
        const items = (data?.results ?? []).filter(
          (item) => item.phase === phase
        );

        if (items.length === 0) {
          return null;
        }

        const labelKey = WAITING_LABELS[phase];
        const waitingLabel = labelKey
          ? intl.formatMessage(downloadEtaMessages[labelKey])
          : undefined;

        return (
          <section key={phase} className="mb-8">
            <h3 className="mb-3 text-xl font-bold text-gray-200">
              {intl.formatMessage(inProgressMessages[phase])}
              <span className="ml-2 text-base font-medium text-gray-400">
                {items.length}
              </span>
            </h3>
            <ul className="cards-vertical">
              {items.map((item) => (
                <li key={`${item.mediaType}-${item.tmdbId}`}>
                  <TmdbTitleCard
                    id={item.id}
                    tmdbId={item.tmdbId}
                    type={item.mediaType}
                    canExpand
                    waitingLabel={waitingLabel}
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {readingItems.length > 0 && (
        <section className="mb-8">
          <h3 className="mb-3 text-xl font-bold text-gray-200">
            {intl.formatMessage(inProgressMessages.reading)}
            <span className="ml-2 text-base font-medium text-gray-400">
              {readingItems.length}
            </span>
          </h3>
          <ul className="cards-vertical">
            {readingItems.map((item) => (
              <li key={`reading-${item.id}`}>
                <LibraryCard
                  canExpand
                  item={{
                    kind: item.kind,
                    externalId: item.externalId,
                    title: item.title,
                    creator: item.creator,
                    year: item.year,
                    coverUrl: item.coverUrl,
                    status:
                      item.status === 'downloading'
                        ? 'processing'
                        : item.status === 'failed'
                          ? 'failed'
                          : 'requested',
                  }}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
};

export default InProgress;
