/**
 * @file Putting tags on a request and taking them off (decision 0073): the
 * staff who work on requests do it, and only the staff see it. Every tag
 * added or removed is an entry in the request's history, which only the
 * staff read; it emails nobody and doesn't move the request's last
 * activity, like a change of priority. The webhooks that chose tags hear of
 * it (decision 0046).
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import { requestEntry, requestTag, tag } from '@/db/schema';
import { MAX_TAGS_PER_REQUEST } from '@/lib/input-rules';
import type { TagChange } from '@/lib/requests';
import { tagSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { signedInAsWork } from '../signed-in-as';
import { assertChangeLimit, CHANGE_MOMENT, changeRequest, requestToChange } from './change';
import { tellWebhooks } from './tell-webhooks';

/**
 * The most tags one change can add, and the most it can remove: more than a
 * form ever sends, so only a crafted one reaches it.
 */
const MAX_TAG_CHANGES = 50;

/** The tags a change adds or removes: their keys, at most {@link MAX_TAG_CHANGES}. */
const tagKeysSchema = z.array(tagSchema).max(MAX_TAG_CHANGES);

/**
 * Puts tags on a request and takes others off. Each tag is a change of its
 * own, made while the request is locked: a tag already on it isn't added
 * again, one already off it isn't removed again, and what a colleague did
 * meanwhile about any other tag stays. So only the difference is saved, and
 * two people who both add the same tag both get what they asked for. A tag
 * in both lists is added.
 *
 * A tag to add must exist and not be archived (`errors.tags.unavailable`);
 * a request that has an archived tag keeps it, and it can be taken off. The
 * tags are locked (`FOR SHARE`), so archiving one takes turns with putting it
 * on a request. A request holds at most `MAX_TAGS_PER_REQUEST` tags
 * (`errors.tags.tooMany`).
 *
 * Every tag added or removed gets an entry in the history (`tags`), which
 * only the staff see; the request's last activity stays, since the company
 * doesn't see tags. Each entry is news for the webhooks that chose tags
 * (`tellWebhooks`).
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:manage` in the request's company.
 * @param input - Form input.
 * @param input.request - The request's number or ID.
 * @param input.add - The keys of the tags to put on it.
 * @param input.remove - The keys of the tags to take off it.
 * @returns How many tags were added and removed.
 * @throws {ServiceError} `signed_in_as` when the sign-in as the actor ended meanwhile,
 *   `not_found` when the actor may not see the request, `forbidden` without `requests:manage`,
 *   `invalid` when the company is deactivated, a tag to add doesn't exist or is archived
 *   (`errors.tags.unavailable`) or the request would hold too many (`errors.tags.tooMany`),
 *   `rate_limited` when the actor has changed requests too often
 *   (`RATE_LIMITS.requestChangesPerUser`).
 * @throws {ZodError} When a list holds something that isn't a tag's key, or too many.
 */
export default async function changeRequestTags(
  ctx: ServiceContext,
  actor: Actor,
  input: { request: string; add: readonly string[]; remove: readonly string[] },
): Promise<{ added: number; removed: number }> {
  const access = await requestToChange(ctx, actor, input.request, 'requests:manage');
  const add = [...new Set(tagKeysSchema.parse(input.add))];
  const remove = [...new Set(tagKeysSchema.parse(input.remove))].filter(
    (key) => !add.includes(key),
  );
  await assertChangeLimit(ctx, actor);

  return changeRequest(ctx, actor, access, 'requests:manage', async (tx, locked) => {
    const named = [...add, ...remove];
    const tags =
      named.length === 0
        ? []
        : await tx
            .select({ id: tag.id, key: tag.key, archivedAt: tag.archivedAt })
            .from(tag)
            .where(inArray(tag.key, named))
            // In ID order, like `lockTags` in `tags.ts`, so this and a change to tags take turns
            // instead of deadlocking.
            .orderBy(asc(tag.id))
            .for('share');
    const byKey = new Map(tags.map((found) => [found.key, found]));
    const toAdd = add.map((key) => byKey.get(key));
    if (!toAdd.every((found) => found !== undefined && found.archivedAt === null)) {
      throw new ServiceError('invalid', 'errors.tags.unavailable');
    }
    const onIt = new Set(
      (
        await tx
          .select({ tagId: requestTag.tagId })
          .from(requestTag)
          .where(eq(requestTag.requestId, locked.id))
      ).map(({ tagId }) => tagId),
    );
    const adding = toAdd.flatMap((found) => (found && !onIt.has(found.id) ? [found.id] : []));
    // A key no tag has is on no request: there's nothing to take off.
    const removing = remove.flatMap((key) => {
      const found = byKey.get(key);
      return found && onIt.has(found.id) ? [found.id] : [];
    });
    if (adding.length === 0 && removing.length === 0) {
      return { added: 0, removed: 0 };
    }
    if (onIt.size + adding.length - removing.length > MAX_TAGS_PER_REQUEST) {
      throw new ServiceError('invalid', 'errors.tags.tooMany', { maximum: MAX_TAGS_PER_REQUEST });
    }
    if (adding.length > 0) {
      await tx.insert(requestTag).values(
        adding.map((tagId) => ({
          requestId: locked.id,
          tagId,
          addedAt: CHANGE_MOMENT,
        })),
      );
    }
    if (removing.length > 0) {
      await tx
        .delete(requestTag)
        .where(and(eq(requestTag.requestId, locked.id), inArray(requestTag.tagId, removing)));
    }
    /**
     * The history entry of one tag added or removed.
     *
     * @param tagId - The tag.
     * @param change - Whether it was added or removed.
     * @returns The entry's values.
     */
    const entry = (tagId: string, change: TagChange) => ({
      requestId: locked.id,
      kind: 'tags' as const,
      authorId: actor.id,
      authorSide: 'staff' as const,
      ...signedInAsWork(actor),
      tagId,
      toValue: change,
      createdAt: CHANGE_MOMENT,
    });
    const entries = await tx
      .insert(requestEntry)
      .values([
        ...adding.map((tagId) => entry(tagId, 'added')),
        ...removing.map((tagId) => entry(tagId, 'removed')),
      ])
      .returning({ id: requestEntry.id });
    // Webhooks that chose tags hear of every one added or removed, whoever did it.
    await tellWebhooks(
      tx,
      { requestId: locked.id, typeKey: locked.type },
      entries.map(({ id }) => ({ event: 'tags' as const, entryId: id })),
    );
    return { added: adding.length, removed: removing.length };
  });
}
