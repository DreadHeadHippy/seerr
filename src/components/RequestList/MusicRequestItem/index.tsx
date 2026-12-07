import Badge from '@app/components/Common/Badge';
import CachedImage from '@app/components/Common/CachedImage';
import { MusicEtaPill } from '@app/components/Music/MusicEta';
import { Permission, useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import type { MusicRequestItem as MusicRequestData } from '@server/interfaces/api/musicInterfaces';
import Link from 'next/link';
import { FormattedRelativeTime, useIntl } from 'react-intl';

const messages = defineMessages('components.RequestList.MusicRequestItem', {
  album: 'Album',
  artist: 'Artist',
  requested: 'Requested',
  requesteddate: 'Requested',
  modifieduserdate: '{date} by {user}',
});

const MusicRequestItem = ({ request }: { request: MusicRequestData }) => {
  const intl = useIntl();
  const { hasPermission } = useUser();
  const artistHref = `/music/artist/${request.foreignArtistId}`;
  const canSeeRequester = hasPermission(
    [Permission.MANAGE_REQUESTS, Permission.REQUEST_VIEW],
    { type: 'or' }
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
            href={artistHref}
            className="relative h-auto w-12 flex-shrink-0 scale-100 transform-gpu overflow-hidden rounded-md transition duration-300 hover:scale-105"
          >
            <div className="relative aspect-[2/3] w-full">
              <CachedImage
                type="music"
                src={
                  request.posterUrl ??
                  '/images/seerr_poster_not_found_logo_top.png'
                }
                alt=""
                sizes="100vw"
                style={{ objectFit: 'cover' }}
                fill
              />
            </div>
          </Link>
          <div className="flex flex-col justify-center overflow-hidden pl-2 xl:pl-4">
            <div className="pt-0.5 text-xs font-medium text-white sm:pt-1">
              {request.foreignAlbumId
                ? intl.formatMessage(messages.album)
                : intl.formatMessage(messages.artist)}
            </div>
            <Link
              href={artistHref}
              className="mr-2 min-w-0 truncate text-lg font-bold text-white hover:underline xl:text-xl"
            >
              {request.albumTitle ?? request.artistName}
            </Link>
            {request.albumTitle && (
              <div className="truncate text-sm">{request.artistName}</div>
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
                  : request.status === 'processing'
                    ? 'primary'
                    : 'default'
              }
            >
              {request.status === 'available'
                ? intl.formatMessage(globalMessages.available)
                : request.status === 'processing'
                  ? intl.formatMessage(globalMessages.processing)
                  : intl.formatMessage(globalMessages.approved)}
            </Badge>
            <MusicEtaPill download={request.download} />
          </div>
          <div className="card-field">
            {canSeeRequester && request.requestedBy ? (
              <>
                <span className="card-field-name">
                  {intl.formatMessage(messages.requested)}
                </span>
                <span className="flex truncate text-sm text-gray-300">
                  {intl.formatMessage(messages.modifieduserdate, {
                    date: relativeTime,
                    user: (
                      <Link
                        href={`/users/${request.requestedBy.id}`}
                        className="group flex items-center truncate"
                      >
                        <span className="avatar-sm ml-1.5">
                          <CachedImage
                            type="avatar"
                            src={request.requestedBy.avatar ?? ''}
                            alt=""
                            className="avatar-sm object-cover"
                            width={20}
                            height={20}
                          />
                        </span>
                        <span className="truncate text-sm font-semibold group-hover:text-white group-hover:underline">
                          {request.requestedBy.displayName}
                        </span>
                      </Link>
                    ),
                  })}
                </span>
              </>
            ) : (
              <>
                <span className="card-field-name">
                  {intl.formatMessage(messages.requesteddate)}
                </span>
                <span className="flex truncate text-sm text-gray-300">
                  {relativeTime}
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MusicRequestItem;
