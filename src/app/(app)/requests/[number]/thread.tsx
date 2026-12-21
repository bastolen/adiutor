/**
 * @file A request's conversation: every reply, every internal note (which
 * only the staff get from the service), every change of its status, title,
 * type or priority, everyone assigned or removed, every tag added or
 * removed and every link to another request made or removed (only the staff
 * get those), every custom field filled in, changed or cleared (the staff's
 * own fields only for the staff), every duplicate merged into another
 * request, in the groups and
 * order the reader chose (oldest first unless they chose newest first; the
 * service applies the choice). Each entry names who wrote or changed it and
 * when, and, for the readers who may know, that a staff member did it while
 * signed in as its author. What was asked is the page's Description, above
 * it. Its text comes from the `requests` namespace.
 */
import {
  CircleDot,
  Clock,
  Flag,
  ListChecks,
  GitMerge,
  Link2,
  Lock,
  type LucideIcon,
  Pencil,
  Star,
  Tag,
  Tags,
  Timer,
  UserRound,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import Badge from '@/components/ui/badge';
import RelativeTime from '@/components/ui/relative-time';
import ShowEarlierLink from '@/components/ui/show-earlier-link';
import { focusRing } from '@/components/ui/styles';
import TextLink from '@/components/ui/text-link';
import { hoursAndMinutes } from '@/lib/calendar';
import cn from '@/lib/cn';
import { formatCalendarDay, formatFieldNumber, formatList } from '@/lib/format';
import {
  entryAnchor,
  formatRequestNumber,
  isLinkChange,
  isMergeSide,
  isRequestPriority,
  isRequestStatus,
  isTagChange,
  isTimeChange,
  MOST_STARS,
  parseRatingStars,
  type RequestAudience,
  requestPath,
  statusChangeKind,
  type WrittenEntryKind,
} from '@/lib/requests';
import type {
  EntryFieldView,
  RequestDetail,
  RequestEntryView,
  RequestPerson,
} from '@/server/requests';

import { attachedCount } from '../../_attachments/attachment-list';
import type { Attaching } from '../../_attachments/attachment-picker';
import RequestAttachmentList, {
  type RequestAttachmentRemoval,
} from '../../_requests/request-attachment-list';
import PersonLine, {
  PersonAvatar,
  personName,
  requestSideNames,
  type SideNames,
} from '../../_requests/request-person';
import RequestText from '../../_requests/request-text';
import SignedInAsMark from '../../_requests/signed-in-as-mark';
import { ShowEverythingButton } from './activity-view';
import EditableText from './editable-text';
import EditedNote from './edited-note';
import EntryOnArrival from './entry-on-arrival';
import ViaMark from './via-mark';

/** The icon of each kind of change. */
const CHANGE_ICONS: Record<Exclude<RequestEntryView['kind'], WrittenEntryKind>, LucideIcon> = {
  status: CircleDot,
  title: Pencil,
  type: Tag,
  priority: Flag,
  assignee: UserRound,
  deadline: Clock,
  time: Timer,
  tags: Tags,
  field: ListChecks,
  staff_field: ListChecks,
  link: Link2,
  merge: GitMerge,
  rating: Star,
};

/**
 * One entry of the conversation: something in front (an avatar, or an
 * icon), who it's by and when, and what they wrote or changed below. Its
 * anchor (`#entry-<ID>`) is what the emails about the request link to: the
 * page scrolls to it and focuses it (`EntryOnArrival`), and while the address
 * names it, an outline marks it.
 *
 * @param props - Component props.
 * @param props.id - The entry's ID.
 * @param props.leading - What stands in front: the person's avatar, or a change's icon.
 * @param props.person - Who wrote or changed it; `null` for what happened by itself (a deadline
 *   that passed), which shows only when.
 * @param props.names - The names of the two sides.
 * @param props.at - When.
 * @param props.afterTime - What follows the time: a note's badge, the mark of work done while
 *   signed in as its author, and "Edited" for an edited text.
 * @param props.children - What they wrote or changed.
 */
function Entry({
  id,
  leading,
  person,
  names,
  at,
  afterTime = null,
  children,
}: {
  id: string;
  leading: ReactNode;
  person: RequestPerson | null;
  names: SideNames;
  at: Date;
  afterTime?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li
      id={entryAnchor(id)}
      // Focused only when a link brings the reader to it; never in the tab order.
      tabIndex={-1}
      className={cn(
        'flex scroll-mt-4 gap-3 rounded-lg lg:scroll-mt-6',
        'target:outline-2 target:outline-offset-[6px] target:outline-border-strong',
        focusRing,
      )}
    >
      {leading}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {person ? (
          <PersonLine person={person} names={names}>
            <span className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
              <RelativeTime date={at} />
              {afterTime}
            </span>
          </PersonLine>
        ) : (
          <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
            <RelativeTime date={at} />
          </span>
        )}
        {children}
      </div>
    </li>
  );
}

/**
 * A change of a custom field, as a sentence: "Changed Environment from
 * Staging to Production." A long text is only said to be filled in,
 * changed or cleared; a number and a day are written as the reader's
 * language does, yes or no in their words, and options by their names.
 *
 * @param props - Component props.
 * @param props.field - The change, as the service tells it.
 */
function FieldChangeText({ field }: { field: EntryFieldView }) {
  const t = useTranslations('requests');
  const locale = useLocale();
  if (field.kind === 'long_text') {
    return t('entry.fieldText', { change: field.change, field: field.name });
  }
  /**
   * One of the change's values as the reader reads it.
   *
   * @param written - The value in its written form.
   * @param choices - For a choice, the options' names.
   * @returns The value's text.
   */
  const shown = (written: string | null, choices: readonly string[]): string => {
    if (field.kind === 'choice') {
      return formatList(choices, locale);
    }
    if (written === null) {
      return '';
    }
    switch (field.kind) {
      case 'number':
        return formatFieldNumber(written as `${number}`, locale);
      case 'date':
        return formatCalendarDay(written, locale);
      case 'yes_no':
        return t('entry.fieldYesNo', { value: written === 'true' ? 'yes' : 'no' });
      default:
        return written;
    }
  };
  const from = shown(field.from, field.fromChoices);
  const to = shown(field.to, field.toChoices);
  return t('entry.field', { change: field.change, field: field.name, from, to, value: to });
}

/**
 * Makes the renderer of the `<link>` tag in a change of links: the other
 * request's number, as a link to its page. Defined outside the component, so
 * React never sees a new component type on a render.
 *
 * @param reference - The other request's number as people see it, e.g. "AD-142".
 * @returns The renderer `t.rich` takes for the tag.
 */
function requestLink(reference: string) {
  return function RequestLink(chunks: ReactNode) {
    return <TextLink href={requestPath(reference)}>{chunks}</TextLink>;
  };
}

/**
 * What a change did, as a sentence without its subject (the entry's first
 * line names who made it): "Changed the status from Open to In progress."
 * Closing and reopening a request have sentences of their own, and so does
 * someone who assigned or removed themselves. Someone assigned or removed
 * whose account is gone is "a staff member". A deadline that passed is said
 * without anyone ("The response deadline was missed."). A change of logged
 * time names the time it left, the day it was worked and, when it's a
 * colleague's, who worked it. A link to another request names it by its
 * number, as a link to its page, and its title, and so does a merge. A value this version doesn't
 * know is shown as it was stored.
 *
 * @param props - Component props.
 * @param props.entry - The change.
 * @param props.audience - Who reads it, for the wording of a status.
 * @param props.internal - Whether it's an internal request, whose time never counts: its time
 *   then isn't marked as not counted.
 * @param props.prefix - The prefix request numbers are shown with, e.g. "AD".
 */
function ChangeText({
  entry,
  audience,
  internal,
  prefix,
}: {
  entry: RequestEntryView;
  audience: RequestAudience;
  internal: boolean;
  prefix: string;
}) {
  const t = useTranslations('requests');
  const tDuration = useTranslations('common.duration');
  const locale = useLocale();
  const from = entry.from ?? '';
  const to = entry.to ?? '';
  /**
   * A status as the reader knows it.
   *
   * @param status - The stored status.
   * @returns Its label.
   */
  const statusLabel = (status: string) =>
    isRequestStatus(status) ? t('status', { status, audience }) : status;

  switch (entry.kind) {
    case 'status': {
      // A status this version doesn't know is told as a move, with the stored value.
      const change =
        isRequestStatus(from) && isRequestStatus(to)
          ? statusChangeKind(from, to, entry.author.side)
          : 'moved';
      return t('entry.status', { change, from: statusLabel(from), to: statusLabel(to) });
    }
    case 'type':
      // The service gives the types' names.
      return t('entry.type', { from, to });
    case 'priority':
      return t('entry.priority', {
        from: isRequestPriority(from) ? t('priority', { priority: from }) : from,
        to: isRequestPriority(to) ? t('priority', { priority: to }) : to,
      });
    case 'assignee':
      return t('entry.assignee', {
        change: to === 'unassigned' ? 'unassigned' : 'assigned',
        self: entry.subjectIsAuthor ? 'yes' : 'no',
        known: entry.subject?.name ? 'yes' : 'no',
        name: entry.subject?.name ?? '',
      });
    case 'deadline':
      return t('entry.deadline', { deadline: to });
    case 'time':
      // A change of time this version doesn't know (the database's check allows none) is told as
      // logged time: the entry's version still says how much, by whom and for which day.
      return entry.time ? (
        <>
          {t('entry.time', {
            change: isTimeChange(to) ? to : 'logged',
            self: entry.time.workerIsAuthor ? 'yes' : 'no',
            known: entry.time.worker.name ? 'yes' : 'no',
            name: entry.time.worker.name ?? '',
            time: tDuration('text', hoursAndMinutes(entry.time.roundedMinutes)),
            day: formatCalendarDay(entry.time.day, locale),
          })}
          {!entry.time.counts && !internal && (
            <>
              {' '}
              <Badge>{t('entry.timeNotCounted')}</Badge>
            </>
          )}
        </>
      ) : null;
    case 'tags':
      // The service gives the tag's name as it is now; a change it doesn't know is told as added.
      return entry.tag
        ? t('entry.tags', { change: isTagChange(to) ? to : 'added', name: entry.tag.name })
        : null;
    case 'field':
    case 'staff_field':
      return entry.field ? <FieldChangeText field={entry.field} /> : null;
    case 'link': {
      // A change of links this version doesn't know is told as linked.
      const change = isLinkChange(to) ? to : 'linked';
      const { related } = entry;
      if (!related) {
        return t('entry.linkGone', { change });
      }
      const reference = formatRequestNumber(prefix, related.number);
      return t.rich('entry.link', {
        change,
        reference,
        title: related.title,
        link: requestLink(reference),
      });
    }
    case 'merge': {
      // A side this version doesn't know is told as merged into the other.
      const side = isMergeSide(to) ? to : 'into';
      const { related } = entry;
      if (!related) {
        return t('entry.mergeGone', { side });
      }
      const reference = formatRequestNumber(prefix, related.number);
      return t.rich('entry.merge', {
        side,
        reference,
        title: related.title,
        link: requestLink(reference),
      });
    }
    case 'rating': {
      // Stars this version doesn't know are told as the request rated, with what's stored.
      const stars = parseRatingStars(to) ?? 0;
      const earlier = parseRatingStars(from);
      let change: 'first' | 'changed' | 'comment' = 'first';
      if (earlier !== null) {
        change = earlier === stars ? 'comment' : 'changed';
      }
      return t('entry.rating', { change, from: earlier ?? 0, to: stars, most: MOST_STARS });
    }
    default:
      return t('entry.title', { from, to });
  }
}

/**
 * The conversation of a request: its entries, in the reader's order. When
 * the request has more entries than are loaded, a link to show earlier ones
 * comes before the oldest one shown: first with the oldest first, last with
 * the newest first. Without any entry yet, it says so; when the groups the
 * reader chose leave nothing to show, it says that instead, with a button
 * that shows everything again (in an `ActivityViewProvider`).
 *
 * @param props - Component props.
 * @param props.detail - The request, as its reader gets it.
 * @param props.address - The whole address of the request's page, for the note above code copied from a reply.
 * @param props.earlierHref - The page with earlier entries, or `null` when all are shown.
 * @param props.attaching - What attaching needs, while people can attach files: an edited text
 *   can then get files too.
 * @param props.removal - What removing a file needs, for a reader who may.
 * @returns The list of entries, or a line saying there are none.
 */
export default function Thread({
  detail,
  address,
  earlierHref,
  attaching = null,
  removal = null,
}: {
  detail: RequestDetail;
  address: string;
  earlierHref: string | null;
  attaching?: Attaching | null;
  removal?: RequestAttachmentRemoval | null;
}) {
  const t = useTranslations('requests.detail');
  const tNote = useTranslations('requests.note');
  const names = requestSideNames(detail);

  if (detail.entries.length === 0 && detail.activity.groups !== null) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm text-muted-foreground">{t('activity.nothingShown')}</p>
        <ShowEverythingButton>{t('activity.showEverything')}</ShowEverythingButton>
      </div>
    );
  }
  if (detail.entries.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('noReplies')}</p>;
  }

  const earlierLink = earlierHref && (
    <li>
      <ShowEarlierLink href={earlierHref}>
        {t('showEarlier', { count: detail.earlierEntries })}
      </ShowEarlierLink>
    </li>
  );
  const newestFirst = detail.activity.order === 'newest';

  return (
    <ol className="flex flex-col gap-5">
      <EntryOnArrival />
      {!newestFirst && earlierLink}
      {detail.entries.map((entry) => {
        if (entry.kind === 'comment' || entry.kind === 'note') {
          // An internal note reads like a reply, on the amber surface and with a badge that says
          // only the staff see it.
          const note = entry.kind === 'note';
          // Only the staff read a note, or any text of an internal request (which has no company):
          // its links to the staff's pages stay links.
          const staffOnly = note || detail.company === null;
          const source = {
            url: address,
            writer: personName(entry.author, names),
            at: entry.createdAt,
          };
          const text = entry.body && (
            <RequestText
              text={entry.body}
              id={entry.id}
              className={cn(
                'rounded-lg px-3 py-2 text-sm text-foreground',
                note ? 'bg-warning-soft' : 'bg-muted',
              )}
              source={source}
              names={names}
              staffOnly={staffOnly}
            />
          );
          return (
            <Entry
              key={entry.id}
              id={entry.id}
              leading={<PersonAvatar person={entry.author} names={names} />}
              person={entry.author}
              names={names}
              at={entry.createdAt}
              afterTime={
                <>
                  {note && (
                    <Badge tone="warning">
                      <Lock aria-hidden="true" className="mr-1 size-3" />
                      {tNote('badge')}
                    </Badge>
                  )}
                  <ViaMark via={entry.via} />
                  <SignedInAsMark mark={entry.signedInAs} author={entry.author} names={names} />
                  {entry.body && (
                    <EditedNote
                      text={entry.body}
                      id={entry.id}
                      source={source}
                      names={names}
                      staffOnly={staffOnly}
                      deleteFrom={detail.permissions.has('requests:delete') ? detail.number : null}
                    />
                  )}
                </>
              }
            >
              {entry.body?.edit ? (
                <EditableText
                  request={detail.number}
                  entry={entry.id}
                  note={note}
                  staffOnly={staffOnly}
                  edit={entry.body.edit}
                  attaching={attaching}
                  attached={attachedCount(entry.body.attachments)}
                >
                  {text}
                </EditableText>
              ) : (
                text
              )}
              <RequestAttachmentList
                attachments={entry.body?.attachments}
                names={names}
                removal={removal}
              />
            </Entry>
          );
        }
        const Icon = CHANGE_ICONS[entry.kind];
        return (
          <Entry
            key={entry.id}
            id={entry.id}
            leading={
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground">
                <Icon aria-hidden="true" className="size-4" />
              </span>
            }
            // A deadline passes by itself: nobody did it.
            person={entry.kind === 'deadline' ? null : entry.author}
            names={names}
            at={entry.createdAt}
            afterTime={
              <>
                <ViaMark via={entry.via} />
                <SignedInAsMark mark={entry.signedInAs} author={entry.author} names={names} />
              </>
            }
          >
            <p className="text-sm wrap-anywhere text-muted-foreground">
              <ChangeText
                entry={entry}
                audience={detail.audience}
                internal={detail.company === null}
                prefix={detail.prefix}
              />
            </p>
          </Entry>
        );
      })}
      {newestFirst && earlierLink}
    </ol>
  );
}
