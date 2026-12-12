import Badge from '@app/components/Common/Badge';
import Button from '@app/components/Common/Button';
import CachedImage from '@app/components/Common/CachedImage';
import { libraryHref } from '@app/components/Library/shared';
import { Permission, useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import { ArrowPathIcon, TrashIcon } from '@heroicons/react/24/outline';
import type { LibraryRequestItem as LibraryRequestData } from '@server/interfaces/api/libraryInterfaces';
import axios from 'axios';
import Link from 'next/link';
import { FormattedRelativeTime, useIntl } from 'react-intl';
import { useSWRConfig } from 'swr';

const messages = defineMessages('components.RequestList.LibraryRequestItem', {
  comic: 'Comic',
  book: 'Book',
  audiobook: 'Audiobook',
  magazine: 'Magazine',
  requested: 'Requested',
  modifieduserdate: '{date} by {user}',
  notFoundYet: 'Not found yet',
  downloadingPercent: 'Downloading {percent}%',
  retryAt: 'Next try {when}',
  retry: 'Retry',
  remove: 'Remove',
});

const LibraryRequestItem = ({ request }: { request: LibraryRequestData }) => {
  const intl = useIntl();
  const { hasPermission } = useUser();
  const { mutate } = useSWRConfig();
  const href = libraryHref(request);
  const canSeeRequester = hasPermission(
    [Permission.MANAGE_REQUESTS, Permission.REQUEST_VIEW],
    { type: 'or' }
  );
  const refresh = () =>
    mutate(
      (key) => typeof key === 'string' && key.startsWith('/api/v1/library/')
    );
  const relativeTime = (
    <FormattedRelativeTime
      value={Math.floor(
        (new Date(request.createdAt).getTime() - Date.now()) / 1000
      )}
      updateIntervalInSeconds={1}
      numeric="auto"
    />
  );

  return (
    <div className="relative flex w-full flex-col justify-between overflow-hidden rounded-xl bg-gray-800 py-2 text-gray-400 shadow-md ring-1 ring-gray-700 xl:h-28 xl:flex-row">
      <div className="relative flex w-full flex-col justify-between overflow-hidden sm:flex-row">
        <div className="relative z-10 flex w-full items-center overflow-hidden pl-4 pr-4 sm:pr-0 xl:w-7/12 2xl:w-2/3">
          <Link
            href={href}
            className="relative h-auto w-12 flex-shrink-0 scale-100 transform-gpu overflow-hidden rounded-md transition duration-300 hover:scale-105"
          >
            <div className="relative aspect-[2/3] w-full">
              {request.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={request.coverUrl}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover"
                />
              ) : (
                <CachedImage
                  type="music"
                  src="/images/seerr_poster_not_found_logo_top.png"
                  alt=""
                  sizes="100vw"
                  style={{ objectFit: 'cover' }}
                  fill
                />
              )}
            </div>
          </Link>
          <div className="flex flex-col justify-center overflow-hidden pl-2 xl:pl-4">
            <div className="pt-0.5 text-xs font-medium text-white sm:pt-1">
              {intl.formatMessage(messages[request.kind])}
            </div>
            <Link
              href={href}
              className="mr-2 min-w-0 truncate text-lg font-bold text-white hover:underline xl:text-xl"
            >
              {request.title}
              {request.year ? ` (${request.year})` : ''}
            </Link>
            {request.creator && (
              <div className="truncate text-sm">{request.creator}</div>
            )}
          </div>
        </div>
        <div className="z-10 ml-4 mt-4 flex w-full flex-col justify-center gap-1 overflow-hidden pr-4 text-sm sm:ml-2 sm:mt-0 xl:flex-1 xl:pr-0">
          <div className="card-field">
            <span className="card-field-name">
              {intl.formatMessage(globalMessages.status)}
            </span>
            <Badge
              badgeType={
                request.status === 'available'
                  ? 'success'
                  : request.status === 'failed'
                    ? 'warning'
                    : request.status === 'pending'
                      ? 'default'
                      : 'primary'
              }
            >
              {request.status === 'available'
                ? intl.formatMessage(globalMessages.available)
                : request.status === 'failed'
                  ? intl.formatMessage(messages.notFoundYet)
                  : request.status === 'pending'
                    ? intl.formatMessage(globalMessages.approved)
                    : intl.formatMessage(globalMessages.processing)}
            </Badge>
            {request.status === 'downloading' &&
              request.progress !== undefined && (
                <span className="text-xs text-indigo-300">
                  {intl.formatMessage(messages.downloadingPercent, {
                    percent: Math.round(request.progress),
                  })}
                </span>
              )}
          </div>
          {request.status !== 'available' && request.lastError && (
            <div className="truncate text-xs text-yellow-400">
              {request.lastError}
              {request.nextAttemptAt &&
                ` ${intl.formatMessage(messages.retryAt, {
                  when: intl.formatDate(request.nextAttemptAt, {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  } as Intl.DateTimeFormatOptions),
                })}`}
            </div>
          )}
          <div className="card-field">
            <span className="card-field-name">
              {intl.formatMessage(messages.requested)}
            </span>
            <span className="flex truncate text-sm text-gray-300">
              {canSeeRequester && request.requestedBy
                ? intl.formatMessage(messages.modifieduserdate, {
                    date: relativeTime,
                    user: (
                      <Link
                        href={`/users/${request.requestedBy.id}`}
                        className="ml-1 truncate font-semibold hover:text-white hover:underline"
                      >
                        {request.requestedBy.displayName}
                      </Link>
                    ),
                  })
                : relativeTime}
            </span>
          </div>
        </div>
      </div>
      <div className="z-10 mt-4 flex w-full flex-col justify-center gap-2 pl-4 pr-4 xl:mt-0 xl:w-96 xl:pl-0">
        {request.status !== 'available' && (
          <Button
            buttonType="primary"
            onClick={async () => {
              await axios.post(`/api/v1/library/requests/${request.id}/retry`);
              await refresh();
            }}
          >
            <ArrowPathIcon />
            <span>{intl.formatMessage(messages.retry)}</span>
          </Button>
        )}
        <Button
          buttonType="danger"
          onClick={async () => {
            await axios.delete(`/api/v1/library/requests/${request.id}`);
            await refresh();
          }}
        >
          <TrashIcon />
          <span>{intl.formatMessage(messages.remove)}</span>
        </Button>
      </div>
    </div>
  );
};

export default LibraryRequestItem;
