/**
 * @file Tags: the labels the staff put on requests to sort and find them by
 * (decision 0073), which staff Admins add, edit, archive and restore in
 * Settings. Only the staff see tags. A tag has a key that never changes,
 * which the list's filter and webhooks hold, and is archived, never deleted.
 */
import { asc, eq, inArray, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { requestTag, tag } from '@/db/schema';
import { type TagTone, tagKeyFromName } from '@/lib/requests';
import { tagNameSchema, tagSchema, tagToneSchema } from '@/lib/validation';

import {
  assertNotSignedInAs,
  assertPermission,
  getGlobalPermissions,
  getStaffPermissionsInCompanies,
} from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { isUniqueViolation, notFoundError, ServiceError } from '../errors';

/** A tag as the staff's pages show it. */
export interface TagView {
  /** What the list's filter and webhooks hold. */
  key: string;
  /** Its name. */
  name: string;
  /** The tone it's shown in. */
  tone: TagTone;
  /** Whether it's archived: no longer put on requests. */
  archived: boolean;
}

/** What the staff fill in for a tag. */
interface TagInput {
  /** Its name. */
  name: string;
  /** Its tone (`TAG_TONES`). */
  tone: string;
}

/**
 * Lists every tag, archived ones too, for the staff: sorted by name, with
 * the archived ones last. The settings list them all, and a request names
 * every tag it has, archived or not.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:view-internal`.
 * @returns The tags.
 * @throws {ServiceError} `forbidden` for readers who don't see tags (companies).
 */
export async function listTags(ctx: ServiceContext, actor: Actor): Promise<TagView[]> {
  assertPermission(getStaffPermissionsInCompanies(actor), 'requests:view-internal');
  const rows = await ctx.db
    .select({ key: tag.key, name: tag.name, tone: tag.tone, archivedAt: tag.archivedAt })
    .from(tag)
    .orderBy(sql`${tag.archivedAt} is not null`, sql`lower(${tag.name})`, asc(tag.id));
  return rows.map(({ archivedAt, ...found }) => ({ ...found, archived: archivedAt !== null }));
}

/**
 * The tags on a request, sorted by name, archived ones too: a request keeps
 * a tag that's archived. Only for the staff: the caller checks that the
 * reader has `requests:view-internal`.
 *
 * @param db - The database.
 * @param requestId - The request.
 * @returns Its tags.
 */
export async function tagsOnRequest(
  db: DatabaseOrTransaction,
  requestId: string,
): Promise<TagView[]> {
  const rows = await db
    .select({ key: tag.key, name: tag.name, tone: tag.tone, archivedAt: tag.archivedAt })
    .from(requestTag)
    .innerJoin(tag, eq(tag.id, requestTag.tagId))
    .where(eq(requestTag.requestId, requestId))
    .orderBy(sql`lower(${tag.name})`, asc(tag.id));
  return rows.map(({ archivedAt, ...found }) => ({ ...found, archived: archivedAt !== null }));
}

/** A tag as a list of requests and the board show it on a request. */
export type TagLabel = Pick<TagView, 'key' | 'name' | 'tone'>;

/**
 * The tags on a page of requests, in one query: each request's sorted by
 * name, archived ones too, like {@link tagsOnRequest}. Only for the staff:
 * the caller checks that the reader has `requests:view-internal`.
 *
 * @param db - The database.
 * @param requestIds - The requests.
 * @returns Each request's tags; requests without any are left out.
 */
export async function tagsOnRequests(
  db: DatabaseOrTransaction,
  requestIds: readonly string[],
): Promise<Map<string, TagLabel[]>> {
  const tagged = new Map<string, TagLabel[]>();
  if (requestIds.length === 0) {
    return tagged;
  }
  const rows = await db
    .select({ requestId: requestTag.requestId, key: tag.key, name: tag.name, tone: tag.tone })
    .from(requestTag)
    .innerJoin(tag, eq(tag.id, requestTag.tagId))
    .where(inArray(requestTag.requestId, [...requestIds]))
    .orderBy(sql`lower(${tag.name})`, asc(tag.id));
  rows.forEach(({ requestId, ...label }) => {
    const labels = tagged.get(requestId) ?? [];
    labels.push(label);
    tagged.set(requestId, labels);
  });
  return tagged;
}

/**
 * Checks that the actor may manage tags: a staff Admin, not signed in as
 * someone else. Managing tags is staff settings, like request types.
 *
 * @param actor - The acting user.
 * @throws {ServiceError} `signed_in_as`, or `forbidden` without `staff:manage`.
 */
function assertManagesTags(actor: Actor): void {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
}

/**
 * Validates what the staff filled in for a tag.
 *
 * @param input - The form's fields.
 * @returns The cleaned values.
 * @throws {ZodError} When a field isn't valid.
 */
function parseTagInput(input: TagInput): { name: string; tone: TagTone } {
  return { name: tagNameSchema.parse(input.name), tone: tagToneSchema.parse(input.tone) };
}

/**
 * Locks every tag, so changes to tags take turns. There are only ever a few
 * dozen tags.
 *
 * @param tx - The change's transaction.
 * @returns Every tag, as it is now.
 */
async function lockTags(tx: DatabaseTransaction) {
  return tx
    .select({
      id: tag.id,
      key: tag.key,
      name: tag.name,
      tone: tag.tone,
      archivedAt: tag.archivedAt,
    })
    .from(tag)
    .orderBy(asc(tag.id))
    .for('update');
}

/**
 * Finds a tag among the locked ones.
 *
 * @param tags - The locked tags.
 * @param key - The tag's key, as the form sent it.
 * @returns The tag.
 * @throws {ServiceError} `not_found` when there's no such tag.
 */
function findTag<T extends { key: string }>(tags: readonly T[], key: string): T {
  const parsed = tagSchema.safeParse(key);
  const found = parsed.success ? tags.find((each) => each.key === parsed.data) : undefined;
  if (!found) {
    throw notFoundError();
  }
  return found;
}

/**
 * Runs a change that stores a tag's name, telling a name another tag has
 * already (in any capitals) apart from other failures. The unique index on
 * the name decides it, so two staff Admins choosing one name at once can't
 * both get it; any other unique violation is a fault and is thrown as it is.
 *
 * @param change - The change, a whole transaction.
 * @returns What the change returns.
 * @throws {ServiceError} `invalid` when the name is taken (`errors.tags.nameTaken`).
 */
async function refusingTakenName<T>(change: () => Promise<T>): Promise<T> {
  try {
    return await change();
  } catch (error) {
    if (isUniqueViolation(error, 'tag_name_idx')) {
      throw new ServiceError('invalid', 'errors.tags.nameTaken');
    }
    throw error;
  }
}

/**
 * Adds a tag. Its key comes from its name (`tagKeyFromName`), unlike any key
 * a tag has ever had. Adds take turns through a transaction-scoped advisory
 * lock: before the first tag there are no rows to lock, and two names with
 * one key ("Billing" and "billing!") would otherwise both pick it at once.
 * Each statement reads what was committed before it, so the key is chosen
 * once the previous add has committed.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The tag's name and tone.
 * @returns The new tag's key.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `invalid` when another tag has the name
 *   (`errors.tags.nameTaken`).
 * @throws {ZodError} When a field isn't valid.
 */
export async function addTag(
  ctx: ServiceContext,
  actor: Actor,
  input: TagInput,
): Promise<{ key: string }> {
  assertManagesTags(actor);
  const values = parseTagInput(input);
  return refusingTakenName(() =>
    ctx.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('tag-add', 0))`);
      const keys = new Set((await lockTags(tx)).map(({ key }) => key));
      const key = tagKeyFromName(values.name, (candidate) => keys.has(candidate));
      await tx.insert(tag).values({ ...values, key });
      await recordEvent(
        ctx,
        { action: 'tag_added', actorUserId: actor.id, details: { tag: key, ...values } },
        tx,
      );
      return { key };
    }),
  );
}

/**
 * Changes a tag's name and tone. Its key stays, so the requests that have
 * it, their history, links to a filtered list and webhooks keep it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The tag's key, and its new name and tone.
 * @param input.tag - The tag's key.
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` when there's no such tag,
 *   `invalid` when another tag has the name (`errors.tags.nameTaken`).
 * @throws {ZodError} When a field isn't valid.
 */
export async function updateTag(
  ctx: ServiceContext,
  actor: Actor,
  input: TagInput & { tag: string },
): Promise<{ changed: boolean }> {
  assertManagesTags(actor);
  const to = parseTagInput(input);
  return refusingTakenName(() =>
    ctx.db.transaction(async (tx) => {
      const found = findTag(await lockTags(tx), input.tag);
      const from = { name: found.name, tone: found.tone };
      if (from.name === to.name && from.tone === to.tone) {
        return { changed: false };
      }
      await tx
        .update(tag)
        .set({ ...to, updatedAt: sql`now()` })
        .where(eq(tag.id, found.id));
      await recordEvent(
        ctx,
        { action: 'tag_changed', actorUserId: actor.id, details: { tag: found.key, from, to } },
        tx,
      );
      return { changed: true };
    }),
  );
}

/**
 * Archives or restores a tag: archived, it's no longer put on requests, and
 * the requests that have it keep it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param key - The tag's key.
 * @param archived - Whether it's to be archived (or restored).
 * @returns Whether it changed (it may have been so already), and the tag's name, for the
 *   confirmation.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` when there's no such tag.
 */
async function setArchived(
  ctx: ServiceContext,
  actor: Actor,
  key: string,
  archived: boolean,
): Promise<{ changed: boolean; name: string }> {
  assertManagesTags(actor);
  return ctx.db.transaction(async (tx) => {
    const found = findTag(await lockTags(tx), key);
    if ((found.archivedAt !== null) === archived) {
      return { changed: false, name: found.name };
    }
    await tx
      .update(tag)
      .set({ archivedAt: archived ? sql`now()` : null, updatedAt: sql`now()` })
      .where(eq(tag.id, found.id));
    await recordEvent(
      ctx,
      {
        action: archived ? 'tag_archived' : 'tag_restored',
        actorUserId: actor.id,
        details: { tag: found.key, name: found.name },
      },
      tx,
    );
    return { changed: true, name: found.name };
  });
}

/**
 * Archives a tag: it's no longer put on requests. The requests that have it
 * keep it, and their history still names it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The tag's key.
 * @param input.tag - The tag's key.
 * @returns Whether it changed (it may have been archived already), and the tag's name.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` when there's no such tag.
 */
export async function archiveTag(
  ctx: ServiceContext,
  actor: Actor,
  input: { tag: string },
): Promise<{ changed: boolean; name: string }> {
  return setArchived(ctx, actor, input.tag, true);
}

/**
 * Restores an archived tag, so it can be put on requests again.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The tag's key.
 * @param input.tag - The tag's key.
 * @returns Whether it changed (it may not have been archived), and the tag's name.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` when there's no such tag.
 */
export async function restoreTag(
  ctx: ServiceContext,
  actor: Actor,
  input: { tag: string },
): Promise<{ changed: boolean; name: string }> {
  return setArchived(ctx, actor, input.tag, false);
}
