/**
 * @file The mailbox emailed replies are read from, as the job sees it: list
 * the mails waiting, read one, move it to the `Processed` folder, close.
 * Two drivers give it: IMAP (`./imap-mailbox.ts`), for the mailbox chosen on
 * the Incoming mail card or by `IMAP_URL`, and a folder of `.eml` files
 * (`./folder-mailbox.ts`, `EMAIL_INBOX_DIR`), for the automated tests only,
 * which takes precedence as the email outbox does. Either is only opened
 * while incoming mail is set up (a reply address in use).
 */
import type { DatabaseOrTransaction } from '@/db';
import { env } from '@/lib/env';

import { readSettings } from '../settings';
import openFolderMailbox from './folder-mailbox';
import { openImapMailbox } from './imap-mailbox';
import {
  activeReplyAddress,
  environmentMailbox,
  type IncomingMailEnvironment,
  openImap,
} from './settings';

/** A mail waiting in the mailbox, as listed. */
export interface WaitingMail {
  /** How the mailbox knows it: an IMAP UID, or a file's name. */
  id: string;
  /** Its size in bytes, when the mailbox says. */
  size: number | null;
}

/** A mail's source as read: its bytes, `tooBig` past the limit, or `null` when it's gone. */
export type MailSource = Buffer | 'tooBig' | null;

/** The mailbox replies by email are read from. */
export interface Mailbox {
  /**
   * Lists the mails waiting, oldest first.
   *
   * @param limit - The most to list.
   * @returns The mails.
   */
  list(limit: number): Promise<WaitingMail[]>;
  /**
   * Reads a mail, unless it's larger than the limit.
   *
   * @param mail - The mail, as listed.
   * @param maxBytes - The largest mail to read.
   * @returns Its source, `tooBig`, or `null` when it's no longer there.
   */
  read(mail: WaitingMail, maxBytes: number): Promise<MailSource>;
  /**
   * Moves a mail to the `Processed` folder, so it isn't read again.
   *
   * @param mail - The mail, as listed.
   */
  moveToProcessed(mail: WaitingMail): Promise<void>;
  /** Closes the connection; never throws. */
  close(): Promise<void>;
}

/** The mailbox in use, opened, with the reply address its replies go to. */
export interface OpenedMailbox {
  /** The mailbox. */
  mailbox: Mailbox;
  /** The reply address in use (`activeReplyAddress`). */
  replyAddress: string;
}

/**
 * Opens the mailbox in use: the folder `EMAIL_INBOX_DIR` names in the
 * automated tests, else the environment's (`IMAP_URL`), else the saved one,
 * its password decrypted. Nothing while incoming mail isn't set up.
 *
 * @param db - Database client or transaction.
 * @param environment - The server's environment.
 * @returns The opened mailbox, or `null` when incoming mail isn't set up.
 * @throws {Error} What the connection threw (`imapFailureOf` names it).
 */
export async function openActiveMailbox(
  db: DatabaseOrTransaction,
  environment: IncomingMailEnvironment = env,
): Promise<OpenedMailbox | null> {
  const replyAddress = await activeReplyAddress(db, environment);
  if (replyAddress === null) {
    return null;
  }
  if (environment.EMAIL_INBOX_DIR) {
    return { mailbox: await openFolderMailbox(environment.EMAIL_INBOX_DIR), replyAddress };
  }
  const chosen = environment.IMAP_URL
    ? environmentMailbox(environment)
    : (await readSettings(db, ['email.imap']))['email.imap'];
  if (!chosen) {
    return null;
  }
  const config = environment.IMAP_URL ? chosen : await openImap(chosen);
  return { mailbox: await openImapMailbox(config), replyAddress };
}
