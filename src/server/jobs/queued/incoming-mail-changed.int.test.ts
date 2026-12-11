/**
 * @file Integration tests for the queued "the mailbox for replies changed"
 * email (`incoming-mail-changed`): it goes to the staff Admin it names, naming
 * who changed it and to what (or that replies by email were turned off), and
 * is skipped for someone who is no longer an active staff Admin.
 */
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { user } from '@/db/schema';

import {
  sendQueuedEmails,
  setupTestContext,
  staffActor,
} from '../../../../tests/integration/helpers';
import { incomingMailChangedJob as kind, queueJob } from '../../queue';
import incomingMailChangedJob from './incoming-mail-changed';

const { ctx, db, sent } = setupTestContext();

describe('the incoming-mail-changed job', () => {
  it('tells the staff Admin who changed the mailbox, and to what', async () => {
    const jane = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
    const sam = await staffActor(db, 'platform_admin', 'sam@adiutor.test');
    await queueJob(db, kind, {
      recipientId: sam.id,
      byUserId: jane.id,
      mailbox: 'imap.adiutor.test:993',
    });

    await sendQueuedEmails(ctx, [incomingMailChangedJob]);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('sam@adiutor.test');
    expect(sent[0]?.text).toContain(
      `${jane.name} changed the mailbox Adiutor reads replies by email from to imap.adiutor.test:993.`,
    );
    expect(sent[0]?.text).toContain('/admin/settings/integrations#incoming-mail');
  });

  it('says that replies by email were turned off, without a name once the account is gone', async () => {
    const jane = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
    const sam = await staffActor(db, 'platform_admin', 'sam@adiutor.test');
    await queueJob(db, kind, { recipientId: sam.id, byUserId: jane.id, mailbox: null });
    await db.execute(sql`delete from "user" where id = ${jane.id}`);

    await sendQueuedEmails(ctx, [incomingMailChangedJob]);

    expect(sent[0]?.subject).toBe('Adiutor no longer reads replies by email');
    expect(sent[0]?.text).toContain('Replies by email were turned off on Adiutor.');
  });

  it('is skipped for someone who is no longer a staff Admin', async () => {
    const jane = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
    const sam = await staffActor(db, 'platform_admin', 'sam@adiutor.test');
    await queueJob(db, kind, {
      recipientId: sam.id,
      byUserId: jane.id,
      mailbox: 'imap.adiutor.test:993',
    });
    await db.update(user).set({ platformRole: 'support' }).where(eq(user.id, sam.id));

    const runs = await sendQueuedEmails(ctx, [incomingMailChangedJob]);

    expect(sent).toEqual([]);
    expect(runs).toEqual([
      expect.objectContaining({ summary: expect.objectContaining({ skipped: 1 }) }),
    ]);
  });
});
