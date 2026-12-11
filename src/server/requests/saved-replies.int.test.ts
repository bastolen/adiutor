/**
 * @file Integration tests for saved replies (decision 0074): a staff
 * member's own replies stay theirs alone, shared ones are kept by the staff
 * Admins with an audit event, the limits, and the placeholders filled in for
 * a request. Which roles may do what is in the authorization matrix.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { savedReply } from '@/db/schema';
import { markdownLiteral, MAX_OWN_SAVED_REPLIES } from '@/lib/requests';

import {
  auditEvents,
  createCompany,
  memberActor,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import {
  addSavedReply,
  listOwnSavedReplies,
  listSavedRepliesFor,
  listSharedSavedReplies,
  removeSavedReply,
  updateSavedReply,
} from './saved-replies';
import { ctx, db, storeRequest } from './test-helpers';

/**
 * The actor as a staff member signed in as them.
 *
 * @param target - Who they're signed in as.
 * @param staff - The staff member.
 * @returns The actor.
 */
function signedInAs(target: Actor, staff: Actor): Actor {
  return {
    ...target,
    signedInAs: {
      staffId: staff.id,
      staffName: staff.name,
      endsAt: new Date(Date.now() + 60_000),
      returnTo: '/dashboard',
      staffPermissions: ['users:view', 'users:manage', 'audit:view'],
    },
  };
}

/**
 * The audit events about saved replies, oldest first.
 *
 * @returns Each event's action and details.
 */
async function savedReplyEvents() {
  const events = await auditEvents(db, { fields: ['action', 'details'] });
  return events.filter(({ action }) => action.startsWith('saved_reply_'));
}

describe('a staff member’s own replies', () => {
  it('are listed for them, by title, and for nobody else', async () => {
    const ann = await staffActor(db, 'support');
    const admin = await staffActor(db, 'platform_admin');
    await addSavedReply(ctx, ann, { title: 'Thanks', body: 'Thanks for the report.' });
    await addSavedReply(ctx, ann, { title: 'about', body: 'About it.' });

    const page = await listOwnSavedReplies(ctx, ann);
    expect(page.items.map(({ title }) => title)).toEqual(['about', 'Thanks']);
    expect((await listOwnSavedReplies(ctx, admin)).items).toEqual([]);
  });

  it('can’t be changed or removed by anyone else, staff Admins included', async () => {
    const ann = await staffActor(db, 'support');
    const admin = await staffActor(db, 'platform_admin');
    const { id } = await addSavedReply(ctx, ann, { title: 'Mine', body: 'Text' });

    const attempts = [false, true].flatMap((shared) => [
      updateSavedReply(ctx, admin, { reply: id, shared, title: 'Taken', body: 'Taken' }),
      removeSavedReply(ctx, admin, { reply: id, shared }),
    ]);

    const outcomes = await Promise.allSettled(attempts);
    expect(outcomes).toEqual(
      attempts.map(() =>
        expect.objectContaining({
          status: 'rejected',
          reason: expect.objectContaining({ code: 'not_found' }),
        }),
      ),
    );
    const [row] = await db.select().from(savedReply).where(eq(savedReply.id, id));
    expect(row).toMatchObject({ title: 'Mine', body: 'Text' });
  });

  it('are changed and removed by their owner, without an audit event', async () => {
    const ann = await staffActor(db, 'manager');
    const { id } = await addSavedReply(ctx, ann, { title: 'Draft', body: 'One' });

    expect(await updateSavedReply(ctx, ann, { reply: id, title: 'Draft', body: 'One' })).toEqual({
      changed: false,
    });
    expect(await updateSavedReply(ctx, ann, { reply: id, title: 'Final', body: 'Two' })).toEqual({
      changed: true,
    });
    expect(await removeSavedReply(ctx, ann, { reply: id })).toEqual({ title: 'Final' });
    expect(await db.select().from(savedReply).where(eq(savedReply.id, id))).toEqual([]);
    expect(
      (await auditEvents(db, { fields: ['action', 'actorUserId'] })).filter(
        ({ actorUserId, action }) => actorUserId === ann.id && action.startsWith('saved_reply_'),
      ),
    ).toEqual([]);
  });

  it('keep no mention, only the name as text', async () => {
    const ann = await staffActor(db, 'support');
    const key = 'Sam0000000000000000000';
    const { id } = await addSavedReply(ctx, ann, {
      title: 'Ask Sam',
      body: `Ask [@Sam \\[ops\\]](mention:${key}) about it.`,
    });

    const [row] = await db.select().from(savedReply).where(eq(savedReply.id, id));
    expect(row?.body).toBe(String.raw`Ask @Sam \[ops\] about it.`);
  });

  it('keep no mention hidden by an invisible character or inside another one', async () => {
    const ann = await staffActor(db, 'support');
    const key = 'Sam0000000000000000000';
    const { id } = await addSavedReply(ctx, ann, {
      title: 'Hidden Sam',
      body: `Ask [@Sam](mention:\u200b${key}) and [@[@Sam](mention:${key})](mention:${key}).`,
    });

    const [row] = await db.select().from(savedReply).where(eq(savedReply.id, id));
    expect(row?.body).not.toContain('](mention:');
  });

  it('are refused while signed in as someone, even for reading', async () => {
    const ann = await staffActor(db, 'support');
    const admin = await staffActor(db, 'platform_admin');
    await addSavedReply(ctx, ann, { title: 'Mine', body: 'Text' });
    const asAnn = signedInAs(ann, admin);

    await expect(listOwnSavedReplies(ctx, asAnn)).rejects.toMatchObject({ code: 'signed_in_as' });
    await expect(
      addSavedReply(ctx, asAnn, { title: 'Theirs', body: 'Text' }),
    ).rejects.toMatchObject({ code: 'signed_in_as' });
  });

  it('stop at the most one may keep', async () => {
    const ann = await staffActor(db, 'support');
    await db.insert(savedReply).values(
      Array.from({ length: MAX_OWN_SAVED_REPLIES }, (_, index) => ({
        ownerUserId: ann.id,
        title: `Reply ${index}`,
        body: 'Text',
      })),
    );

    await expect(addSavedReply(ctx, ann, { title: 'One more', body: 'Text' })).rejects.toEqual(
      new ServiceError('invalid', 'errors.savedReplies.tooManyOwn', {
        max: MAX_OWN_SAVED_REPLIES,
      }),
    );
  });

  it('refuse a title or a text that isn’t valid', async () => {
    const ann = await staffActor(db, 'support');

    await expect(addSavedReply(ctx, ann, { title: ' ', body: 'Text' })).rejects.toBeInstanceOf(
      ZodError,
    );
    await expect(addSavedReply(ctx, ann, { title: 'Empty', body: '\n' })).rejects.toBeInstanceOf(
      ZodError,
    );
  });
});

