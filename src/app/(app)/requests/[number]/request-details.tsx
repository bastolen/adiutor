/**
 * @file The details of a request next to its conversation: its status, a
 * deadline that asks for attention, who it's assigned to, who is subscribed to
 * it, its type and (for the staff) priority and tags, its company, who raised
 * it (and the staff member who raised it for them) and the custom fields
 * placed in Details, each with the button that changes it. When things
 * happened is in a card of its own (`request-dates.tsx`). Its text comes from
 * `requests.detail`, `requests.deadline` and `requests.fields`.
 */
import { getLocale, getTimeZone, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import Card from '@/components/ui/card';
import DetailRow, { detailList } from '@/components/ui/detail-row';
import Popover from '@/components/ui/popover';
import TextLink from '@/components/ui/text-link';
import { formatDateTime } from '@/lib/format';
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
import { fieldLayout, FieldValueText } from './field-values';

// i18n-check doesn't follow `tDeadline`, so this names the key the deadline rows use:
// i18n-check t('requests.deadline.kind')

/** The most subscribers shown as an avatar; a block after them says how many more there are. */
const MAX_SUBSCRIBER_AVATARS = 4;

/**
 * The Details card of a request's page. A short value stands beside its name,
 * a control, a list or a longer text below it (`DetailRow`), and each button
 * stands with what it changes.
 *
 * - The status is a select for the staff who work on requests, a label for
 *   everyone else; a reopened request says so next to it. Under it is each
 *   deadline that's due soon or overdue, so the quieter Dates and deadlines
 *   card never hides it.
 * - Everyone sees who it's assigned to, one person per line with their avatar,
 *   without the staff label (only staff are assigned).
 * - The subscribers the reader may see (everyone for the staff, the company's
 *   own people for the company) are a row of avatars: the first few, then how
 *   many more there are. The row is a button that opens their names.
 * - Readers who don't get the priority see no row for it. The staff
 *   (`requests:view-internal`) see the tags as badges, or that it has none; for
 *   anyone else the request carries no tags, and there's no row for them
 *   (decision 0073).
 * - The custom fields the reader sees that are placed in Details come last,
 *   each with its value or "Not filled in" (decision 0078), with the button
 *   that changes them under the list.
 *
 * In one column next to the conversation on a wide screen, and in two
 * columns above it otherwise, in one on a phone.
 *
 * @param props - Component props.
 * @param props.detail - The request, as its reader gets it.
 * @param props.statusControl - The staff's status select, instead of the status label.
 * @param props.editDetails - The staff's button that changes the title, type and priority.
 * @param props.assignToMe - The staff's "Assign to me" button.
 * @param props.changeAssignees - The staff's button that changes who it's assigned to.
 * @param props.subscription - "Subscribe" or "Unsubscribe".
 * @param props.changeSubscribers - The button that changes other people's subscriptions.
 * @param props.changeTags - The staff's button that changes the tags.
 * @param props.ratingControls - The company's "Rate this request" or "Change rating" button.
 * @param props.editFields - The button that changes the custom fields.
 * @param props.controls - What can be done with the request as a whole, in the card's footer:
 *   Mark as done, Cancel request and Reopen, or the staff's Merge. Nothing for no footer.
 */
export default async function RequestDetails({
  detail,
  statusControl = null,
  editDetails = null,
  assignToMe = null,
  changeAssignees = null,
  subscription = null,
  changeSubscribers = null,
  changeTags = null,
  ratingControls = null,
  editFields = null,
  controls = null,
}: {
  detail: RequestDetail;
  statusControl?: ReactNode;
  editDetails?: ReactNode;
  assignToMe?: ReactNode;
  changeAssignees?: ReactNode;
  subscription?: ReactNode;
  changeSubscribers?: ReactNode;
  changeTags?: ReactNode;
  ratingControls?: ReactNode;
  editFields?: ReactNode;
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

  // The deadlines someone can still do something about; the others are in the dates card only.
  const pressing = detail.deadlines.deadlines.filter(
    ({ status }) => status === 'due_soon' || status === 'overdue',
  );

  return (
    <Card
      title={t('details')}
      actions={editDetails && <div className="-mr-3">{editDetails}</div>}
      footer={controls}
    >
      <dl className={detailList}>
        <DetailRow term={t('status')} layout={statusControl ? 'below' : 'beside'}>
          {statusControl ? (
            <div className="flex flex-wrap items-center gap-2">
              {statusControl}
              {detail.reopenedAt && <ReopenedBadge />}
            </div>
          ) : (
            <>
              <StatusBadge status={detail.status} audience={detail.audience} wrap />
              {detail.reopenedAt && <ReopenedBadge />}
            </>
          )}
        </DetailRow>
        {pressing.map((deadline) => (
          <DetailRow key={deadline.kind} term={tDeadline('kind', { kind: deadline.kind })}>
            <DeadlineValue deadline={deadline} locale={locale} timeZone={timeZone} />
          </DetailRow>
        ))}
        {(detail.rating || ratingControls) && (
          <DetailRow term={t('rating')} layout="below" id={RATING_ANCHOR} more={ratingControls}>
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
            </div>
          </DetailRow>
        )}
        <DetailRow term={t('assignedTo')} layout="below" change={changeAssignees} more={assignToMe}>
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
        </DetailRow>
        <DetailRow
          term={t('subscribers')}
          layout="below"
          change={changeSubscribers}
          more={subscription}
        >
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
                      moreSubscribers > 0 ? t('moreSubscribers', { count: moreSubscribers }) : null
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
        </DetailRow>
        <DetailRow term={t('type')}>
          <TypeBadge name={detail.typeName} wrap />
        </DetailRow>
        {detail.priority && (
          <DetailRow term={t('priority')}>
            <PriorityBadge priority={detail.priority} short />
          </DetailRow>
        )}
        {detail.tags && (
          <DetailRow term={t('tags')} layout="below" change={changeTags}>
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
          </DetailRow>
        )}
        <DetailRow term={t('company')}>
          {detail.company ? (
            <TextLink standalone href={`/companies/${detail.company.slug}`}>
              {detail.company.name}
            </TextLink>
          ) : (
            <InternalLabel />
          )}
        </DetailRow>
        <DetailRow term={t('raisedBy')} layout={detail.raisedOnBehalf ? 'below' : 'beside'}>
          <PersonLine person={detail.raisedBy} names={names} />
          {detail.raisedOnBehalf && (
            <RaisedForNote
              staff={detail.raisedOnBehalf}
              person={detail.raisedBy}
              names={names}
              separated={false}
            />
          )}
        </DetailRow>
        {/* The custom fields placed in Details (the others have a card of their own). */}
        {detail.fields
          .filter(({ placement }) => placement === 'details')
          .map((field) => (
            <DetailRow key={field.key} term={field.name} layout={fieldLayout(field)}>
              <FieldValueText field={field} />
            </DetailRow>
          ))}
      </dl>
      {/* Under the fields, which come last: with two columns, under the second one. */}
      {editFields && <div className="mt-4 -ml-3 flex sm:max-xl:ml-[50%]">{editFields}</div>}
    </Card>
  );
}
