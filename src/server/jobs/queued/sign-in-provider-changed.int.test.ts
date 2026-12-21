/**
 * @file Integration tests for the queued "signing in with a provider changed"
 * email (`sign-in-provider-changed`): it goes to the staff Admin it names,
 * naming who changed which provider and how, says that a second step ended
 * only for a provider that gave one, and is skipped for someone who is no
 * longer an active staff Admin.
 */
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { user } from '@/db/schema';

import {
  sendQueuedEmails,
  setupTestContext,
  staffActor,
} from '../../../../tests/integration/helpers';
import { queueJob, signInProviderChangedJob as kind } from '../../queue';
import signInProviderChangedJob from './sign-in-provider-changed';

const { ctx, db, sent } = setupTestContext();

describe('the sign-in-provider-changed job', () => {
  it('tells the staff Admin who turned which provider off, and that its second step ended', async () => {
    const jane = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
    const sam = await staffActor(db, 'platform_admin', 'sam@adiutor.test');
    await queueJob(db, kind, {
      recipientId: sam.id,
      byUserId: jane.id,
      provider: 'github',
      change: 'turned_off',
    });

    await sendQueuedEmails(ctx, [signInProviderChangedJob]);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('sam@adiutor.test');
    expect(sent[0]?.subject).toBe('Signing in with GitHub was turned off on Adiutor');
    expect(sent[0]?.text).toContain(`${jane.name} turned off signing in with GitHub on Adiutor.`);
    expect(sent[0]?.text).toContain('no longer counts as a second step');
    expect(sent[0]?.text).toContain('/admin/settings#sign-in-providers');
  });

  it('says nothing of a second step for Google, or a name once the account is gone', async () => {
    const jane = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
    const sam = await staffActor(db, 'platform_admin', 'sam@adiutor.test');
    await queueJob(db, kind, {
      recipientId: sam.id,
      byUserId: jane.id,
      provider: 'google',
      change: 'turned_off',
    });
    await db.execute(sql`delete from "user" where id = ${jane.id}`);

    await sendQueuedEmails(ctx, [signInProviderChangedJob]);

    expect(sent[0]?.text).toContain('Signing in with Google was turned off on Adiutor.');
    expect(sent[0]?.text).not.toContain('second step');
  });

  it('is skipped for someone who is no longer a staff Admin', async () => {
    const jane = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
    const sam = await staffActor(db, 'platform_admin', 'sam@adiutor.test');
    await queueJob(db, kind, {
      recipientId: sam.id,
      byUserId: jane.id,
      provider: 'github',
      change: 'changed',
    });
    await db.update(user).set({ platformRole: 'support' }).where(eq(user.id, sam.id));

    const runs = await sendQueuedEmails(ctx, [signInProviderChangedJob]);

    expect(sent).toEqual([]);
    expect(runs).toEqual([
      expect.objectContaining({ summary: expect.objectContaining({ skipped: 1 }) }),
    ]);
  });
});
