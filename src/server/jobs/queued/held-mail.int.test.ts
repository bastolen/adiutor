/**
 * @file Integration tests for the queued "raise your mail as a request?"
 * email (`held-mail`, decision 0075): it goes to the account's own address
 * with a link its page reads as usable, never holds the held mail's title
 * or text, and is skipped, without a token, once the mail was confirmed or
 * expired, the person is deactivated, or incoming mail isn't set up. Sending
 * it again makes a new token, so only the last link works.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { heldMail, membership, user } from '@/db/schema';
import { firstRow } from '@/lib/defined';

import {
  addMember,
  createCompany,
  createUser,
  saveSettings,
  sendQueuedEmails,
  setUpIncomingMail,
  setupTestContext,
  storeRequest,
} from '../../../../tests/integration/helpers';
import { readHeldMail } from '../../incoming-mail';
import { heldMailJob as kind, queueJob } from '../../queue';
import heldMailJob from './held-mail';

const { ctx, db, sent } = setupTestContext();

/** What the held mail in these tests says, which no email may repeat. */
const TITLE = 'Printer on floor 3 is on fire';
const BODY = 'Please send someone with an extinguisher.';

/**
 * Sets incoming mail up and holds a mail for a Client of a company.
 *
 * @param overrides - Columns of the held mail to change.
 * @returns The person's ID and the held mail's ID.
 */
async function aHeldMail(overrides: Partial<typeof heldMail.$inferInsert> = {}) {
  await setUpIncomingMail(db);
  const caseyId = await createUser(db, 'casey@adiutor.test');
  const companyId = (await createCompany(db)).id;
  await addMember(db, companyId, caseyId, 'client');
  const held = firstRow(
    await db
      .insert(heldMail)
      .values({
        userId: caseyId,
        kind: 'request',
        title: TITLE,
        body: BODY,
        heldAt: new Date(),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        ...overrides,
      })
      .returning({ id: heldMail.id }),
    'the held mail',
  );
  return { caseyId, companyId, heldMailId: held.id };
}

/**
 * Holds a mail as a reply to a request of the person's company.
 *
 * @returns The person's ID, the held mail's ID and the request's number.
 */
async function aHeldReply() {
  const held = await aHeldMail();
  const named = await storeRequest(db, held.companyId);
  await db
    .update(heldMail)
    .set({ kind: 'reply', requestId: named.id })
    .where(eq(heldMail.id, held.heldMailId));
  return { ...held, number: named.number };
}

/**
 * Pulls the token out of the link an email holds.
 *
 * @param text - The email's plain text.
 * @returns The token.
 */
function tokenIn(text: string): string {
  const found = text.match(/\/mail\/([\w-]+)/)?.[1];
  if (!found) {
    throw new Error('No link to a held mail in the email');
  }
  return found;
}

