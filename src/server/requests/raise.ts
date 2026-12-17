/**
 * @file Raising a request: someone at a company asks the staff for
 * something, or the staff raise it for the company, or for someone there
 * who asked them (decision 0047), or raise an internal request, their own,
 * which has no company and only the staff read (decision 0048).
 */
import type { DatabaseTransaction } from '@/db';
import { request } from '@/db/schema';
import { getInternalRequestPermissions } from '@/lib/authz/permissions';
import { firstRow } from '@/lib/defined';
import { appUrl } from '@/lib/env';
import { type EntryVia, INTERNAL_CHOICE, requestSide, WRITTEN_TEXT_FORMAT } from '@/lib/requests';
import {
  requestCompanySchema,
  requestDescriptionSchema,
  requestPrioritySchema,
  requestTitleSchema,
} from '@/lib/validation';

import { assertPermission, type CompanyAccess, getCompanyAccess } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { companyDeactivatedError, forbiddenError, notFoundError } from '../errors';
import { assertRateLimit, RATE_LIMITS } from '../rate-limit';
import { incrementSetting } from '../settings';
import { actingUserId, signedInAsWork } from '../signed-in-as';
import withoutStaffPageLinks from '../staff-links';
import claimAttachments from './attachment-claims';
import { assertStillMayChange } from './change';
import syncDeadlines from './deadlines';
import { mentionedInText, storeMentions } from './mentions';
import { assertStillRaisableFor, personToRaiseFor, raisedForSchema } from './raise-for';
import { checkRaisedFieldValues, storeRaisedFieldValues } from './request-fields';
import { subscribeAutomatically } from './subscribers';
import { tellMentioned, tellRaisedFor, tellRaiser, tellStaffOfNewRequest } from './tell-people';
import { tellWebhooks } from './tell-webhooks';
import { typeToGive } from './types';

/**
 * Takes the next request number: one more than the last (the
 * `requests.last_number` setting), in the raising transaction, so two
 * requests never share a number and a request that isn't raised after all
 * uses none up. The first request makes the setting's row. Whoever takes a
 * number holds the row until their transaction ends, so it's taken right
 * before the request is stored.
 *
 * It also reads the database's clock once the number is taken, in the same
 * statement: the moment the request is raised. Not `now()`, which is when
 * the transaction started, before it waited for its number: a request would
 * then seem raised before the one numbered just before it. One reading for
 * the request's two times, which each would otherwise read for itself.
 *
 * @param tx - The raising transaction.
 * @returns The number, and the moment it was taken.
 */
async function nextRequestNumber(
  tx: DatabaseTransaction,
): Promise<{ number: number; takenAt: Date }> {
  const { value, takenAt } = await incrementSetting(tx, 'requests.last_number');
  return { number: value, takenAt };
}

/**
 * Where a new request is raised, and what the actor may do there: a company
 * they may see, or the internal requests (`INTERNAL_CHOICE`), where only
 * their staff role counts (`getInternalRequestPermissions`).
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param companyRef - The company's ID or URL name, or `INTERNAL_CHOICE`.
 * @returns The company (`null` for an internal request) and the actor's permissions there.
 * @throws {ServiceError} `not_found` when the actor may not see the company, or isn't on the
 *   staff and asks for an internal request.
 */
async function placeToRaise(
  ctx: ServiceContext,
  actor: Actor,
  companyRef: string,
): Promise<Pick<CompanyAccess, 'permissions'> & { company: CompanyAccess['company'] | null }> {
  if (companyRef !== INTERNAL_CHOICE) {
    return getCompanyAccess(ctx.db, actor, companyRef);
  }
  const permissions = getInternalRequestPermissions(actor);
  // Like a company they can't see, for anyone who isn't on the staff.
  if (!permissions.has('requests:view')) {
    throw notFoundError();
  }
  return { company: null, permissions };
}

