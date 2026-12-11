/**
 * @file Integration tests for putting tags on a request and taking them off
 * (decision 0073): only the difference is saved, each tag with a line in the
 * history, archived tags can't be added but stay, a request holds at most
 * ten, nothing moves the request's last activity, and each tag added or
 * removed is news for the webhooks that chose tags (which webhooks hear of
 * it is in `tell-webhooks.int.test.ts`). Which roles may do it is in the
 * authorization matrix.
 */
import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { company as companyTable, queuedJob, requestEntry, requestTag, tag } from '@/db/schema';
import { MAX_TAGS_PER_REQUEST } from '@/lib/input-rules';

import {
  createCompany,
  minutesAgo,
  staffActor,
  storeTag,
  storeWebhook,
} from '../../../tests/integration/helpers';
import changeRequestTags from './request-tags';
import { ctx, db, storedRequest, storeRequest } from './test-helpers';

/**
 * The keys of a request's tags, sorted.
 *
 * @param requestId - The request.
 * @returns The keys.
 */
async function tagsOf(requestId: string): Promise<string[]> {
  const rows = await db
    .select({ key: tag.key })
    .from(requestTag)
    .innerJoin(tag, eq(tag.id, requestTag.tagId))
    .where(eq(requestTag.requestId, requestId))
    .orderBy(asc(tag.key));
  return rows.map(({ key }) => key);
}

/**
 * A request's tag entries, oldest first: the tag's key, the change and the side.
 *
 * @param requestId - The request.
 * @returns Each entry.
 */
async function tagEntriesOf(requestId: string) {
  const rows = await db
    .select({ key: tag.key, change: requestEntry.toValue, side: requestEntry.authorSide })
    .from(requestEntry)
    .innerJoin(tag, eq(tag.id, requestEntry.tagId))
    .where(eq(requestEntry.requestId, requestId))
    .orderBy(asc(requestEntry.id));
  return rows.map(({ key, change, side }) => [key, change, side]);
}

