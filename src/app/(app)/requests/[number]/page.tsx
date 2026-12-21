/**
 * @file A request's page, served at `/requests/[number]`: its description
 * (what was asked, by whom), its conversation, and next to them its details:
 * status, who it's assigned to and who is subscribed, type and (for the
 * staff) priority, company, who raised it and when, the staff's first
 * response and its last activity; and under those, every file on it the
 * reader may open (the Files card), which the viewer steps through.
 * Its address names it the way people see it, with the staff's current
 * prefix (`/requests/AD-142`, decision 0085). The digits alone
 * (`/requests/142`) and the prefix in other capitals redirect there, as do
 * the short links `/r/142` and `/r/AD-142`.
 * Everyone who may see the request may open it: the staff, and the members
 * of its company while it's active. Anyone else gets the 404 page, as for a
 * number no request has.
 *
 * Everyone who reads it chooses which groups of its activity the
 * conversation shows (replies, internal notes for the staff, status changes,
 * other changes) and its order; that's saved with their account, and with
 * the newest first the reply form comes before the activity.
 *
 * Its custom fields (decision 0078) show as rows of the details or in a
 * Fields card under them, as each is placed; the staff's own only for the
 * staff.
 *
 * The tasks linked to it (decision 0090) show in a Tasks card to whoever
 * also sees their project, and the staff who work on requests and on a
 * project link one, or turn the request into a task there
 * (`tasksOfRequestPage`).
 *
 * Those who take part can reply. The staff who work on requests also pick
 * its status, assign it and edit its title, type and priority; people at the company
 * mark it done, cancel it or reopen it. The fields the reader may change
 * (`mayEditField`) are edited in one dialog. Everyone who reads it can subscribe
 * to it, and the staff who work on requests and the company's Admins change
 * who else is subscribed. A deactivated company's requests show no controls:
 * they can only be read. Who may do what comes from the rules in
 * `src/lib/requests/rules.ts` (`mayContribute`, `statusChoices`,
 * `mayChangeStatus`, `mayWaitWithReply`, `mayProposeSolution`, ...), which the
 * services apply too.
 */
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Suspense } from 'react';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import Alert from '@/components/ui/alert';
import Card from '@/components/ui/card';
import PageHeader from '@/components/ui/page-header';
import RelativeTime from '@/components/ui/relative-time';
import RowAction from '@/components/ui/row-action';
import { PageSkeleton } from '@/components/ui/skeleton';
import TextLink from '@/components/ui/text-link';
import ToastOnArrival from '@/components/ui/toast-on-arrival';
import cn from '@/lib/cn';
import ClientMessages from '@/lib/i18n/client-messages';
import {
  DESCRIPTION_ANCHOR,
  ENTRY_PARAM,
  entryAnchor,
  formatRequestNumber,
  isEntryId,
  mayAnswerSolution,
  mayRate,
  mayBeMerged,
  mayChangeStatus,
  mayContribute,
  mayProposeSolution,
  mayRemoveAttachment,
  mayUseSavedReplies,
  mayWaitWithReply,
  mayWriteNote,
  offeredActivityGroups,
  parseRatingStars,
  RATE_PARAM,
  REQUEST_STATUSES,
  requestPath,
  statusChoices,
  subscriberScope,
} from '@/lib/requests';
import { searchParam, type SearchParams } from '@/lib/search-params';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import appContext from '@/server/app-context';
import { attachmentsOn } from '@/server/attachments';
import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { checkedPageMetadata } from '@/server/page-metadata';
import { tasksOfRequestPage } from '@/server/request-tasks';
import {
  findRequest,
  findRequestAddress,
  getRequest,
  listAssignableStaff,
  listRequestTypes,
  listSubscribable,
  listTags,
  MAX_EARLIER_CHUNKS,
  type RequestDetail,
  type RequestFieldValueView,
} from '@/server/requests';