/**
 * Raises a request in a company. Whoever raises it chooses its type, which
 * sets its priority; only the staff who work on requests can choose another
 * priority, and from anyone else a priority is ignored.
 *
 * The staff who work on requests can raise it for someone at the company
 * who asked them (`raisedFor`, their key: decision 0047). That person is
 * then who raised it, on the company's side, and the staff member is kept
 * with it (`createdOnBehalfBy`); both follow it, and the person is told by
 * email. Someone else can't name anyone.
 *
 * The staff who work on requests also raise internal requests, their own
 * (`companyId` is `INTERNAL_CHOICE`, decision 0048): without a company, for
 * nobody else, and only the staff read them, so the description keeps its
 * links to the staff's pages.
 *
 * It starts with the values of the custom fields the company fills in
 * (decision 0078), checked past the rate limit and before anything is
 * stored (and again in the transaction): every required one must be filled
 * in ("Fill in {field}."), except on an internal request, which no company
 * fills in, and on one raised from a mail (`via`), which can't fill them in:
 * its person or the staff fill them in on the request. Anything sent for
 * another field (one only the staff fill in, an archived one) is left out.
 * Its values leave no entry in the history: the request starts with them.
 *
 * The transaction first checks the actor's right and the company again as
 * they are by then (`assertStillMayChange`; for a request raised for
 * someone, that the actor still works on requests), so someone who lost the
 * right while the request was under way raises nothing. Whoever it's raised
 * for and the people the description mentions (`mentionedInText`, found
 * before it) are locked with the actor then, before anything points at
 * them. A staff member signed in
 * as the actor may raise it for them, and is recorded (decision 0028). The
 * description is stored without links to the staff's pages
 * (`withoutStaffPageLinks`): the company reads it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:contribute` in the company.
 * @param input - Form input.
 * @param input.companyId - The company's ID or URL name, or `INTERNAL_CHOICE` for an internal
 *   request; empty when none was chosen.
 * @param input.title - What it's about, in one line.
 * @param input.description - What's asked.
 * @param input.type - What kind of request it is: a type's key, which must exist and not be
 *   archived.
 * @param input.priority - A priority, from the staff (`REQUEST_PRIORITIES`); empty for the type's.
 * @param input.attachments - Files the actor uploaded for the description (`claimAttachments`).
 * @param input.raisedFor - The key of the person at the company it's raised for
 *   (`listRaisableFor`), from the staff; empty when the actor raises it.
 * @param input.fields - What was filled in for the custom fields, by key: a text, or the keys of
 *   the options chosen; a field left out isn't filled in.
 * @param options - How it came, and what to store with it.
 * @param options.via - How it came, when it wasn't raised on the page: by email, a mail its
 *   person confirmed, which skips required fields a mail can't fill in, or through the API.
 * @param options.onStored - Runs in the request's transaction once it's stored, after its
 *   files are claimed, e.g. to note the mail it came from as used.
 * @param options.uploadFiles - Uploads its files once every check before the request is stored
 *   has passed, its rate limit included, and gives their uploads in place of
 *   `input.attachments`: a mail that's refused never costs its person their uploads.
 * @returns The new request's ID and number.
 * @throws {ServiceError} `not_found` when the actor may not see the company (or isn't on the
 *   staff and asks for an internal request), `forbidden` without `requests:contribute`, or
 *   with a `raisedFor` but without `requests:manage` or for an internal request,
 *   `invalid` when the company is deactivated, the type can't be chosen
 *   (`errors.requestTypes.unavailable`) or `raisedFor` stands for nobody the request can be
 *   raised for, by then too (`errors.requests.notRaisableFor`), a required field isn't filled in
 *   (`errors.fields.required`), a choice doesn't fit (`errors.fields.oneChoice`,
 *   `errors.fields.unavailable`) or a value doesn't fit its field's kind or limits, naming the
 *   field (`errors.fields.number`, `day`, `yesNo`, `tooLong`, `text`), `rate_limited` when
 *   whoever acts has raised
 *   too many requests (`RATE_LIMITS.requestsPerUser`), `signed_in_as` when the sign-in as the
 *   actor ended meanwhile; `invalid` or `conflict` for files that can't be sent with it.
 * @throws {ZodError} When no company was chosen (asked first, like the form does), or the
 *   title, description, type, priority or `raisedFor` isn't valid.
 */
