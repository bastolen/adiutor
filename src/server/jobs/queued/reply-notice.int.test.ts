/**
 * @file Integration tests for the queued "your reply wasn't added" email
 * (`reply-notice`): it goes to the account's own address, in their language,
 * names the request by its number and says why, links to the request while
 * they may open it, and is skipped once the account is deactivated or gone,
 * or the request is. Its other form names the files left out of a reply that
 * was added, and forgets their names once it's sent.
 */
import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { incomingMail, request, user } from '@/db/schema';
import { firstRow } from '@/lib/defined';

import {
  createCompany,
  createUser,
  sendQueuedEmails,
  setUserLocale,
  setupTestContext,
  storeRequest,
} from '../../../../tests/integration/helpers';
import { queueJob, replyNoticeJob as kind } from '../../queue';
import replyNoticeJob from './reply-notice';

const { ctx, db, sent } = setupTestContext();

/**
 * Someone and a request of their company.
 *
 * @returns The person's ID and the request.
 */
async function aPersonAndRequest() {
  const caseyId = await createUser(db, 'casey@adiutor.test');
  const found = await storeRequest(db, (await createCompany(db)).id);
  return { caseyId, found };
}

describe('the reply-notice job', () => {
  it('tells the person at their own address why, with a link to the request', async () => {
    const { caseyId, found } = await aPersonAndRequest();
    await queueJob(db, kind, { recipientId: caseyId, requestId: found.id, reason: 'empty' });

    await sendQueuedEmails(ctx, [replyNoticeJob]);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('casey@adiutor.test');
    expect(sent[0]?.subject).toMatch(/^Your reply about \S+-\d+ wasn’t added$/);
    expect(sent[0]?.text).toContain('No reply was found above the email you answered.');
    expect(sent[0]?.text).toContain(`/requests/AD-${found.number}`);
    // It answers a mail, so an out-of-office reply leaves it alone.
    expect(sent[0]?.autoReplied).toBe(true);
  });

  it('writes in their language, without a link to a request they may no longer open', async () => {
    const { caseyId, found } = await aPersonAndRequest();
    await setUserLocale(db, caseyId, 'nl-NL');
    await queueJob(db, kind, { recipientId: caseyId, requestId: found.id, reason: 'cannotReply' });

    await sendQueuedEmails(ctx, [replyNoticeJob]);

    expect(sent[0]?.text).toContain('Je mag niet meer op dit verzoek reageren.');
    expect(sent[0]?.text).not.toContain('/requests/');
  });

  it('is skipped for a deactivated account, and once the request is gone', async () => {
    const { caseyId, found } = await aPersonAndRequest();
    await queueJob(db, kind, { recipientId: caseyId, requestId: found.id, reason: 'expired' });
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, caseyId));

    await sendQueuedEmails(ctx, [replyNoticeJob]);
    expect(sent).toHaveLength(0);

    const otherId = await createUser(db, 'pat@adiutor.test');
    await queueJob(db, kind, { recipientId: otherId, requestId: found.id, reason: 'expired' });
    await db.delete(request).where(eq(request.id, found.id));

    await sendQueuedEmails(ctx, [replyNoticeJob]);
    expect(sent).toHaveLength(0);
  });

  it('names the files left out of a reply that was added, then forgets their names', async () => {
    const { caseyId, found } = await aPersonAndRequest();
    const noted = firstRow(
      await db
        .insert(incomingMail)
        .values({
          mailHash: randomUUID(),
          outcome: 'added',
          leftOut: { files: [{ name: 'winmail.dat', reason: 'type' }], more: 1 },
        })
        .returning({ id: incomingMail.id }),
      'the noted mail',
    );
    const payload = { recipientId: caseyId, requestId: found.id, mailId: noted.id };
    await queueJob(db, kind, payload);

    await sendQueuedEmails(ctx, [replyNoticeJob]);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.subject).toMatch(/^Your reply about \S+-\d+ was added without some files$/);
    expect(sent[0]?.text).toContain('winmail.dat: that kind of file can’t be attached.');
    expect(sent[0]?.text).toContain('And 1 more file.');
    expect(sent[0]?.text).toContain(`/requests/AD-${found.number}`);
    expect(sent[0]?.autoReplied).toBe(true);
    const [kept] = await db
      .select({ leftOut: incomingMail.leftOut })
      .from(incomingMail)
      .where(eq(incomingMail.id, noted.id));
    expect(kept?.leftOut).toBeNull();

    // Queued again (a retry after the email went), it has nothing left to tell.
    await queueJob(db, kind, payload);
    await sendQueuedEmails(ctx, [replyNoticeJob]);
    expect(sent).toHaveLength(1);
  });

  it('forgets the names of the files left out when it’s skipped', async () => {
    const { caseyId, found } = await aPersonAndRequest();
    const noted = firstRow(
      await db
        .insert(incomingMail)
        .values({
          mailHash: randomUUID(),
          outcome: 'added',
          leftOut: { files: [{ name: 'winmail.dat', reason: 'type' }], more: 0 },
        })
        .returning({ id: incomingMail.id }),
      'the noted mail',
    );
    await queueJob(db, kind, { recipientId: caseyId, requestId: found.id, mailId: noted.id });
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, caseyId));

    await sendQueuedEmails(ctx, [replyNoticeJob]);

    expect(sent).toHaveLength(0);
    const [kept] = await db
      .select({ leftOut: incomingMail.leftOut })
      .from(incomingMail)
      .where(eq(incomingMail.id, noted.id));
    expect(kept?.leftOut).toBeNull();
  });
});