describe('the held-mail job', () => {
  it('asks the person at their own address, without quoting the mail', async () => {
    const { heldMailId } = await aHeldMail();
    await queueJob(db, kind, { heldMailId });

    await sendQueuedEmails(ctx, [heldMailJob]);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('casey@adiutor.test');
    expect(sent[0]?.subject).toBe('Raise your mail as a request?');
    expect(sent[0]?.text).toContain('support@adiutor.test');
    expect(sent[0]?.text).not.toContain(TITLE);
    expect(sent[0]?.html).not.toContain(TITLE);
    expect(sent[0]?.text).not.toContain(BODY);
    expect(sent[0]?.html).not.toContain(BODY);
    // It answers a mail, so an out-of-office reply leaves it alone.
    expect(sent[0]?.autoReplied).toBe(true);
    const view = await readHeldMail(ctx, tokenIn(sent[0]?.text ?? ''));
    expect(view.state).toBe('usable');
  });

  it('writes in their language', async () => {
    const { caseyId, heldMailId } = await aHeldMail();
    await db.update(user).set({ locale: 'nl-NL' }).where(eq(user.id, caseyId));
    await queueJob(db, kind, { heldMailId });

    await sendQueuedEmails(ctx, [heldMailJob]);

    expect(sent[0]?.subject).toBe('Wil je je mail als verzoek indienen?');
  });

  it('writes when it arrived on their clock, else on the default one', async () => {
    const { caseyId, heldMailId } = await aHeldMail({
      createdAt: new Date('2026-12-01T14:05:00Z'),
    });
    await queueJob(db, kind, { heldMailId });
    await sendQueuedEmails(ctx, [heldMailJob]);
    await db.update(user).set({ timeFormat: '12h' }).where(eq(user.id, caseyId));
    await queueJob(db, kind, { heldMailId });

    await sendQueuedEmails(ctx, [heldMailJob]);

    const [onDefault, onTheirs] = sent.map(({ text }) => text);
    expect(onDefault).toContain('Dec 1, 2026, 14:05 UTC');
    expect(onTheirs).toMatch(/Dec 1, 2026, 2:05\sPM UTC/);
  });

  it('asks to add a held reply to the request it named, by its number', async () => {
    const { heldMailId, number } = await aHeldReply();
    await queueJob(db, kind, { heldMailId });

    await sendQueuedEmails(ctx, [heldMailJob]);

    expect(sent[0]?.subject).toBe(`Add your mail to AD-${number}?`);
    expect(sent[0]?.text).not.toContain(BODY);
    const view = await readHeldMail(ctx, tokenIn(sent[0]?.text ?? ''));
    expect(view).toMatchObject({ state: 'usable', kind: 'reply' });
  });

  it('is skipped for a held reply once its person may no longer reply to its request', async () => {
    const { caseyId, companyId, heldMailId } = await aHeldReply();
    const other = (await createCompany(db)).id;
    await addMember(db, other, caseyId, 'client');
    await db.delete(membership).where(eq(membership.companyId, companyId));
    await queueJob(db, kind, { heldMailId });

    await sendQueuedEmails(ctx, [heldMailJob]);

    expect(sent).toEqual([]);
  });

  it('makes a new token each time, so only the last link works', async () => {
    const { heldMailId } = await aHeldMail();
    await queueJob(db, kind, { heldMailId });
    await sendQueuedEmails(ctx, [heldMailJob]);
    await queueJob(db, kind, { heldMailId });
    await sendQueuedEmails(ctx, [heldMailJob]);

    expect(sent).toHaveLength(2);
    const [first, second] = sent.map((email) => tokenIn(email.text));
    expect(first).not.toBe(second);
    expect((await readHeldMail(ctx, first ?? '')).state).toBe('unknown');
    expect((await readHeldMail(ctx, second ?? '')).state).toBe('usable');
  });

  it.each([
    ['was confirmed', { usedAt: new Date() }],
    ['expired', { expiresAt: new Date(Date.now() - 1000) }],
  ])('is skipped when the held mail %s', async (_what, overrides) => {
    const { heldMailId } = await aHeldMail(overrides);
    await queueJob(db, kind, { heldMailId });

    await sendQueuedEmails(ctx, [heldMailJob]);

    expect(sent).toHaveLength(0);
    const [kept] = await db
      .select({ tokenHash: heldMail.tokenHash })
      .from(heldMail)
      .where(eq(heldMail.id, heldMailId));
    expect(kept?.tokenHash).toBeNull();
  });

  it('is skipped, without a token, for a mail a run never finished holding', async () => {
    const { heldMailId } = await aHeldMail({ heldAt: null });
    await queueJob(db, kind, { heldMailId });

    await sendQueuedEmails(ctx, [heldMailJob]);

    expect(sent).toHaveLength(0);
    const [kept] = await db
      .select({ tokenHash: heldMail.tokenHash })
      .from(heldMail)
      .where(eq(heldMail.id, heldMailId));
    expect(kept?.tokenHash).toBeNull();
  });

  it('is skipped for a deactivated account', async () => {
    const { caseyId, heldMailId } = await aHeldMail();
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, caseyId));
    await queueJob(db, kind, { heldMailId });

    await sendQueuedEmails(ctx, [heldMailJob]);

    expect(sent).toHaveLength(0);
  });

  it('is skipped, without a token, when incoming mail isn’t set up', async () => {
    const { heldMailId } = await aHeldMail();
    // Turn it off again: no reply address, so nothing may be asked.
    await saveSettings(db, { 'email.imap': null });
    await queueJob(db, kind, { heldMailId });

    await sendQueuedEmails(ctx, [heldMailJob]);

    expect(sent).toHaveLength(0);
    const [kept] = await db
      .select({ tokenHash: heldMail.tokenHash })
      .from(heldMail)
      .where(eq(heldMail.id, heldMailId));
    expect(kept?.tokenHash).toBeNull();
  });
});