import { attachedCount } from '../../_attachments/attachment-list';
import AttachmentViewer, { type ViewableFile } from '../../_attachments/attachment-viewer';
import InternalLabel from '../../_requests/internal-label';
import RaisedForNote from '../../_requests/raised-for-note';
import RequestAttachmentList from '../../_requests/request-attachment-list';
import PersonLine, {
  PersonAvatar,
  personName,
  requestSideNames,
} from '../../_requests/request-person';
import RequestText from '../../_requests/request-text';
import SignedInAsMark from '../../_requests/signed-in-as-mark';
import {
  changeAssigneesAction,
  changeStatusAction,
  changeSubscriptionAction,
  removeAttachmentAction,
} from './actions';
import { ActivityControls, ActivityError, ActivityViewProvider } from './activity-view';
import ChangeAssignees, { type AssigneeChoice } from './change-assignees';
import ChangeSubscribers from './change-subscribers';
import ChangeTags, { type TagChoice } from './change-tags';
import DeleteRequestDialog from './delete-request-dialog';
import EditDetails, { type EditableType } from './edit-details';
import EditFields, { type EditableField } from './edit-fields';
import EditableText from './editable-text';
import EditedNote from './edited-note';
import FieldsCard from './field-values';
import MergeRequestDialog from './merge-request-dialog';
import RateRequestDialog from './rate-request-dialog';
import RelatedRequests, { EXAMPLE_NUMBER } from './related-requests';
import ReplyForm from './reply-form';
import RequestDates from './request-dates';
import RequestDetails from './request-details';
import RequestFiles from './request-files';
import RequestTasks from './request-tasks';
import RequestTime from './request-time';
import SolutionNotice from './solution-notice';
import StatusSelect from './status-select';
import Thread from './thread';
import type { TimeWorkerChoice } from './time-fields';
import ViaMark from './via-mark';
import WriteTabs from './write-tabs';

/**
 * Page metadata: "Request AD-142 · Adiutor" for those who may see the
 * request, and the 404 page's title for everyone else, who get the 404 page.
 * It names the request by its number, never by its title: titles end up in
 * the browser history, and a request's title is something a person wrote.
 */
// i18n-check t('requests.detail.title')
export const generateMetadata = checkedPageMetadata(
  'requests.detail.title',
  async (actor, { params }: PageProps<'/requests/[number]'>) => {
    try {
      const address = await findRequestAddress(appContext, (await params).number);
      if (address === null) {
        return null;
      }
      const { number, prefix } = await findRequest(appContext, actor, String(address.number));
      return { reference: formatRequestNumber(prefix, number) };
    } catch (error) {
      if (error instanceof ServiceError) {
        return null;
      }
      throw error;
    }
  },
);

/** How many earlier chunks of the conversation an address asks for: `?earlier=2`. */
const EARLIER_PATTERN = /^[1-9]\d?$/;

/**
 * Makes the renderer of the `<link>` tag in the notice on a merged request:
 * the original's number, as a link to its page. Defined outside the
 * component, so React keeps one component per render.
 *
 * @param reference - The original's number as people see it, e.g. "AD-142".
 * @returns The renderer.
 */
function originalLink(reference: string) {
  return function OriginalLink(chunks: ReactNode) {
    return <TextLink href={requestPath(reference)}>{chunks}</TextLink>;
  };
}

/** What a request's address may ask of its page, kept when an address redirects to the current one. */
const KEPT_PARAMS = [ENTRY_PARAM, RATE_PARAM, 'earlier', 'raised'] as const;

/**
 * The current address of a request someone opened at another one, such as a
 * link sent while addresses held the number alone (`/requests/142?entry=…`).
 * It asks the same of the page, and opens at the entry the link points at:
 * the browser keeps an address's anchor to itself, so it's added again.
 *
 * @param reference - The request's number with the current prefix, e.g. "AD-142".
 * @param query - The query of the address that was opened.
 * @returns The path, e.g. `/requests/AD-142?entry=<ID>#entry-<ID>`.
 */
function currentAddress(reference: string, query: SearchParams): string {
  const kept = new URLSearchParams();
  for (const name of KEPT_PARAMS) {
    const value = searchParam(query[name]);
    if (value) {
      kept.set(name, value);
    }
  }
  const entry = searchParam(query[ENTRY_PARAM]);
  const search = kept.size > 0 ? `?${kept}` : '';
  const anchor = isEntryId(entry) ? `#${entryAnchor(entry)}` : '';
  return `${requestPath(reference)}${search}${anchor}`;
}

