/**
 * @file What replies by email and mails held to raise requests (decision
 * 0075) share: the key that makes sure a mail is taken once, whatever
 * became of it, and its text as a request's text is written from it.
 */
import { createHash } from 'node:crypto';

import { eq } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { incomingMail } from '@/db/schema';
import {
  cutReply,
  holdsEmailLinks,
  literalMarkdown,
  withoutImagePlaceholders,
} from '@/lib/incoming-mail';
import { REQUEST_TEXT_MAX_LENGTH } from '@/lib/input-rules';
import { cleanMultilineText } from '@/lib/requests';

import type { ReadMail } from './read-mail';

/**
 * The longest text of a mail looked at, in characters: past it, a reply is
 * looked for in no more of it, and the mail is refused as too long.
 */
export const MAIL_TEXT_MAX_LENGTH = 1_000_000;

/**
 * The key a mail is noted under once it's taken (`incoming_mail`): the
 * SHA-256 hash, in hex, of what it was taken for (a reply address's ID, or
 * the person a mail is held for) with its `Message-ID`, or with the whole
 * mail when it has none. Keyed by what it was taken for, so one sender can't
 * hold up another's mail by sending one with its `Message-ID` first.
 *
 * @param takenFor - What it's taken for, as an ID.
 * @param mail - The mail, as read.
 * @param source - The mail, as it came.
 * @returns The key.
 */
export function mailHashOf(
  takenFor: string,
  mail: Pick<ReadMail, 'messageId'>,
  source: Buffer,
): string {
  const hash = createHash('sha256').update(takenFor).update('\n');
  return (
    mail.messageId === null ? hash.update(source) : hash.update(mail.messageId.toLowerCase())
  ).digest('hex');
}

/**
 * Whether a mail was taken already, by a run that read it before.
 *
 * @param db - Database client or transaction.
 * @param mailHash - Its key (`mailHashOf`).
 * @returns Whether it was.
 */
export async function wasTaken(db: DatabaseOrTransaction, mailHash: string): Promise<boolean> {
  const [found] = await db
    .select({ id: incomingMail.id })
    .from(incomingMail)
    .where(eq(incomingMail.mailHash, mailHash));
  return found !== undefined;
}

/**
 * A mail's text as a request's text, or why it can't be one:
 * - `tooLong`: it's longer than a text may be, or the mail's text too long to
 *   look in;
 * - `empty`: nothing is written above a quoted email;
 * - `holdsEmail`: it holds the links of an email that sign its reader in
 *   (`holdsEmailLinks`), which everyone on the request would see.
 */
export type MailText =
  | {
      /** The text, cut above a quoted email and cleaned. */
      text: string;
      /** The text as Markdown that shows it as it was written (`literalMarkdown`). */
      body: string;
    }
  | {
      /** Why it can't be one. */
      problem: 'tooLong' | 'empty' | 'holdsEmail';
    };

/**
 * Reads a mail's text as a request's text: cut above the marker or a quoted
 * email (`cutReply`), without the placeholders a mail app leaves for its
 * pictures, cleaned, and written as Markdown that shows it as it was, so
 * nothing in it becomes formatting, HTML, a link a reply wouldn't make, or a
 * mention.
 *
 * @param mail - The mail, as read.
 * @param host - The app's host, whose email links it must not hold.
 * @returns The text, or why it can't be one.
 */
export function mailTextOf(mail: Pick<ReadMail, 'text' | 'files'>, host: string): MailText {
  if (mail.text.length > MAIL_TEXT_MAX_LENGTH) {
    return { problem: 'tooLong' };
  }
  const text = cleanMultilineText(withoutImagePlaceholders(cutReply(mail.text), mail.files));
  if (text === '') {
    return { problem: 'empty' };
  }
  if (text.length > REQUEST_TEXT_MAX_LENGTH) {
    return { problem: 'tooLong' };
  }
  if (holdsEmailLinks(text, host)) {
    return { problem: 'holdsEmail' };
  }
  const body = literalMarkdown(text);
  return body.length > REQUEST_TEXT_MAX_LENGTH ? { problem: 'tooLong' } : { text, body };
}
