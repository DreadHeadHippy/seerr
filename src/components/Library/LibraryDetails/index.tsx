import Badge from '@app/components/Common/Badge';
import Button from '@app/components/Common/Button';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import { useLibraryRequest } from '@app/components/Library/shared';
import { Permission, useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import ErrorPage from '@app/pages/_error';
import defineMessages from '@app/utils/defineMessages';
import { ArrowDownTrayIcon, ArrowPathIcon } from '@heroicons/react/24/outline';
import type {
  LibraryDetail,
  LibraryItemStatus,
} from '@server/interfaces/api/libraryInterfaces';
import axios from 'axios';
import { useRouter } from 'next/router';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages('components.Library.LibraryDetails', {
  comic: 'Comic',
  book: 'Book',
  audiobook: 'Audiobook',
  magazine: 'Magazine',
  by: 'by {creator}',
  issues: '{downloaded} of {total} issues in the library',
  issuesOnly: '{total} issues',
  pages: '{count} pages',
  publisher: 'Publisher',
  rating: 'Rating',
  subjects: 'Subjects',
  noDescription: 'No description is available for this title.',
  requests: 'Requests',
  noRequests: 'Nobody has requested this yet.',
  retry: 'Retry',
  retryAt: 'Next try {when}',
  downloadingPercent: 'Downloading {percent}%',
  requestFailed: 'The request could not be saved.',
  statusPartial: 'Partially Available',
  statusRequested: 'Requested',
  statusNotFound: 'Not found yet',
});

const STATUS_BADGE: Record<
  LibraryItemStatus,
  'success' | 'primary' | 'warning' | 'default'
> = {
  available: 'success',
  partial: 'success',
  processing: 'primary',
  requested: 'warning',
  failed: 'warning',
};

const LibraryDetails = () => {
  const intl = useIntl();
  const router = useRouter();
  const { hasPermission } = useUser();
  const { request, busy, failed, sent } = useLibraryRequest();
  const { kind, id, title, creator } = router.query;
  const ready = typeof kind === 'string' && typeof id === 'string';
  const params = new URLSearchParams();

  if (ready) {
    params.set('kind', kind);
    params.set('id', id);

    if (typeof title === 'string') {
      params.set('title', title);
    }

    if (typeof creator === 'string') {
      params.set('creator', creator);
    }
  }

  const { data, error, mutate } = useSWR<LibraryDetail>(
    ready ? `/api/v1/library/item?${params.toString()}` : null,
    { revalidateOnFocus: false, refreshInterval: 15000 }
  );

  if (error) {
    return <ErrorPage statusCode={error?.response?.status ?? 500} />;
  }

  if (!data) {
    return <LoadingSpinner />;
  }

  const status = sent.has(data.externalId) ? 'requested' : data.status;
  const canRequest = hasPermission(Permission.REQUEST) && !status;
  const statusLabel =
    status === 'available'
      ? intl.formatMessage(globalMessages.available)
      : status === 'partial'
        ? intl.formatMessage(messages.statusPartial)
        : status === 'processing'
          ? intl.formatMessage(globalMessages.processing)
          : status === 'failed'
            ? intl.formatMessage(messages.statusNotFound)
            : status
              ? intl.formatMessage(messages.statusRequested)
              : undefined;

  const retry = async (requestId: number) => {
    await axios.post(`/api/v1/library/requests/${requestId}/retry`);
    await mutate();
  };

  return (
    <>
      <PageTitle title={data.title} />
      <div className="mt-6 flex flex-col gap-6 md:flex-row">
        <div className="w-44 flex-shrink-0 self-center md:self-start">
          <div
            className="relative overflow-hidden rounded-xl bg-gray-800 shadow ring-1 ring-gray-700"
            style={{ paddingBottom: '150%' }}
          >
            {data.coverUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={data.coverUrl}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
              />
            )}
          </div>
        </div>
        <div className="min-w-0 flex-1 text-gray-300">
          <div className="text-sm font-medium uppercase tracking-wider text-emerald-400">
            {intl.formatMessage(messages[data.kind])}
          </div>
          <h1 className="text-3xl font-bold text-white">
            {data.title}
            {data.year ? (
              <span className="ml-2 text-2xl font-medium text-gray-400">
                ({data.year})
              </span>
            ) : null}
          </h1>
          {data.creator && (
            <div className="mt-1 text-lg">
              {intl.formatMessage(messages.by, { creator: data.creator })}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {status && statusLabel && (
              <Badge badgeType={STATUS_BADGE[status]}>{statusLabel}</Badge>
            )}
            {data.issueCount !== undefined && data.issueCount > 0 && (
              <span className="text-sm">
                {data.issuesDownloaded !== undefined
                  ? intl.formatMessage(messages.issues, {
                      downloaded: data.issuesDownloaded,
                      total: data.issueCount,
                    })
                  : intl.formatMessage(messages.issuesOnly, {
                      total: data.issueCount,
                    })}
              </span>
            )}
            {data.pages && (
              <span className="text-sm">
                {intl.formatMessage(messages.pages, { count: data.pages })}
              </span>
            )}
            {data.rating && (
              <span className="text-sm">
                {intl.formatMessage(messages.rating)}: {data.rating}
              </span>
            )}
            {data.publisher && data.kind !== 'comic' && (
              <span className="text-sm">
                {intl.formatMessage(messages.publisher)}: {data.publisher}
              </span>
            )}
          </div>
          {canRequest && (
            <div className="mt-4">
              <Button
                buttonType="primary"
                disabled={busy}
                onClick={() => request(data).then(() => mutate())}
              >
                <ArrowDownTrayIcon />
                <span>{intl.formatMessage(globalMessages.request)}</span>
              </Button>
              {failed && (
                <span className="ml-3 text-sm text-red-400">
                  {intl.formatMessage(messages.requestFailed)}
                </span>
              )}
            </div>
          )}
          <p className="mt-5 max-w-3xl whitespace-pre-line text-gray-300">
            {data.description ?? intl.formatMessage(messages.noDescription)}
          </p>
          {data.subjects.length > 0 && (
            <div className="mt-5">
              <h2 className="mb-2 text-sm font-semibold uppercase text-gray-400">
                {intl.formatMessage(messages.subjects)}
              </h2>
              <div className="flex flex-wrap gap-2">
                {data.subjects.map((subject) => (
                  <span
                    key={subject}
                    className="rounded-full bg-gray-800 px-3 py-1 text-xs text-gray-300 ring-1 ring-gray-700"
                  >
                    {subject}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <h2 className="mb-3 mt-10 text-xl font-semibold text-white">
        {intl.formatMessage(messages.requests)}
      </h2>
      {data.requests.length === 0 ? (
        <p className="text-gray-400">
          {intl.formatMessage(messages.noRequests)}
        </p>
      ) : (
        <ul className="divide-y divide-gray-700 rounded-lg bg-gray-800">
          {data.requests.map((r) => (
            <li key={r.id} className="flex items-center gap-4 p-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-gray-300">
                  {r.requestedBy?.displayName}
                </div>
                {r.status === 'downloading' && r.progress !== undefined && (
                  <div className="text-sm text-indigo-300">
                    {intl.formatMessage(messages.downloadingPercent, {
                      percent: Math.round(r.progress),
                    })}
                  </div>
                )}
                {r.status !== 'available' && r.lastError && (
                  <div className="text-sm text-yellow-400">
                    {r.lastError}
                    {r.nextAttemptAt &&
                      ` ${intl.formatMessage(messages.retryAt, {
                        when: intl.formatDate(r.nextAttemptAt, {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        } as Intl.DateTimeFormatOptions),
                      })}`}
                  </div>
                )}
              </div>
              {r.status !== 'available' && (
                <Button onClick={() => retry(r.id)}>
                  <ArrowPathIcon />
                  <span>{intl.formatMessage(messages.retry)}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
};

export default LibraryDetails;