export default async function raiseRequest(
  ctx: ServiceContext,
  actor: Actor,
  input: {
    companyId: string;
    title: string;
    description: string;
    type: string;
    priority?: string;
    raisedFor?: string;
    attachments?: readonly string[];
    fields?: Readonly<Record<string, string | readonly string[] | null>>;
  },
  options: {
    via?: EntryVia;
    onStored?: (tx: DatabaseTransaction, raised: { id: string; number: number }) => Promise<void>;
    uploadFiles?: () => Promise<readonly string[]>;
  } = {},
): Promise<{ id: string; number: number }> {
  // A company that wasn't chosen is a field to fill in, not a page that doesn't exist.
  const companyRef = requestCompanySchema.parse(input.companyId);
  const { company, permissions } = await placeToRaise(ctx, actor, companyRef);
  assertPermission(permissions, 'requests:contribute');
  if (company?.deactivatedAt) {
    throw companyDeactivatedError();
  }
  // Only the staff who work on requests raise one for someone else, and only at a company.
  const raisedForKey = raisedForSchema.parse(input.raisedFor ?? '');
  if (raisedForKey) {
    assertPermission(permissions, 'requests:manage');
    if (company === null) {
      throw forbiddenError();
    }
  }
  const title = requestTitleSchema.parse(input.title);
  const written = requestDescriptionSchema.parse(input.description);
  const { key: type, startingPriority } = await typeToGive(ctx.db, input.type);
  const priority =
    permissions.has('requests:manage') && input.priority
      ? requestPrioritySchema.parse(input.priority)
      : startingPriority;
  const raisedFor =
    raisedForKey && company ? await personToRaiseFor(ctx.db, company.id, raisedForKey) : null;
  await assertRateLimit(ctx, `request:user:${actingUserId(actor)}`, RATE_LIMITS.requestsPerUser);
  // Past the limit, as reading the fields and their options costs queries.
  const fieldValues = await checkRaisedFieldValues(ctx.db, input.fields ?? {}, {
    // A mail can't fill in fields, so only a request raised by email skips the required ones.
    required: company !== null && options.via !== 'email',
  });
  // The company reads it: a link to one of the staff's pages is kept as its text. Past the limit,
  // as reading the text costs time. Only the staff read an internal request, which keeps them.
  const description = company === null ? written : withoutStaffPageLinks(written, appUrl);
  const companyId = company?.id ?? null;
  const attachments = options.uploadFiles ? await options.uploadFiles() : (input.attachments ?? []);

  const work = signedInAsWork(actor);
  // The people the description mentions, locked with the writer (and whoever it's raised for).
  const mentionsFound = await mentionedInText(
    ctx.db,
    actor,
    { companyId, requestId: null },
    description,
  );

  return ctx.db.transaction(async (tx) => {
    // Raising it for someone takes working on requests, by then too.
    await assertStillMayChange(
      tx,
      actor,
      companyId,
      raisedFor ? 'requests:manage' : 'requests:contribute',
      [...(raisedFor ? [raisedFor] : []), ...mentionsFound],
    );
    if (raisedFor && companyId) {
      await assertStillRaisableFor(tx, companyId, raisedFor);
    }
    const { number, takenAt } = await nextRequestNumber(tx);
    const raised = firstRow(
      await tx
        .insert(request)
        .values({
          number,
          companyId,
          title,
          description,
          descriptionFormat: WRITTEN_TEXT_FORMAT,
          type,
          priority,
          // Raised for someone, it's theirs, on the company's side, and the staff member is kept.
          createdBy: raisedFor ?? actor.id,
          createdBySide: raisedFor ? 'company' : requestSide(permissions),
          createdOnBehalf: raisedFor !== null,
          createdOnBehalfBy: raisedFor ? actor.id : null,
          createdSignedInAs: work.signedInAs,
          createdSignedInAsStaffId: work.signedInAsStaffId,
          via: options.via ?? null,
          // Raised and last active at one moment: when its number was taken.
          createdAt: takenAt,
          lastActivityAt: takenAt,
        })
        .returning({ id: request.id, number: request.number }),
      'the new request',
    );
    // Its custom fields' values: what it starts with, so no history.
    await storeRaisedFieldValues(tx, raised.id, fieldValues);
    // The files the actor uploaded for the description: theirs, when they raise it for someone.
    await claimAttachments(tx, actor, { requestId: raised.id, entryId: null }, attachments);
    await options.onStored?.(tx, raised);
    // Whoever raises a request follows it, and so do whoever it's raised for and the people its
    // description mentions.
    await subscribeAutomatically(tx, raised.id, raisedFor ? [actor.id, raisedFor] : [actor.id]);
    // The people the description mentions, once the request it belongs to is there.
    const mentioned = await storeMentions(tx, actor, {
      companyId,
      requestId: raised.id,
      entryId: null,
      written: description,
      mentioned: mentionsFound,
    });
    // A new request emails whoever it's raised for, the people its description mentions and the
    // staff who chose emails about new requests (decision 0064). Whoever it's raised for reads
    // the description in their own email.
    await tellMentioned(
      tx,
      { requestId: raised.id, entryId: null, actorId: actor.id },
      mentioned.filter((userId) => userId !== raisedFor),
    );
    if (raisedFor) {
      await tellRaisedFor(tx, { requestId: raised.id, actorId: actor.id, raisedFor });
    }
    await tellStaffOfNewRequest(tx, {
      requestId: raised.id,
      actorId: actor.id,
      raisedBy: raisedFor ?? actor.id,
    });
    // Someone at a company who raised it themselves is told the staff received it.
    if (company && !raisedFor && requestSide(permissions) === 'company') {
      await tellRaiser(tx, { requestId: raised.id, raiserId: actor.id });
    }
    // The webhooks that chose new requests hear of it.
    await tellWebhooks(tx, { requestId: raised.id, typeKey: type }, [
      { event: 'raised', entryId: null },
    ]);
    // Its company's SLA gives it its deadlines.
    await syncDeadlines(tx, raised.id);
    return raised;
  });
}