describe('changeRequestTags', () => {
  it('adds and removes tags, each with a line in the history, without moving the last activity', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const at = minutesAgo(60);
    const raised = await storeRequest(company.id, { lastActivityAt: at });
    await storeTag(db, { key: 'billing', name: 'Billing' });
    await storeTag(db, { key: 'urgent', name: 'Urgent' });

    expect(
      await changeRequestTags(ctx, support, {
        request: String(raised.number),
        add: ['billing', 'urgent'],
        remove: [],
      }),
    ).toEqual({ added: 2, removed: 0 });
    expect(
      await changeRequestTags(ctx, support, { request: raised.id, add: [], remove: ['billing'] }),
    ).toEqual({ added: 0, removed: 1 });

    expect(await tagsOf(raised.id)).toEqual(['urgent']);
    expect(await tagEntriesOf(raised.id)).toEqual([
      ['billing', 'added', 'staff'],
      ['urgent', 'added', 'staff'],
      ['billing', 'removed', 'staff'],
    ]);
    expect((await storedRequest(raised.id))?.lastActivityAt).toEqual(at);
  });

  it('queues news of each tag added or removed for a webhook that chose tags', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    await storeTag(db, { key: 'billing', name: 'Billing' });
    await storeTag(db, { key: 'urgent', name: 'Urgent' });
    const webhookId = await storeWebhook(db, { name: 'Tags', events: ['tags'] });
    await db.delete(queuedJob);

    await changeRequestTags(ctx, support, {
      request: raised.id,
      add: ['urgent'],
      remove: [],
    });
    await changeRequestTags(ctx, support, {
      request: raised.id,
      add: ['billing'],
      remove: ['urgent'],
    });

    const entries = await db
      .select({ id: requestEntry.id })
      .from(requestEntry)
      .where(eq(requestEntry.requestId, raised.id))
      .orderBy(asc(requestEntry.id));
    const jobs = await db
      .select({ payload: queuedJob.payload })
      .from(queuedJob)
      .where(eq(queuedJob.kind, 'request-update'));
    expect(jobs.map(({ payload }) => payload)).toEqual(
      expect.arrayContaining(
        entries.map(({ id }) =>
          expect.objectContaining({ webhookId, event: 'tags', entryId: id, requestId: raised.id }),
        ),
      ),
    );
    expect(jobs).toHaveLength(3);
  });

  it('saves only the difference: a tag already on stays, one already off stays off', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    await storeTag(db, { key: 'billing', name: 'Billing' });
    await storeTag(db, { key: 'urgent', name: 'Urgent' });
    await changeRequestTags(ctx, support, { request: raised.id, add: ['billing'], remove: [] });

    // A colleague added Billing meanwhile; Urgent was never on it.
    expect(
      await changeRequestTags(ctx, support, {
        request: raised.id,
        add: ['billing'],
        remove: ['urgent'],
      }),
    ).toEqual({ added: 0, removed: 0 });
    // In both lists, a tag is added.
    expect(
      await changeRequestTags(ctx, support, {
        request: raised.id,
        add: ['urgent'],
        remove: ['urgent', 'no_such_tag'],
      }),
    ).toEqual({ added: 1, removed: 0 });

    expect(await tagsOf(raised.id)).toEqual(['billing', 'urgent']);
    expect(await tagEntriesOf(raised.id)).toHaveLength(2);
  });

  it('refuses to add an archived tag or one that doesn’t exist, but takes an archived one off', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    await storeTag(db, { key: 'billing', name: 'Billing' });
    await changeRequestTags(ctx, support, { request: raised.id, add: ['billing'], remove: [] });
    await db.update(tag).set({ archivedAt: new Date() }).where(eq(tag.key, 'billing'));
    await storeTag(db, { key: 'old', name: 'Old', archivedAt: new Date() });

    for (const add of [['old'], ['no_such_tag']]) {
      // eslint-disable-next-line no-await-in-loop -- one refusal after another, in order
      await expect(
        changeRequestTags(ctx, support, { request: raised.id, add, remove: [] }),
      ).rejects.toMatchObject({ code: 'invalid', key: 'errors.tags.unavailable' });
    }
    expect(await tagsOf(raised.id)).toEqual(['billing']);

    await changeRequestTags(ctx, support, { request: raised.id, add: [], remove: ['billing'] });
    expect(await tagsOf(raised.id)).toEqual([]);
  });

  it(`holds at most ${String(MAX_TAGS_PER_REQUEST)} tags`, async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    const keys = Array.from({ length: MAX_TAGS_PER_REQUEST + 1 }, (_, n) => `tag_${String(n)}`);
    await Promise.all(keys.map((key) => storeTag(db, { key, name: key })));
    await changeRequestTags(ctx, support, {
      request: raised.id,
      add: keys.slice(0, MAX_TAGS_PER_REQUEST),
      remove: [],
    });

    await expect(
      changeRequestTags(ctx, support, { request: raised.id, add: keys.slice(-1), remove: [] }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.tags.tooMany' });
    // Swapping one for another keeps it at the most.
    expect(
      await changeRequestTags(ctx, support, {
        request: raised.id,
        add: keys.slice(-1),
        remove: keys.slice(0, 1),
      }),
    ).toEqual({ added: 1, removed: 1 });
  });

  it('refuses a list with something that isn’t a tag’s key', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);

    await expect(
      changeRequestTags(ctx, support, { request: raised.id, add: ['Not a key!'], remove: [] }),
    ).rejects.toBeInstanceOf(ZodError);
  });

  it('refuses a change on a deactivated company’s request', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    await storeTag(db);
    await db
      .update(companyTable)
      .set({ deactivatedAt: new Date() })
      .where(eq(companyTable.id, company.id));

    await expect(
      changeRequestTags(ctx, support, { request: raised.id, add: ['billing'], remove: [] }),
    ).rejects.toMatchObject({ code: 'invalid' });
    expect(await tagsOf(raised.id)).toEqual([]);
  });
});