describe('the shared replies', () => {
  it('are kept by staff Admins, each change audited with the title only', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const { id } = await addSavedReply(ctx, admin, {
      shared: true,
      title: 'Welcome',
      body: 'Hello {{requester}}',
    });
    await updateSavedReply(ctx, admin, {
      reply: id,
      shared: true,
      title: 'Welcome back',
      body: 'Hi',
    });
    await removeSavedReply(ctx, admin, { reply: id, shared: true });

    expect((await savedReplyEvents()).slice(-3)).toEqual([
      { action: 'saved_reply_added', details: { title: 'Welcome' } },
      { action: 'saved_reply_changed', details: { from: 'Welcome', to: 'Welcome back' } },
      { action: 'saved_reply_removed', details: { title: 'Welcome back' } },
    ]);
  });

  it('are listed in their table for staff Admins, and refused to the rest of the staff', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const support = await staffActor(db, 'support');
    const { id } = await addSavedReply(ctx, admin, { shared: true, title: 'Listed', body: 'Hi' });

    expect((await listSharedSavedReplies(ctx, admin, { size: 100 })).items).toContainEqual(
      expect.objectContaining({ id, title: 'Listed' }),
    );
    await expect(listSharedSavedReplies(ctx, support)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(
      addSavedReply(ctx, support, { shared: true, title: 'Mine', body: 'Hi' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('the replies offered for a request', () => {
  it('fill in who raised it, whoever puts it in and its number', async () => {
    const { id: company } = await createCompany(db);
    const pat = await memberActor(db, company, 'client');
    const admin = await staffActor(db, 'platform_admin');
    const ann = await staffActor(db, 'support');
    const raised = await storeRequest(company, { createdBy: pat.id });
    const { id: shared } = await addSavedReply(ctx, admin, {
      shared: true,
      title: 'zz Shared greeting',
      body: 'Hi {{requester}}, about {{number}}. {{me}} {{other}}',
    });
    const { id: own } = await addSavedReply(ctx, ann, { title: 'Own', body: 'Mine, {{me}}' });

    const choices = await listSavedRepliesFor(ctx, ann, { request: String(raised.number) });

    expect(choices.own).toEqual([
      {
        id: own,
        title: 'Own',
        text: `Mine, ${markdownLiteral(ann.name)}`,
        excerpt: 'Mine, {{me}}',
      },
    ]);
    expect(choices.shared).toContainEqual({
      id: shared,
      title: 'zz Shared greeting',
      text: `Hi ${markdownLiteral(pat.name)}, about ${markdownLiteral(`AD-${raised.number}`)}. ${markdownLiteral(ann.name)} {{other}}`,
      excerpt: 'Hi {{requester}}, about {{number}}. {{me}} {{other}}',
    });
  });

  it('leave who raised it as written once their account is gone, and work on internal requests', async () => {
    const ann = await staffActor(db, 'support');
    const raised = await storeRequest(null, { createdBy: null });
    await addSavedReply(ctx, ann, { title: 'Ask', body: 'Hi {{requester}}' });

    const choices = await listSavedRepliesFor(ctx, ann, { request: raised.id });
    expect(choices.own).toContainEqual(expect.objectContaining({ text: 'Hi {{requester}}' }));
  });

  it('are refused to those who don’t work on requests, and to a request they can’t read', async () => {
    const { id: company } = await createCompany(db);
    const raised = await storeRequest(company);
    const finance = await staffActor(db, 'finance');
    const admin = await memberActor(db, company, 'admin');

    await expect(listSavedRepliesFor(ctx, finance, { request: raised.id })).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(listSavedRepliesFor(ctx, admin, { request: raised.id })).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(
      listSavedRepliesFor(ctx, await staffActor(db, 'support'), { request: '999999' }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});
