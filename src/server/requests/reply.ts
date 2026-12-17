/**
 * @file Replying to a request: the conversation between a company and the
 * staff.
 */
import { eq } from 'drizzle-orm';

import { request, requestEntry } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { appUrl } from '@/lib/env';
import {
  maySetStatus,
  mayReplyWithStatus,
  requestSide,
  statusAfterReply,
  WRITTEN_TEXT_FORMAT,
} from '@/lib/requests';
import type { RequestStatus } from '@/lib/requests';
import { requestReplySchema, requestStatusSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { forbiddenError, ServiceError } from '../errors';
import { signedInAsWork } from '../signed-in-as';
import withoutStaffPageLinks from '../staff-links';
import claimAttachments from './attachment-claims';
import {
  assertReplyLimit,
  CHANGE_MOMENT,
  changeRequest,
  recordStatusChange,
  requestToChange,
  workingPermission,
  type WrittenTextOptions,
} from './change';
import syncDeadlines from './deadlines';
import { mentionedInText, storeMentions } from './mentions';
import { subscribeAutomatically } from './subscribers';
import { tellPeopleOnRequest } from './tell-people';
import { tellWebhooks } from './tell-webhooks';

/** A request someone may reply to, as {@link replyableRequest} finds it. */
export interface ReplyableRequest {
  /** Its ID. */
  id: string;
  /** Its number. */
  number: number;
  /** Its title. */
  title: string;
}

/**
 * The request someone may reply to now, when they may: what
 * {@link replyToRequest} checks before anything else (they see it, may
 * contribute there, and its company is active), without replying or counting
 * a reply. For a mail held as a reply to the request its subject names
 * (decision 0075), which is added only once its person confirms it.
 *
 * @param ctx - Service context.
 * @param actor - The person who would reply.
 * @param ref - The request's number or ID.
 * @returns The request, or `null` when they may not reply to it (or it doesn't exist).
 */
export async function replyableRequest(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
): Promise<ReplyableRequest | null> {
  try {
    const { request: found } = await requestToChange(ctx, actor, ref, 'requests:contribute');
    return { id: found.id, number: found.number, title: found.title };
  } catch (error) {
    // Not theirs to see, nor to reply to, or a deactivated company's.
    if (error instanceof ServiceError && error.code !== 'rate_limited') {
      return null;
    }
    throw error;
  }
}

/**
 * Replies to a request, and may set its status with the reply: the staff
 * ask the company something and wait for its answer ("waiting").
 *
 * Without a status, a reply from the company to a request that was waiting
 * for it puts the request back in progress. No such reply reopens a request
 * that is done or cancelled, and neither does one sent to wait for the
 * company: whether a reply sets the status asked for is `mayReplyWithStatus`,
 * the rules the request page offers its buttons by.
 *
 * Everyone else on the request is told by email (`tellPeopleOnRequest`).
 * The reply is stored without links to the staff's pages
 * (`withoutStaffPageLinks`): the company reads it. A reply to an internal
 * request keeps them, since only the staff read it, and is never sent as a
 * solution: nobody could approve it (decision 0048).
 *
 * A reply by email (decision 0072) comes `via: 'email'`, which its history
 * shows, and its `onStored` notes the mail in the reply's transaction, so a
 * mail is added exactly once.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:contribute` in the request's company.
 * @param input - Form input.
 * @param input.request - The request's number or ID.
 * @param input.body - The reply.
 * @param input.status - A status to set with it (`REQUEST_STATUSES`); empty to leave that to the reply.
 * @param input.attachments - Files the actor uploaded for the reply (`claimAttachments`).
 * @param options - How it came.
 * @param options.via - How the reply came, when it wasn't written on the request's page.
 * @param options.onStored - Runs in the reply's transaction, once it's stored.
 * @param options.uploadFiles - Uploads its files once the checks above have passed (a reply by
 *   email's), in place of `input.attachments`.
 * @returns The request's status after the reply.
 * @throws {ServiceError} `signed_in_as` when the sign-in as the actor ended meanwhile,
 *   `not_found` when the actor may not see the request, `forbidden` without
 *   `requests:contribute`, when the status isn't theirs to set, or for a solution on an
 *   internal request, `invalid` when the company is
 *   deactivated, `rate_limited` when the actor has replied too often
 *   (`RATE_LIMITS.requestRepliesPerUser`); `invalid` or `conflict` for files that can't be sent
 *   with it.
 * @throws {ZodError} When the reply or the status isn't valid.
 */
export default async function replyToRequest(
  ctx: ServiceContext,
  actor: Actor,
  input: { request: string; body: string; status?: string; attachments?: readonly string[] },
  options: WrittenTextOptions = {},
): Promise<{ status: RequestStatus }> {
  const access = await requestToChange(ctx, actor, input.request, 'requests:contribute');
  const { permissions } = access;
  const place = access.company === null ? 'internal' : 'company';
  const written = requestReplySchema.parse(input.body);
  const asked = input.status ? requestStatusSchema.parse(input.status) : null;
  if (asked && !maySetStatus(permissions, asked, place)) {
    throw forbiddenError();
  }
  await assertReplyLimit(ctx, actor);
  // The company reads it: a link to one of the staff's pages is kept as its text. Past the limit,
  // as reading the text costs time. Only the staff read an internal request, which keeps them.
  const body = place === 'internal' ? written : withoutStaffPageLinks(written, appUrl);
  // A reply by email's files, now that the reply is known to be theirs to send.
  const attachments = options.uploadFiles ? await options.uploadFiles() : (input.attachments ?? []);
  // The people it mentions, locked with the writer before the request.
  const mentionsFound = await mentionedInText(
    ctx.db,
    actor,
    { companyId: access.company?.id ?? null, requestId: access.request.id },
    body,
  );

  const side = requestSide(permissions);
  return changeRequest(
    ctx,
    actor,
    access,
    workingPermission(permissions),
    async (tx, locked) => {
      const entry = {
        requestId: locked.id,
        authorId: actor.id,
        authorSide: side,
        ...signedInAsWork(actor),
        createdAt: CHANGE_MOMENT,
      };
      const reply = firstRow(
        await tx
          .insert(requestEntry)
          .values({
            ...entry,
            kind: 'comment',
            body,
            bodyFormat: WRITTEN_TEXT_FORMAT,
            via: options.via ?? null,
          })
          .returning({ id: requestEntry.id }),
        'the new reply',
      );
      await options.onStored?.(tx);
      await claimAttachments(tx, actor, { requestId: locked.id, entryId: reply.id }, attachments);
      // Whoever replies follows the request from then on, and so do the people the reply mentions.
      await subscribeAutomatically(tx, locked.id, [actor.id]);
      // The people the reply mentions, once the reply they belong to is there.
      const mentioned = await storeMentions(tx, actor, {
        companyId: locked.companyId,
        requestId: locked.id,
        entryId: reply.id,
        written: body,
        mentioned: mentionsFound,
      });
      // A status the request can't move to as it is by now is left alone: the reply still counts. A
      // reply sent as the solution makes it wait for the company's approval (decision 0033).
      const allowed =
        asked !== null && mayReplyWithStatus(permissions, locked.status, asked, place);
      const status = asked && allowed ? asked : statusAfterReply(side, locked.status);
      const told = { request: locked, actorId: actor.id };
      if (status === locked.status) {
        await tx
          .update(request)
          .set({ lastActivityAt: CHANGE_MOMENT })
          .where(eq(request.id, locked.id));
        // The staff's first reply decides the response deadline.
        if (side === 'staff') {
          await syncDeadlines(tx, locked.id);
        }
        await tellPeopleOnRequest(tx, told, [{ event: 'reply', entryId: reply.id }], mentioned);
        await tellWebhooks(tx, { requestId: locked.id, typeKey: locked.type }, [
          { event: 'reply', entryId: reply.id },
        ]);
        return { status };
      }
      // After the reply, so the history reads: the reply, then what it did to the status.
      const changed = await recordStatusChange(
        tx,
        locked,
        status,
        actor,
        side,
        options.via ?? null,
      );
      // The people on the request hear of both, in one email.
      await tellPeopleOnRequest(
        tx,
        told,
        [
          { event: 'reply', entryId: reply.id },
          { event: 'status', entryId: changed },
        ],
        mentioned,
      );
      await tellWebhooks(tx, { requestId: locked.id, typeKey: locked.type }, [
        { event: 'reply', entryId: reply.id },
        { event: 'status', entryId: changed },
      ]);
      return { status };
    },
    { alsoLock: mentionsFound },
  );
}
