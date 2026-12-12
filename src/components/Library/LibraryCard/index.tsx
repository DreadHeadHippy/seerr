import Button from '@app/components/Common/Button';
import StatusBadgeMini from '@app/components/Common/StatusBadgeMini';
import {
  libraryHref,
  toMediaStatus,
  useLibraryRequest,
} from '@app/components/Library/shared';
import { useIsTouch } from '@app/hooks/useIsTouch';
import { Permission, useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import { Transition } from '@headlessui/react';
import { ArrowDownTrayIcon } from '@heroicons/react/24/outline';
import type { LibraryResult } from '@server/interfaces/api/libraryInterfaces';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { useIntl } from 'react-intl';

const messages = defineMessages('components.Library.LibraryCard', {
  comic: 'Comic',
  book: 'Book',
  audiobook: 'Audiobook',
  magazine: 'Magazine',
  requestFailed: 'The request could not be saved.',
});

/** A poster card that behaves like the movie, series and artist cards. */
const LibraryCard = ({
  item,
  canExpand = false,
}: {
  item: LibraryResult;
  canExpand?: boolean;
}) => {
  const intl = useIntl();
  const isTouch = useIsTouch();
  const { hasPermission } = useUser();
  const { request, busy, failed, sent } = useLibraryRequest();
  const [showDetail, setShowDetail] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const status = toMediaStatus(
    sent.has(item.externalId) ? 'requested' : item.status
  );
  const canRequest = hasPermission(Permission.REQUEST) && !status;
  const showCover = !!item.coverUrl && !imageFailed;

  return (
    <div className={canExpand ? 'w-full' : 'w-36 sm:w-36 md:w-44'}>
      <div
        className={`relative transform-gpu cursor-default overflow-hidden rounded-xl bg-gray-800 bg-cover outline-none ring-1 transition duration-300 ${
          showDetail
            ? 'scale-105 shadow-lg ring-gray-500'
            : 'scale-100 shadow ring-gray-700'
        }`}
        style={{ paddingBottom: '150%' }}
        onMouseEnter={() => {
          if (!isTouch) {
            setShowDetail(true);
          }
        }}
        onMouseLeave={() => setShowDetail(false)}
        onClick={() => setShowDetail(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            setShowDetail(true);
          }
        }}
        role="link"
        tabIndex={0}
      >
        <div className="absolute inset-0 h-full w-full overflow-hidden">
          {showCover && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.coverUrl}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
              loading="lazy"
              onError={() => setImageFailed(true)}
            />
          )}
          <div className="absolute left-0 right-0 flex items-center justify-between p-2">
            <div className="pointer-events-none z-40 self-start rounded-full border border-emerald-500 bg-emerald-600/80 shadow-md">
              <div className="flex h-4 items-center px-2 py-2 text-center text-xs font-medium uppercase tracking-wider text-white sm:h-5">
                {intl.formatMessage(messages[item.kind])}
              </div>
            </div>
            {status && (
              <div className="pointer-events-none z-40 flex">
                <StatusBadgeMini status={status} shrink />
              </div>
            )}
          </div>

          <Transition
            as={Fragment}
            show={!showCover || showDetail}
            enter="transition-opacity"
            enterFrom="opacity-0"
            enterTo="opacity-100"
            leave="transition-opacity"
            leaveFrom="opacity-100"
            leaveTo="opacity-0"
          >
            <div className="absolute inset-0 overflow-hidden rounded-xl">
              <Link
                href={libraryHref(item)}
                className="absolute inset-0 h-full w-full cursor-pointer overflow-hidden text-left"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(45, 55, 72, 0.4) 0%, rgba(45, 55, 72, 0.9) 100%)',
                }}
              >
                <div className="flex h-full w-full items-end">
                  <div className="px-2 pb-11 text-white">
                    {item.year && (
                      <div className="text-sm font-medium">{item.year}</div>
                    )}
                    <h1
                      className="whitespace-normal text-xl font-bold leading-tight"
                      style={{
                        WebkitLineClamp: 3,
                        display: '-webkit-box',
                        overflow: 'hidden',
                        WebkitBoxOrient: 'vertical',
                        wordBreak: 'break-word',
                      }}
                    >
                      {item.title}
                    </h1>
                    {item.creator && (
                      <div className="truncate text-xs">{item.creator}</div>
                    )}
                  </div>
                </div>
              </Link>
              <div className="absolute bottom-0 left-0 right-0 flex justify-between px-2 py-2">
                {canRequest && (
                  <Button
                    buttonType="primary"
                    buttonSize="sm"
                    disabled={busy}
                    onClick={(e) => {
                      e.preventDefault();
                      void request(item);
                    }}
                    className="h-7 w-full"
                  >
                    <ArrowDownTrayIcon />
                    <span>{intl.formatMessage(globalMessages.request)}</span>
                  </Button>
                )}
                {failed && (
                  <span className="text-xs text-red-400">
                    {intl.formatMessage(messages.requestFailed)}
                  </span>
                )}
              </div>
            </div>
          </Transition>
        </div>
      </div>
    </div>
  );
};

export default LibraryCard;
