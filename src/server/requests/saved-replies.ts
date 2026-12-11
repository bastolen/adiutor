/**
 * @file Saved replies (decision 0074): texts the staff who work on requests
 * keep, to put into a reply or an internal note with one choice. A staff
 * member's own replies are theirs alone: no one else reads, changes or learns
 * of them, staff Admins included, and nobody reaches them while signed in as
 * someone. Shared replies are read by everyone who works on requests and kept
 * by the staff Admins (`staff:manage`), who change them like a setting, with
 * an audit event. A reply holds no mentions and no files; its placeholders
 * are filled in only when it's put into a request's text.
 */
import { and, asc, eq, isNull, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { savedReply, user } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import {
  cleanMultilineText,
  fillPlaceholders,
  formatRequestNumber,
  MAX_OWN_SAVED_REPLIES,
  MAX_SHARED_SAVED_REPLIES,
  mayUseSavedReplies,
  mentionsAsText,
  savedReplyExcerpt,
} from '@/lib/requests';
import {
  type Paged,
  resolveTableState,
  type TableDefinition,
  type TableState,
} from '@/lib/tables/table-state';
import {
  OWN_SAVED_REPLIES_TABLE,
  type SavedReplySort,
  SHARED_REPLIES_TABLE,
} from '@/lib/tables/tables';
import { savedReplyBodySchema, savedReplyTitleSchema } from '@/lib/validation';

import {
  assertNotSignedInAs,
  assertPermission,
  getGlobalPermissions,
  getStaffPermissionsInCompanies,
} from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { forbiddenError, notFoundError, parseId, ServiceError } from '../errors';
import { orderTerms, paginate, textOrder } from '../pagination';
import getRequestPrefix from '../people/request-prefix';
import { assertRateLimit, RATE_LIMITS } from '../rate-limit';
import { getRequestAccess } from './access';

/** A saved reply as the tables that manage it show it, with its text as it was saved. */
export interface SavedReplyView {
  /** Its ID. */
  id: string;
  /** What it's found by. */
  title: string;
  /** Its text, in Markdown, with its placeholders as written. */
  body: string;
  /** When it was added. */
  addedAt: Date;
}

/** A saved reply as the list in a request's reply and note fields offers it. */
export interface SavedReplyChoice {
  /** Its ID. */
  id: string;
  /** What it's found by. */
  title: string;
  /** Its text, in Markdown, with its placeholders filled in for the request. */
  text: string;
  /** A short excerpt of its text as plain text, for the list. */
  excerpt: string;
}

/** The saved replies a staff member may put into a request's text, in the list's two groups. */
export interface SavedReplyChoices {
  /** Their own, by title. */
  own: SavedReplyChoice[];
  /** The shared ones, by title. */
  shared: SavedReplyChoice[];
}

/** What's filled in for a saved reply. */
interface SavedReplyInput {
  /** Its title. */
  title: string;
  /** Its text, in Markdown. */
  body: string;
}

/** Whose replies a change is about: the actor's own, or the shared ones. */
type Owner = { shared: false; userId: string } | { shared: true };

/**
 * Checks that the actor may use saved replies at all: a staff member who
 * works on requests, not signed in as someone (whose own replies are theirs
 * alone, and whose request work never needs them).
 *
 * @param actor - The acting user.
 * @throws {ServiceError} `signed_in_as`, or `forbidden` without `requests:manage`.
 */
function assertUsesSavedReplies(actor: Actor): void {
  assertNotSignedInAs(actor);
  if (!mayUseSavedReplies(getStaffPermissionsInCompanies(actor))) {
    throw forbiddenError();
  }
}

/**
 * Checks that the actor may change the replies of an owner: their own as
 * someone who uses saved replies, the shared ones as a staff Admin.
 *
 * @param actor - The acting user.
 * @param owner - Whose replies.
 * @throws {ServiceError} `signed_in_as`, `forbidden`.
 */
function assertChanges(actor: Actor, owner: Owner): void {
  assertUsesSavedReplies(actor);
  if (owner.shared) {
    assertPermission(getGlobalPermissions(actor), 'staff:manage');
  }
}

/**
 * Whose replies the actor asks for: their own, or the shared ones.
 *
 * @param actor - The acting user.
 * @param shared - Whether it's about the shared replies.
 * @returns The owner.
 */
function ownerOf(actor: Actor, shared: boolean): Owner {
  return shared ? { shared: true } : { shared: false, userId: actor.id };
}

/**
 * The rows of an owner's replies.
 *
 * @param owner - Whose replies.
 * @returns The condition.
 */
function ownedBy(owner: Owner) {
  return owner.shared ? isNull(savedReply.ownerUserId) : eq(savedReply.ownerUserId, owner.userId);
}

/**
 * Validates what was filled in for a reply. Its mentions become plain text
 * (an "@" and the name), since a saved reply names nobody: after cleaning,
 * so a hidden character that cleaning removes can't hide a marker.
 *
 * @param input - The form's fields.
 * @returns The cleaned values.
 * @throws {ZodError} When a field isn't valid.
 */
function parseInput(input: SavedReplyInput): SavedReplyInput {
  return {
    title: savedReplyTitleSchema.parse(input.title),
    body: savedReplyBodySchema.parse(mentionsAsText(cleanMultilineText(input.body))),
  };
}

/**
 * Lets one change to an owner's replies run at a time, so two adds can't
 * both pass the limit on how many there may be.
 *
 * @param tx - The change's transaction.
 * @param owner - Whose replies.
 */
async function lockOwner(tx: DatabaseTransaction, owner: Owner): Promise<void> {
  const key = `saved-replies:${owner.shared ? 'shared' : owner.userId}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
}

/**
 * Lists the saved replies a staff member may put into a request's reply or
 * note, with their placeholders filled in for it: `{{requester}}` with the
 * name of whoever raised it (for a request raised for someone, that person),
 * `{{me}}` with the actor's own name and `{{number}}` with its number. A
 * placeholder whose value isn't known (the account of whoever raised it is
 * gone) stays as written.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:manage` in the request's company.
 * @param input - The request.
 * @param input.request - Its number or ID.
 * @returns Their own replies and the shared ones, each by title.
 * @throws {ServiceError} `not_found` for a request they can't read, `signed_in_as`, `forbidden`.
 */
export async function listSavedRepliesFor(
  ctx: ServiceContext,
  actor: Actor,
  input: { request: string },
): Promise<SavedReplyChoices> {
  assertUsesSavedReplies(actor);
  const access = await getRequestAccess(ctx.db, actor, input.request);
  if (!mayUseSavedReplies(access.permissions)) {
    throw forbiddenError();
  }
  const [rows, requester, prefix] = await Promise.all([
    ctx.db
      .select({
        id: savedReply.id,
        title: savedReply.title,
        body: savedReply.body,
        ownerUserId: savedReply.ownerUserId,
      })
      .from(savedReply)
      .where(sql`${savedReply.ownerUserId} is null or ${savedReply.ownerUserId} = ${actor.id}`)
      .orderBy(textOrder(savedReply.title), asc(savedReply.id)),
    access.request.createdBy === null
      ? []
      : ctx.db.select({ name: user.name }).from(user).where(eq(user.id, access.request.createdBy)),
    getRequestPrefix(ctx.db),
  ]);
  const values = {
    requester: requester[0]?.name,
    me: actor.name,
    number: formatRequestNumber(prefix, access.request.number),
  };
  const choices: SavedReplyChoices = { own: [], shared: [] };
  for (const row of rows) {
    const text = fillPlaceholders(row.body, values);
    const choice = { id: row.id, title: row.title, text, excerpt: savedReplyExcerpt(row.body) };
    (row.ownerUserId === null ? choices.shared : choices.own).push(choice);
  }
  return choices;
}

/**
 * Lists one owner's replies, a page at a time, for the table that manages them.
 *
 * @param ctx - Service context.
 * @param owner - Whose replies.
 * @param table - The table they're shown in.
 * @param options - The table's state (sort, page, size); missing parts take the table's defaults.
 * @returns One page of replies.
 */
async function listOwned(
  ctx: ServiceContext,
  owner: Owner,
  table: TableDefinition<SavedReplySort>,
  options: Partial<TableState<SavedReplySort>>,
): Promise<Paged<SavedReplyView>> {
  const state = resolveTableState(table, options);
  const by = state.sort === 'added' ? savedReply.createdAt : textOrder(savedReply.title);
  return paginate(
    state,
    () => ctx.db.$count(savedReply, ownedBy(owner)),
    (limit, offset) =>
      ctx.db
        .select({
          id: savedReply.id,
          title: savedReply.title,
          body: savedReply.body,
          addedAt: savedReply.createdAt,
        })
        .from(savedReply)
        .where(ownedBy(owner))
        .orderBy(...orderTerms(state.dir, by, savedReply.id))
        .limit(limit)
        .offset(offset),
  );
}

/**
 * Lists the actor's own saved replies, a page at a time, for their account's
 * Preferences tab.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:manage` as staff.
 * @param options - The table's state (sort, page, size); missing parts take the table's defaults.
 * @returns One page of their replies.
 * @throws {ServiceError} `signed_in_as`, `forbidden`.
 */
export async function listOwnSavedReplies(
  ctx: ServiceContext,
  actor: Actor,
  options: Partial<TableState<SavedReplySort>> = {},
): Promise<Paged<SavedReplyView>> {
  assertUsesSavedReplies(actor);
  return listOwned(ctx, ownerOf(actor, false), OWN_SAVED_REPLIES_TABLE, options);
}

/**
 * Lists the shared replies, a page at a time, for the Requests tab of Settings.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage` and `requests:manage`.
 * @param options - The table's state (sort, page, size); missing parts take the table's defaults.
 * @returns One page of shared replies.
 * @throws {ServiceError} `signed_in_as`, `forbidden`.
 */
export async function listSharedSavedReplies(
  ctx: ServiceContext,
  actor: Actor,
  options: Partial<TableState<SavedReplySort>> = {},
): Promise<Paged<SavedReplyView>> {
  assertChanges(actor, { shared: true });
  return listOwned(ctx, { shared: true }, SHARED_REPLIES_TABLE, options);
}

/**
 * Adds a saved reply: one of the actor's own, or, for a staff Admin, a
 * shared one, which is audited.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:manage` as staff, and `staff:manage` for a
 *   shared reply.
 * @param input - Its title and text, and whether it's shared.
 * @returns The new reply's ID.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `rate_limited`, `invalid` when there are
 *   as many as there may be (`errors.savedReplies.tooManyOwn`, `tooManyShared`).
 * @throws {ZodError} When a field isn't valid.
 */
export async function addSavedReply(
  ctx: ServiceContext,
  actor: Actor,
  input: SavedReplyInput & { shared?: boolean },
): Promise<{ id: string }> {
  const owner = ownerOf(actor, input.shared === true);
  assertChanges(actor, owner);
  const values = parseInput(input);
  await assertRateLimit(
    ctx,
    `saved-reply-change:user:${actor.id}`,
    RATE_LIMITS.savedReplyChangesPerUser,
  );
  return ctx.db.transaction(async (tx) => {
    await lockOwner(tx, owner);
    const max = owner.shared ? MAX_SHARED_SAVED_REPLIES : MAX_OWN_SAVED_REPLIES;
    if ((await tx.$count(savedReply, ownedBy(owner))) >= max) {
      const key = owner.shared
        ? 'errors.savedReplies.tooManyShared'
        : 'errors.savedReplies.tooManyOwn';
      throw new ServiceError('invalid', key, { max });
    }
    const { id } = firstRow(
      await tx
        .insert(savedReply)
        .values({ ...values, ownerUserId: owner.shared ? null : owner.userId })
        .returning({ id: savedReply.id }),
      'the new saved reply',
    );
    if (owner.shared) {
      await recordEvent(
        ctx,
        { action: 'saved_reply_added', actorUserId: actor.id, details: { title: values.title } },
        tx,
      );
    }
    return { id };
  });
}

/**
 * Finds a reply of an owner, locked for the change. A reply of anyone else,
 * or one that's gone, is not found, so nobody learns another's replies exist.
 *
 * @param tx - The change's transaction.
 * @param owner - Whose replies.
 * @param id - The reply's ID, as the form sent it.
 * @returns The reply as it is now.
 * @throws {ServiceError} `not_found`.
 */
async function findOwned(tx: DatabaseTransaction, owner: Owner, id: string) {
  const [found] = await tx
    .select({ id: savedReply.id, title: savedReply.title, body: savedReply.body })
    .from(savedReply)
    .where(and(eq(savedReply.id, parseId(id)), ownedBy(owner)))
    .for('update');
  if (!found) {
    throw notFoundError();
  }
  return found;
}

/**
 * Changes a saved reply's title and text.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:manage` as staff, and `staff:manage` for a
 *   shared reply.
 * @param input - The reply, whether it's a shared one, and its new title and text.
 * @param input.reply - The reply's ID.
 * @param input.shared - Whether it's a shared one.
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `rate_limited`, `not_found` when it isn't
 *   one of the owner's.
 * @throws {ZodError} When a field isn't valid.
 */
export async function updateSavedReply(
  ctx: ServiceContext,
  actor: Actor,
  input: SavedReplyInput & { reply: string; shared?: boolean },
): Promise<{ changed: boolean }> {
  const owner = ownerOf(actor, input.shared === true);
  assertChanges(actor, owner);
  const values = parseInput(input);
  await assertRateLimit(
    ctx,
    `saved-reply-change:user:${actor.id}`,
    RATE_LIMITS.savedReplyChangesPerUser,
  );
  return ctx.db.transaction(async (tx) => {
    const found = await findOwned(tx, owner, input.reply);
    if (found.title === values.title && found.body === values.body) {
      return { changed: false };
    }
    await tx
      .update(savedReply)
      .set({ ...values, updatedAt: sql`now()` })
      .where(eq(savedReply.id, found.id));
    if (owner.shared) {
      await recordEvent(
        ctx,
        {
          action: 'saved_reply_changed',
          actorUserId: actor.id,
          details: { from: found.title, to: values.title },
        },
        tx,
      );
    }
    return { changed: true };
  });
}

/**
 * Removes a saved reply for good: nothing else points at it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:manage` as staff, and `staff:manage` for a
 *   shared reply.
 * @param input - The reply, and whether it's a shared one.
 * @param input.reply - The reply's ID.
 * @param input.shared - Whether it's a shared one.
 * @returns Its title, for the confirmation.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `rate_limited`, `not_found` when it isn't
 *   one of the owner's.
 */
export async function removeSavedReply(
  ctx: ServiceContext,
  actor: Actor,
  input: { reply: string; shared?: boolean },
): Promise<{ title: string }> {
  const owner = ownerOf(actor, input.shared === true);
  assertChanges(actor, owner);
  await assertRateLimit(
    ctx,
    `saved-reply-change:user:${actor.id}`,
    RATE_LIMITS.savedReplyChangesPerUser,
  );
  return ctx.db.transaction(async (tx) => {
    const found = await findOwned(tx, owner, input.reply);
    await tx.delete(savedReply).where(eq(savedReply.id, found.id));
    if (owner.shared) {
      await recordEvent(
        ctx,
        { action: 'saved_reply_removed', actorUserId: actor.id, details: { title: found.title } },
        tx,
      );
    }
    return { title: found.title };
  });
}
