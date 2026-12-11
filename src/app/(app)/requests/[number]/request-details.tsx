/**
 * @file The details of a request next to its conversation: its status, who
 * it's assigned to, who is subscribed to it, its type and (for the staff)
 * priority and tags, the custom fields placed in Details, its company, who
 * raised it (and the staff member who raised it for them) and when, when the staff first replied, its SLA and deadlines,
 * and when it last had activity, with the controls its viewer may use. Its
 * text comes from `requests.detail`, `requests.deadline` and `requests.fields`.
 */
import { getLocale, getTimeZone, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import Card from '@/components/ui/card';
import Popover from '@/components/ui/popover';
import RelativeTime from '@/components/ui/relative-time';
import TextLink from '@/components/ui/text-link';
import { formatDateTime, formatDuration } from '@/lib/format';
import { MOST_STARS, RATING_ANCHOR } from '@/lib/requests';
import type { RequestDetail } from '@/server/requests';

import InternalLabel from '../../_requests/internal-label';
import RaisedForNote from '../../_requests/raised-for-note';
import RatingStars from '../../_requests/rating-stars';
import {
  PriorityBadge,
  ReopenedBadge,
  StatusBadge,
  TypeBadge,
} from '../../_requests/request-badges';
import PersonLine, {
  PeopleAvatars,
  PersonAvatar,
  personName,
  requestSideNames,
} from '../../_requests/request-person';
import TagBadge from '../../_requests/tag-badge';
import DeadlineValue from './deadline-value';
import { FieldValueText } from './field-values';

// i18n-check doesn't follow `tDeadline`, so these name the keys the deadline rows use:
// i18n-check t('requests.deadline.sla')
// i18n-check t('requests.deadline.kind')

/** The most subscribers shown as an avatar; a block after them says how many more there are. */
const MAX_SUBSCRIBER_AVATARS = 4;

/**
 * One detail: its name above its value.
 *
 * @param props - Component props.
 * @param props.term - What it is, e.g. "Status".
 * @param props.id - Its anchor, for a detail a link points at (the rating).
 * @param props.children - Its value.
 */
function Detail({
  term,
  id = undefined,
  children,
}: {
  term: string;
  id?: string;
  children: ReactNode;
}) {
  return (
    <div id={id} className="flex min-w-0 scroll-mt-24 flex-col gap-1.5">
      <dt className="text-xs font-medium text-muted-foreground">{term}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-2 text-sm wrap-anywhere text-foreground">
        {children}
      </dd>
    </div>
  );
}

/**
 * The Details card of a request's page. The status is a select for the
 * staff who work on requests (`statusControl`), a label for everyone else;
 * a reopened request says so next to it. Everyone sees who it's assigned
 * to, one person per line with their avatar, without the staff label (only
 * staff are assigned), and the staff who work on requests get the
 * buttons that change it below them (`assigneeControls`). Under them are the
 * subscribers the reader may see (everyone for the staff, the company's own
 * people for the company), as a row of avatars: the first few, then how many
 * more there are. The row is a button that opens their names. Below it are
 * the button to subscribe or unsubscribe and, for whoever changes other
 * people's subscriptions, the one that opens their dialog
 * (`subscriberControls`). Readers who don't
 * get the priority see no row for it. The staff (`requests:view-internal`)
 * see the request's tags as badges, or that it has none, with the button
 * that changes them below (`tagControls`); for anyone else the request
 * carries no tags, and there's no row for them (decision 0073). Under them
 * come the custom fields the reader sees that are placed in Details, each
 * with its value or "Not filled in" (decision 0078). The first response is how long the staff took to reply
 * for the first time, with the moment itself on hover; a request the staff
 * raised themselves has none to wait for. Under it are the request's SLA and
 * how each of its deadlines stands (`DeadlineValue`), for every reader, while
 * it has any.
 *
 * In one column next to the conversation on a wide screen, and in two
 * columns above it otherwise, in one on a phone.
 *
 * @param props - Component props.
 * @param props.detail - The request, as its reader gets it.
 * @param props.statusControl - The staff's status select, instead of the status label.
 * @param props.assigneeControls - The staff's "Assign to me" and "Change assignees" buttons.
 * @param props.subscriberControls - "Subscribe" or "Unsubscribe", and "Change subscribers".
 * @param props.tagControls - The staff's "Change tags" button.
 * @param props.ratingControls - The company's "Rate this request" or "Change rating" button.
 * @param props.controls - The buttons under the details: Edit details and Edit fields, or Mark
 *   as done, Cancel request and Reopen.
 */
export default async function RequestDetails({
  detail,
  statusControl = null,
  assigneeControls = null,
  subscriberControls = null,
  tagControls = null,
  ratingControls = null,
  controls = null,
}: {
  detail: RequestDetail;
  statusControl?: ReactNode;
  assigneeControls?: ReactNode;
  subscriberControls?: ReactNode;
  tagControls?: ReactNode;
  ratingControls?: ReactNode;
  controls?: ReactNode;
}) {
  const [t, tDeadline, locale, timeZone] = await Promise.all([
    getTranslations('requests.detail'),
    getTranslations('requests.deadline'),
    getLocale(),
    getTimeZone(),
  ]);
  const names = requestSideNames(detail);
  // The staff are shown every subscriber; the company its own people, so "nobody" is about them.
  const seesEverySubscriber = detail.permissions.has('requests:view-internal');
  const subscriberAvatars = detail.subscribers.slice(0, MAX_SUBSCRIBER_AVATARS);
  const moreSubscribers = detail.subscribers.length - subscriberAvatars.length;

  return (
    <Card title={t('details')}>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-1">
        <Detail term={t('status')}>
          {statusControl || <StatusBadge status={detail.status} audience={detail.audience} />}
          {detail.reopenedAt && <ReopenedBadge />}
        </Detail>
        {(detail.rating || ratingControls) && (
          <Detail term={t('rating')} id={RATING_ANCHOR}>
            <div className="flex w-full min-w-0 flex-col gap-2">
              {detail.rating ? (
                <>
                  <RatingStars
                    stars={detail.rating.stars}
                    label={t('ratingStars', { stars: detail.rating.stars, most: MOST_STARS })}
                  />
                  {detail.rating.comment && (
                    <p className="whitespace-pre-wrap">{detail.rating.comment}</p>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {t('ratedBy', {
                      name: personName(detail.rating.by, names),
                      when: formatDateTime(detail.rating.ratedAt, locale, timeZone),
                    })}
                  </span>
                </>
              ) : (
                <span className="text-muted-foreground">{t('notRated')}</span>
              )}
              {ratingControls && <div className="flex flex-wrap gap-2">{ratingControls}</div>}
            </div>
          </Detail>
        )}
        <Detail term={t('assignedTo')}>
          <div className="flex w-full min-w-0 flex-col gap-2">
            {detail.assignees.length > 0 ? (
              <ul className="flex flex-col gap-1.5">
                {detail.assignees.map((person, index) => (
                  // eslint-disable-next-line react/no-array-index-key -- readers at the company get no IDs, and the list is read whole on each render
                  <li key={index} className="flex min-w-0 items-center gap-2">
                    <PersonAvatar person={person} names={names} size="xs" />
                    {/* Only staff are assigned: no label to say so. */}
                    <PersonLine person={person} names={names} sideLabel={false} />
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-muted-foreground">{t('notAssigned')}</span>
            )}
            {assigneeControls && <div className="flex flex-wrap gap-2">{assigneeControls}</div>}
          </div>
        </Detail>
        <Detail term={t('subscribers')}>
          <div className="flex w-full min-w-0 flex-col gap-2">
            {detail.subscribers.length > 0 ? (
              <div className="flex">
                <Popover
                  label={t('subscribers')}
                  triggerLabel={t('showSubscribers', { count: detail.subscribers.length })}
                  trigger={
                    <PeopleAvatars
                      people={subscriberAvatars}
                      names={names}
                      more={
                        moreSubscribers > 0
                          ? t('moreSubscribers', { count: moreSubscribers })
                          : null
                      }
                    />
                  }
                >
                  <ul className="flex flex-col gap-2">
                    {detail.subscribers.map((person, index) => (
                      // eslint-disable-next-line react/no-array-index-key -- readers at the company get no IDs, and the list is read whole on each render
                      <li key={index} className="flex min-w-0 items-center gap-2">
                        <PersonAvatar person={person} names={names} size="xs" />
                        {/* By name only: who is on the staff's side isn't said here. */}
                        <PersonLine person={person} names={names} sideLabel={false} />
                      </li>
                    ))}
                  </ul>
                </Popover>
              </div>
            ) : (
              <span className="text-muted-foreground">
                {seesEverySubscriber
                  ? t('noSubscribers')
                  : t('noSubscribersCompany', { company: names.company })}
              </span>
            )}
            {subscriberControls && <div className="flex flex-wrap gap-2">{subscriberControls}</div>}
          </div>
        </Detail>
        <Detail term={t('type')}>
          <TypeBadge name={detail.typeName} />
        </Detail>
        {detail.priority && (
          <Detail term={t('priority')}>
            <PriorityBadge priority={detail.priority} short />
          </Detail>
        )}
        {detail.tags && (
          <Detail term={t('tags')}>
            <div className="flex w-full min-w-0 flex-col gap-2">
              {detail.tags.length > 0 ? (
                <ul aria-label={t('tags')} className="flex flex-wrap gap-1.5">
                  {detail.tags.map((tag) => (
                    <li key={tag.key} className="flex max-w-full min-w-0">
                      <TagBadge name={tag.name} tone={tag.tone} wrap />
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-muted-foreground">{t('noTags')}</span>
              )}
              {tagControls && <div className="flex flex-wrap gap-2">{tagControls}</div>}
            </div>
          </Detail>
        )}
        {/* The custom fields placed in Details (the others have a card of their own). */}
        {detail.fields
          .filter(({ placement }) => placement === 'details')
          .map((field) => (
            <Detail key={field.key} term={field.name}>
              <FieldValueText field={field} />
            </Detail>
          ))}
        <Detail term={t('company')}>
          {detail.company ? (
            <TextLink standalone href={`/companies/${detail.company.slug}`}>
              {detail.company.name}
            </TextLink>
          ) : (
            <InternalLabel />
          )}
        </Detail>
        <Detail term={t('raisedBy')}>
          <PersonLine person={detail.raisedBy} names={names} />
          {detail.raisedOnBehalf && (
            <RaisedForNote
              staff={detail.raisedOnBehalf}
              person={detail.raisedBy}
              names={names}
              separated={false}
            />
          )}
        </Detail>
        <Detail term={t('raised')}>
          <time dateTime={detail.createdAt.toISOString()}>
            {formatDateTime(detail.createdAt, locale, timeZone)}
          </time>
        </Detail>
        {/* The staff's own request has no first response to wait for. */}
        {detail.raisedBy.side === 'company' && (
          <Detail term={t('firstResponse')}>
            {detail.firstResponseAt ? (
              <time
                dateTime={detail.firstResponseAt.toISOString()}
                title={formatDateTime(detail.firstResponseAt, locale, timeZone)}
              >
                {t('firstResponseAfter', {
                  duration: formatDuration(
                    detail.firstResponseAt.getTime() - detail.createdAt.getTime(),
                    locale,
                  ),
                })}
              </time>
            ) : (
              <span className="text-muted-foreground">{t('noResponse')}</span>
            )}
          </Detail>
        )}
        {detail.deadlines.slaName && (
          <Detail term={tDeadline('sla')}>{detail.deadlines.slaName}</Detail>
        )}
        {detail.deadlines.deadlines.map((deadline) => (
          <Detail key={deadline.kind} term={tDeadline('kind', { kind: deadline.kind })}>
            <DeadlineValue deadline={deadline} locale={locale} timeZone={timeZone} />
          </Detail>
        ))}
        <Detail term={t('lastActivity')}>
          <RelativeTime date={detail.lastActivityAt} />
        </Detail>
      </dl>
      {controls && (
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-5">
          {controls}
        </div>
      )}
    </Card>
  );
}
