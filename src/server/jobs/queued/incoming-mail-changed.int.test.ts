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
  setUpIncomingMail,
  staffActor,
} from '../../../../tests/integration/helpers';
import { recordEvent } from '../../audit';
import { incomingMailChangedJob as kind, queueJob } from '../../queue';
import incomingMailChangedJob from './incoming-mail-changed';

const { ctx, db, sent } = setupTestContext();

describe('the incoming-mail-changed job', () => {
  it('tells the staff Admin who changed the mailbox, to what, and where replies go now', async () => {
    const jane = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
    const sam = await staffActor(db, 'platform_admin', 'sam@adiutor.test');
    const auditEventId = await recordEvent(ctx, {
      action: 'incoming_mail_changed',
      actorUserId: jane.id,
      details: {
        staff: true,
        mailbox: 'imap.adiutor.test:993',
        replyAddress: 'replies@adiutor.test',
        replyAddressChanged: true,
      },
    });
    // Saved again since: the email still names the address of its own change.
    await setUpIncomingMail(db, 'later@adiutor.test');
    await queueJob(db, kind, {
      recipientId: sam.id,
      byUserId: jane.id,
      mailbox: 'imap.adiutor.test:993',
      auditEventId,
    });

    await sendQueuedEmails(ctx, [incomingMailChangedJob]);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('sam@adiutor.test');
    expect(sent[0]?.text).toContain(
      `${jane.name} changed the mailbox Adiutor reads replies by email from to imap.adiutor.test:993.`,
    );
    // The address is read from the change's audit event when the email is sent, never kept in the job.
    expect(sent[0]?.text).toContain(
      'The reply address changed too: replies by email now go to replies@adiutor.test.',
    );
    expect(sent[0]?.text).not.toContain('later@adiutor.test');
    expect(sent[0]?.text).toContain('/admin/settings/integrations#incoming-mail');
  });

  it('says that replies by email were turned off, without a name once the account is gone', async () => {
    const jane = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
    const sam = await staffActor(db, 'platform_admin', 'sam@adiutor.test');
    const auditEventId = await recordEvent(ctx, {
      action: 'incoming_mail_removed',
      actorUserId: jane.id,
      details: { staff: true },
    });
    await queueJob(db, kind, {
      recipientId: sam.id,
      byUserId: jane.id,
      mailbox: null,
      auditEventId,
    });
    await db.execute(sql`delete from "user" where id = ${jane.id}`);

    await sendQueuedEmails(ctx, [incomingMailChangedJob]);

    expect(sent[0]?.subject).toBe('Adiutor no longer reads replies by email');
    expect(sent[0]?.text).toContain('Replies by email were turned off on Adiutor.');
  });

  it('is skipped for someone who is no longer a staff Admin', async () => {
    const jane = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
    const sam = await staffActor(db, 'platform_admin', 'sam@adiutor.test');
    const auditEventId = await recordEvent(ctx, {
      action: 'incoming_mail_changed',
      actorUserId: jane.id,
      details: { staff: true, mailbox: 'imap.adiutor.test:993' },
    });
    await queueJob(db, kind, {
      recipientId: sam.id,
      byUserId: jane.id,
      mailbox: 'imap.adiutor.test:993',
      auditEventId,
    });
    await db.update(user).set({ platformRole: 'support' }).where(eq(user.id, sam.id));

    const runs = await sendQueuedEmails(ctx, [incomingMailChangedJob]);

    expect(sent).toEqual([]);
    expect(runs).toEqual([
      expect.objectContaining({ summary: expect.objectContaining({ skipped: 1 }) }),
    ]);
  });
});
