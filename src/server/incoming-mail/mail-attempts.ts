/**
 * @file The tries at mails still in the mailbox for replies
 * (`incoming_mail_attempt`): each is counted before the mail is read, and
 * forgotten once it's moved to the Processed folder, so the job can move a
 * mail that fails every time (`MAX_MAIL_ATTEMPTS`) rather than let it hold up
 * the mails behind it.
 */
import { createHash } from 'node:crypto';

import { eq, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { incomingMailAttempt } from '@/db/schema';
import { firstRow } from '@/lib/defined';

import type { WaitingMail } from './mailbox';

/**
 * The hash a mail's tries are counted under (`incoming_mail_attempt`).
 *
 * @param mail - The mail, as listed.
 * @returns The SHA-256 hash of its key, in hex.
 */
export function mailKeyOf(mail: WaitingMail): string {
  return createHash('sha256').update(mail.key).digest('hex');
}

/**
 * Counts a try at a mail, in a write of its own before the mail is read, so
 * a try that fails or runs out of time counts too.
 *
 * @param db - Database client.
 * @param mailKey - The mail's hash (`mailKeyOf`).
 * @returns How many tries it has had, this one included.
 */
export async function noteAttempt(db: DatabaseOrTransaction, mailKey: string): Promise<number> {
  const counted = await db
    .insert(incomingMailAttempt)
    .values({ mailKey, attempts: 1 })
    .onConflictDoUpdate({
      target: incomingMailAttempt.mailKey,
      set: { attempts: sql`${incomingMailAttempt.attempts} + 1`, lastAttemptAt: sql`now()` },
    })
    .returning({ attempts: incomingMailAttempt.attempts });
  return firstRow(counted, 'the try at a mail').attempts;
}

/**
 * Forgets the tries at a mail that's no longer in the inbox.
 *
 * @param db - Database client.
 * @param mailKey - The mail's hash (`mailKeyOf`).
 */
export async function forgetAttempts(db: DatabaseOrTransaction, mailKey: string): Promise<void> {
  await db.delete(incomingMailAttempt).where(eq(incomingMailAttempt.mailKey, mailKey));
}