/**
 * Loads and shows a request, with the controls its viewer may use. An
 * address that names it another way than its page's own (`142`, `ad-142`)
 * redirects there first. The client components below (`ReplyForm`,
 * `StatusSelect`, `EditDetails`, `EditFields`, `ChangeAssignees`,
 * `ChangeSubscribers`, `ChangeTags`) get
 * `requests` and `attachments` through `ClientMessages`.
 *
 * @param props - Component props.
 * @param props.params - Route parameters: the request's number, with the current prefix.
 * @param props.searchParams - Query parameters: `earlier`, how many earlier chunks of the
 *   conversation to show besides the latest, and `entry`, the entry a link (from an email)
 *   points at, which the conversation shows whatever groups the reader chose, with everything
 *   down to it, and `rate`, the stars clicked in the email that asks for a rating, which open
 *   the rating dialog with them chosen.
 */
async function RequestContent({
  params,
  searchParams,
}: {
  params: Promise<{ number: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const t = await getTranslations('requests.detail');
  const tRequests = await getTranslations('requests');
  const actor = await getActor();
  const [{ number: segment }, query] = await Promise.all([params, searchParams]);
  const named = await findRequestAddress(appContext, segment);
  // Another prefix than the current one, an earlier one too, or no number at all.
  if (named === null) {
    notFound();
  }
  const { number, reference } = named;
  // The digits alone, or the prefix in other capitals: the page is at the number as people see it.
  if (segment !== reference) {
    redirect(currentAddress(reference, query));
  }
  const asked = searchParam(query.earlier);
  const earlier =
    asked && EARLIER_PATTERN.test(asked) ? Math.min(Number(asked), MAX_EARLIER_CHUNKS) : 0;
  // The entry a link points at (`?entry=<id>#entry-<id>`): shown whatever groups the reader chose,
  // and with everything newer than it, however far back it is.
  const entry = searchParam(query.entry);
  let detail: RequestDetail;
  try {
    detail = await getRequest(appContext, actor, String(number), { earlier, entry });
  } catch (error) {
    // A request the viewer may not see ends on the 404 page, like one that doesn't exist.
    if (error instanceof ServiceError) {
      notFound();
    }
    throw error;
  }
  // The tasks linked to it in projects the reader sees, and where they may link or make one
  // (decision 0090): none while projects are off.
  const tasks = await tasksOfRequestPage(appContext, actor, String(number));
  // One chunk more than the page shows: more than asked for when the entry a link points at is
  // further back, since the conversation then shows everything down to it.
  const earlierHref =
    detail.earlierEntries > 0 && detail.earlierChunks < MAX_EARLIER_CHUNKS
      ? `${requestPath(reference)}?${new URLSearchParams({
          earlier: String(detail.earlierChunks + 1),
          ...(entry && { entry }),
        })}`
      : null;
  // An internal request has no company (decision 0048): only the staff read it, so its texts keep
  // their links to the staff's pages, as a note does.
  const internal = detail.company === null;
  const place = internal ? 'internal' : 'company';
  // Nobody changes the requests of a deactivated company; the services refuse it too.
  const contributes = mayContribute(detail.permissions, detail.company);
  const manages = contributes && detail.permissions.has('requests:manage');
  // What someone at the company may do with the request as it is: close it, or reopen it.
  const choices =
    contributes && !manages ? statusChoices(detail.permissions, detail.status, place) : [];
  const fields = { request: String(detail.number) };
  // "Send and wait for the company": only on a company's request that's worked on and doesn't wait
  // already. An internal request has no company to wait for.
  const canWait = manages && mayWaitWithReply(detail.permissions, detail.status, place);
  // "Send as solution": the staff, on a company's request that's worked on and doesn't wait for
  // approval. Nobody could approve one on an internal request.
  const canPropose = manages && mayProposeSolution(detail.permissions, detail.status, place);
  // The company's Admins and Clients answer a solution that waits for them.
  const answers = contributes && mayAnswerSolution(detail.permissions, detail.status);
  // The company's Admins and Clients rate a done request, while ratings are on (decision 0079).
  const rates =
    contributes && detail.ratingsOn && mayRate(detail.permissions, detail.status, place);
  // Who the staff may assign: everyone who can be, and anyone assigned now who no longer could
  // be (gone meanwhile), so the dialog can still remove them.
  const assigned = detail.assignees.flatMap(({ userId }) => (userId ? [userId] : []));
  const assigneeChoices: AssigneeChoice[] = [];
  // Who staff Admins and Managers may log time for: everyone who can be assigned.
  const timeWorkers: TimeWorkerChoice[] = [];
  // The types the request can be given: the active ones, and the one it has, archived or not.
  const typeChoices: EditableType[] = [];
  // The tags the staff may put on it: every tag, archived ones too (the dialog offers an archived
  // one only to take it off). Only a reader who sees tags gets them (decision 0073).
  let tagChoices: TagChoice[] = [];
  if (manages) {
    const [staff, types, tags] = await Promise.all([
      listAssignableStaff(appContext, actor),
      listRequestTypes(appContext, actor),
      detail.tags ? listTags(appContext, actor) : [],
    ]);
    tagChoices = tags;
    types.forEach(({ key, name, startingPriority, archived }) => {
      if (startingPriority && (!archived || key === detail.type)) {
        typeChoices.push({ key, name, startingPriority });
      }
    });
    assigneeChoices.push(...staff.map(({ id, name }) => ({ id, name, isViewer: id === actor.id })));
    if (detail.time?.audience === 'staff' && detail.time.mayLogForOthers) {
      timeWorkers.push(...staff.map(({ id, name }) => ({ id, name, isViewer: id === actor.id })));
    }
    detail.assignees.forEach(({ userId, name, isViewer }) => {
      if (userId && !staff.some(({ id }) => id === userId)) {
        assigneeChoices.push({ id: userId, name, isViewer });
      }
    });
  }
  // The custom fields the reader may change, as the service decided (`mayEditField`).
  const editableFields: EditableField[] = detail.fields.flatMap((field) =>
    field.editable
      ? [
          {
            key: field.key,
            name: field.name,
            description: field.description,
            kind: field.kind,
            multiple: field.multiple,
            filledBy: field.filledBy,
            options: field.options,
            written: field.written,
            chosen: field.chosen.map(({ key }) => key),
          },
        ]
      : [],
  );
  let fieldsAudience: 'staff' | 'internal' | 'company' = 'company';
  if (internal) {
    fieldsAudience = 'internal';
  } else if (detail.permissions.has('requests:view-internal')) {
    fieldsAudience = 'staff';
  }
  // One dialog for every field the viewer may change, on each card that shows one of them.
  const editFields = (
    <EditFields request={detail.number} fields={editableFields} audience={fieldsAudience} />
  );
  /**
   * Whether the viewer may change a field that's placed there.
   *
   * @param placement - Where: in Details, or in the Fields card.
   */
  const mayEditIn = (placement: RequestFieldValueView['placement']) =>
    detail.fields.some((field) => field.editable && field.placement === placement);
  // The staff merge a duplicate while it's still worked on.
  const mayMerge = manages && !detail.company?.deactivated && mayBeMerged(detail);
  // Staff Admins delete a request for good, whatever its status or its company's (decision 0099).
  const deletes = detail.permissions.has('requests:delete');
  // Whose subscriptions the viewer changes besides their own, and who they can subscribe then.
  const scope = detail.company?.deactivated ? 'self' : subscriberScope(detail.permissions);
  const subscriberChoices =
    scope === 'self' ? [] : await listSubscribable(appContext, actor, String(detail.number));
  // Files go with what the reader writes, while people can attach files.
  const on = contributes ? await attachmentsOn(appContext) : null;
  const attaching = on && { maxFileMb: on.maxFileMb };
  // The staff who work on requests remove files, whatever the switch says.
  const removal =
    contributes && mayRemoveAttachment(detail.permissions)
      ? { request: detail.number, action: removeAttachmentAction }
      : null;

  const names = requestSideNames(detail);
  // The request's whole address, for the note above code copied from its texts.
  const address = `${appContext.baseUrl}${requestPath(reference)}`;

  // What the reader writes: at the end of the activity, or before it with the newest first, set
  // apart from it by a line. Both are keyed, so a change of order moves them rather than starting
  // the reply form again: a reply that's half written stays.
  const newestFirst = detail.activity.order === 'newest';
  const thread = (
    <Thread
      key="thread"
      detail={detail}
      address={address}
      earlierHref={earlierHref}
      attaching={attaching}
      removal={removal}
    />
  );
  const writing = contributes && (
    <div
      key="writing"
      className={cn(
        'flex flex-col gap-6',
        detail.entries.length > 0 &&
          (newestFirst ? 'border-b border-border pb-6' : 'border-t border-border pt-6'),
      )}
    >
      {/* A solution that waits for the reader's answer: above the form, wherever it stands. */}
      {answers && <SolutionNotice request={detail.number} />}
      {mayWriteNote(detail.permissions) ? (
        // The staff who work on requests also write internal notes, on a tab of their own.
        <WriteTabs
          request={detail.number}
          canWait={canWait}
          canPropose={canPropose}
          staffOnly={internal}
          attaching={attaching}
          // Their own setting: never while a staff member is signed in as them (decision 0074).
          savedReplies={!actor.signedInAs && mayUseSavedReplies(detail.permissions)}
        />
      ) : (
        <ReplyForm
          request={detail.number}
          canWait={canWait}
          canPropose={canPropose}
          staffOnly={internal}
          attaching={attaching}
        />
      )}
    </div>
  );

  const descriptionSource = {
    url: address,
    // Who wrote it: for a request raised for someone, the staff member who raised it for them.
    writer: personName(detail.raisedOnBehalf ?? detail.raisedBy, names),
    at: detail.createdAt,
  };
  const descriptionText = (
    <RequestText
      text={detail.description}
      id="description"
      className="text-sm text-foreground"
      source={descriptionSource}
      names={names}
      staffOnly={internal}
    />
  );

  // Every file on the request the reader may open, in the page's order, for the viewer to step
  // through: also those on replies further back than the page shows, or in groups it hides.
  const viewable: ViewableFile[] = detail.files.map(({ id, name, size, preview }) => ({
    id,
    name,
    size,
    preview,
  }));

  return (
    <ClientMessages namespaces={['requests', 'attachments']}>
      <RecentConfirmationProvider
        required={actor.canConfirmSessions}
        // Each control adds its card's anchor.
        returnTo={
          earlier > 0 ? `${requestPath(reference)}?earlier=${earlier}` : requestPath(reference)
        }
        {...confirmationWindow(actor.mfaConfirmedUntil)}
      >
        <AttachmentViewer files={viewable}>
          <PageHeader
            title={<span className="wrap-anywhere">{detail.title}</span>}
            description={
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-mono">{reference}</span>
                <span aria-hidden="true">·</span>
                {detail.company ? (
                  <TextLink standalone href={`/companies/${detail.company.slug}`}>
                    {detail.company.name}
                  </TextLink>
                ) : (
                  <InternalLabel />
                )}
              </span>
            }
            back={{ href: '/requests', label: t('back') }}
          />

          {/* Set by the redirect after the request was raised; not part of any link on this page. */}
          {searchParam(query.raised) === '1' && (
            <ToastOnArrival message={t('justRaised')} param="raised" />
          )}

          {detail.company?.deactivated && <Alert tone="info">{t('deactivated')}</Alert>}

          {/* A merged duplicate says where its conversation goes on; its reply form stays. */}
          {detail.mergedInto && (
            <Alert tone="info">
              {t.rich('merged', {
                reference: formatRequestNumber(detail.prefix, detail.mergedInto.number),
                title: detail.mergedInto.title,
                link: originalLink(formatRequestNumber(detail.prefix, detail.mergedInto.number)),
              })}
            </Alert>
          )}

          {/* On a wide screen the details stand next to the description and the conversation; on a
          narrower one they come between the two, in the order they're read. */}
          {/* The first row is as tall as the description; what the details need beyond it goes to
          the second, so no gap opens between the description and the conversation. */}
          <div className="flex flex-col gap-6 xl:grid xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_1fr] xl:items-start">
            <div className="xl:col-start-1 xl:row-start-1">
              {/* Its anchor is where an email about a mention in the description links to. */}
              <Card id={DESCRIPTION_ANCHOR} title={t('description')}>
                {/* Who asked and when, then what they asked, across the card's full width. */}
                <div className="flex flex-col gap-4">
                  <div className="flex items-center gap-3">
                    <PersonAvatar person={detail.raisedBy} names={names} />
                    <PersonLine person={detail.raisedBy} names={names}>
                      <span className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
                        <RelativeTime date={detail.createdAt} />
                        <ViaMark via={detail.via} />
                        {detail.raisedOnBehalf && (
                          <RaisedForNote
                            staff={detail.raisedOnBehalf}
                            person={detail.raisedBy}
                            names={names}
                          />
                        )}
                        <SignedInAsMark
                          mark={detail.raisedSignedInAs}
                          author={detail.raisedOnBehalf ?? detail.raisedBy}
                          names={names}
                        />
                        <EditedNote
                          text={detail.description}
                          id="description"
                          source={descriptionSource}
                          names={names}
                          staffOnly={internal}
                          deleteFrom={deletes ? detail.number : null}
                        />
                      </span>
                    </PersonLine>
                  </div>
                  {detail.description.edit ? (
                    <EditableText
                      request={detail.number}
                      entry={null}
                      edit={detail.description.edit}
                      staffOnly={internal}
                      attaching={attaching}
                      attached={attachedCount(detail.description.attachments)}
                    >
                      {descriptionText}
                    </EditableText>
                  ) : (
                    descriptionText
                  )}
                  <RequestAttachmentList
                    attachments={detail.description.attachments}
                    names={names}
                    removal={removal}
                  />
                </div>
              </Card>
            </div>

            {/* The details, and every file on the request under them: on a narrow screen, between the
            description and the conversation. */}
            <div className="flex flex-col gap-6 xl:col-start-2 xl:row-span-2 xl:row-start-1">
              <RequestDetails
                detail={detail}
                statusControl={
                  manages ? (
                    <StatusSelect
                      request={detail.number}
                      status={detail.status}
                      // The status it has and the ones the staff may move it to: waiting for
                      // approval comes only with "Send as solution", so the select only shows it
                      // while the request has it.
                      options={REQUEST_STATUSES.filter(
                        (status) =>
                          status === detail.status ||
                          mayChangeStatus(detail.permissions, detail.status, status, place),
                      ).map((status) => ({
                        value: status,
                        label: tRequests('status', { status, audience: detail.audience }),
                      }))}
                    />
                  ) : null
                }
                editDetails={
                  manages &&
                  detail.priority && (
                    <EditDetails
                      request={detail.number}
                      internal={internal}
                      details={{
                        title: detail.title,
                        type: detail.type,
                        priority: detail.priority,
                      }}
                      types={typeChoices}
                    />
                  )
                }
                assignToMe={
                  manages &&
                  !detail.assignees.some(({ isViewer }) => isViewer) && (
                    <RowAction
                      action={changeAssigneesAction}
                      allowedWhileSignedInAs
                      fields={{ ...fields, add: actor.id }}
                      label={tRequests('controls.assignToMe')}
                      doneMessage={tRequests('saved.assignedYou')}
                    />
                  )
                }
                changeAssignees={
                  manages && (
                    <ChangeAssignees
                      request={detail.number}
                      choices={assigneeChoices}
                      assigned={assigned}
                      internal={internal}
                    />
                  )
                }
                // Someone it's assigned to follows it as that. One button that stays where it is, so
                // the keyboard keeps its place when its text changes.
                subscription={
                  !detail.company?.deactivated &&
                  !detail.assignees.some(({ isViewer }) => isViewer) && (
                    <RowAction
                      action={changeSubscriptionAction}
                      allowedWhileSignedInAs
                      fields={{ ...fields, subscribe: detail.subscribed ? 'no' : 'yes' }}
                      label={
                        detail.subscribed
                          ? tRequests('controls.unsubscribe')
                          : tRequests('controls.subscribe')
                      }
                    />
                  )
                }
                changeSubscribers={
                  scope !== 'self' && (
                    <ChangeSubscribers
                      request={detail.number}
                      choices={subscriberChoices}
                      company={names.company}
                      scope={scope}
                      internal={internal}
                    />
                  )
                }
                ratingControls={
                  rates && (
                    <RateRequestDialog
                      request={detail.number}
                      arrivedWith={parseRatingStars(searchParam(query[RATE_PARAM]))}
                      current={
                        detail.rating && {
                          stars: detail.rating.stars,
                          comment: detail.rating.comment,
                        }
                      }
                    />
                  )
                }
                changeTags={
                  manages &&
                  detail.tags && (
                    <ChangeTags
                      request={detail.number}
                      choices={tagChoices}
                      current={detail.tags.map(({ key }) => key)}
                    />
                  )
                }
                editFields={mayEditIn('details') && editFields}
                controls={
                  (choices.length > 0 || mayMerge || deletes) && (
                    <>
                      {choices.includes('done') && (
                        <RowAction
                          action={changeStatusAction}
                          allowedWhileSignedInAs
                          fields={{ ...fields, status: 'done', from: detail.status }}
                          label={tRequests('controls.markDone')}
                          variant="primary"
                        />
                      )}
                      {choices.includes('cancelled') && (
                        <RowAction
                          action={changeStatusAction}
                          allowedWhileSignedInAs
                          fields={{ ...fields, status: 'cancelled', from: detail.status }}
                          label={tRequests('controls.cancel')}
                          confirm={{
                            title: tRequests('controls.cancelTitle'),
                            description: tRequests('controls.cancelDescription'),
                            // "Cancel" next to "Cancel request" would say nothing.
                            cancelLabel: tRequests('controls.keep'),
                          }}
                        />
                      )}
                      {mayMerge && (
                        <MergeRequestDialog
                          request={detail.number}
                          example={formatRequestNumber(detail.prefix, EXAMPLE_NUMBER)}
                        />
                      )}
                      {choices.includes('open') && (
                        <RowAction
                          action={changeStatusAction}
                          allowedWhileSignedInAs
                          fields={{ ...fields, status: 'open', from: detail.status }}
                          label={tRequests('controls.reopen')}
                        />
                      )}
                      {deletes && (
                        <DeleteRequestDialog
                          request={detail.number}
                          reference={reference}
                          hasTime={(detail.time?.entries.length ?? 0) > 0}
                          hasTasks={tasks.tasks.length > 0}
                        />
                      )}
                    </>
                  )
                }
              />
              <FieldsCard fields={detail.fields} editFields={mayEditIn('card') && editFields} />
              <RequestDates detail={detail} />
              {detail.links && (
                <RelatedRequests detail={detail} links={detail.links} manages={manages} />
              )}
              <RequestTasks request={detail.number} prefix={detail.prefix} view={tasks} />
              {detail.time && (
                <RequestTime detail={detail} time={detail.time} workers={timeWorkers} />
              )}
              <RequestFiles detail={detail} />
            </div>

            <div className="xl:col-start-1 xl:row-start-2">
              <ActivityViewProvider
                view={detail.activity}
                offered={offeredActivityGroups(detail.permissions)}
              >
                <Card title={t('conversation')} actions={<ActivityControls />}>
                  <div className="flex flex-col gap-6">
                    <ActivityError />
                    {newestFirst ? [writing, thread] : [thread, writing]}
                  </div>
                </Card>
              </ActivityViewProvider>
            </div>
          </div>
        </AttachmentViewer>
      </RecentConfirmationProvider>
    </ClientMessages>
  );
}

/**
 * The request page.
 */
export default function RequestPage({ params, searchParams }: PageProps<'/requests/[number]'>) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <RequestContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
