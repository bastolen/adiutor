/**
 * @file The work of the `incoming-mail` job (decision 0072): on every tick
 * while incoming mail is set up, it opens the mailbox, takes its oldest
 * mails one by one (`takeMail`) and moves each to the Processed folder, until
 * the run's deadline. Only a mail whose headers name a working reply address
 * is downloaded whole, and one tried `MAX_MAIL_ATTEMPTS` times without being
 * moved is moved unread, so no mail holds up the rest. It starts no mail past the deadline, and the mailbox
 * is done with at most one step's time limit after it (`IMAP_STEP_TIMEOUT_MS`,
 * as long as the longest other piece of work a job may start then), so a slow
 * server never holds the tick longer than its time allows; a mail taken too
 * close to that is moved by the next run (`MOVE_MIN_MS`). A mailbox's
 * failure is named by its kind only (`imapFailureOf`), so the server's reply,
 * which can hold the mailbox's user name, is never recorded or logged.
 */
import { env } from '@/lib/env';
import {
  headerEndsWithin,
  imapFailureOf,
  MAIL_HEAD_BYTES,
  MAIL_MAX_BYTES,
  MAILS_PER_RUN,
  MAX_MAIL_ATTEMPTS,
} from '@/lib/incoming-mail';

import type { ServiceContext } from '../context';
import { IMAP_STEP_TIMEOUT_MS } from './imap-mailbox';
import { forgetAttempts, mailKeyOf, noteAttempt } from './mail-attempts';
import { type Mailbox, openActiveMailbox, type WaitingMail } from './mailbox';
import type { IncomingMailEnvironment } from './settings';
import takeMail, { needsWholeMail, type TakenMail } from './take-mail';

/**
 * The least time left before the mailbox must be done with that a taken
 * mail's move to the Processed folder starts with, in milliseconds. With
 * less, the move is left to the next run, which finds the mail taken before
 * and moves it, rather than one cut short failing this run.
 */
export const MOVE_MIN_MS = 1000;

/**
 * Runs one step against the mailbox, naming its failure by its kind only.
 *
 * @param work - The step.
 * @returns What the step returned.
 * @throws {Error} "Incoming mail couldn't be read" with the failure's kind.
 */
async function mailboxStep<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw new Error(`Incoming mail couldn't be read (${imapFailureOf(error) ?? 'unreachable'})`);
  }
}

/**
 * Takes one mail: reads its start first (`MAIL_HEAD_BYTES`), and downloads it
 * whole only when its headers name a working reply address
 * (`needsWholeMail`), or run past the start (`headerEndsWithin`), so a mail
 * to the plain address, spam included, never costs more than its headers. A mail tried more than `MAX_MAIL_ATTEMPTS`
 * times isn't read at all.
 *
 * @param ctx - Service context.
 * @param mailbox - The open mailbox.
 * @param waiting - The mail.
 * @param waiting.mail - The mail, as listed.
 * @param waiting.attempts - How many tries it has had, this one included.
 * @param replyAddress - The reply address in use.
 * @returns What became of it (`unreadable` when it was tried too often), or `null` when it's no
 *   longer there.
 */
async function takeWaitingMail(
  ctx: ServiceContext,
  mailbox: Mailbox,
  { mail, attempts }: { mail: WaitingMail; attempts: number },
  replyAddress: string,
): Promise<TakenMail | 'unreadable' | null> {
  if (attempts > MAX_MAIL_ATTEMPTS) {
    return 'unreadable';
  }
  const head = await mailboxStep(() => mailbox.read(mail, MAIL_HEAD_BYTES));
  if (!head) {
    return null;
  }
  // Headers that run past the start may name the address further on: such a mail is read whole.
  const headersRead = head.complete || headerEndsWithin(head.source);
  if (headersRead && !(await needsWholeMail(ctx, head, replyAddress))) {
    return 'ignored';
  }
  const read = head.complete ? head : await mailboxStep(() => mailbox.read(mail, MAIL_MAX_BYTES));
  return read ? takeMail(ctx, read, replyAddress) : null;
}

/**
 * Reads the mailbox for replies: takes its oldest mails, up to
 * `MAILS_PER_RUN`, and moves each to the Processed folder once it's taken,
 * whatever became of it, until the deadline. A mail that's no longer there
 * is skipped; a fault while taking one stops the run and leaves it in the
 * mailbox for the next, up to `MAX_MAIL_ATTEMPTS` tries, after which it's
 * moved to the Processed folder unread, so it never holds up the mails
 * behind it.
 *
 * @param ctx - Service context.
 * @param deadline - When to stop starting on another mail.
 * @param environment - The environment: its mailbox, reply address and test folder.
 * @returns How many mails were added, refused, set aside, and set aside unread after failing;
 *   nothing while incoming mail isn't set up.
 */
export default async function readIncomingMail(
  ctx: ServiceContext,
  deadline: Date,
  environment: IncomingMailEnvironment = env,
): Promise<Partial<Record<TakenMail | 'unreadable', number>>> {
  const until = new Date(deadline.getTime() + IMAP_STEP_TIMEOUT_MS);
  const opened = await mailboxStep(() => openActiveMailbox(ctx.db, environment, until));
  if (!opened) {
    return {};
  }
  const { mailbox, replyAddress } = opened;
  const counts: Record<TakenMail | 'unreadable', number> = {
    added: 0,
    held: 0,
    refused: 0,
    ignored: 0,
    unreadable: 0,
  };
  /**
   * Whether the run's deadline has come.
   *
   * @returns Whether it has.
   */
  const pastDeadline = () => Date.now() >= deadline.getTime();
  try {
    const waiting = pastDeadline() ? [] : await mailboxStep(() => mailbox.list(MAILS_PER_RUN));
    for (const mail of waiting) {
      if (pastDeadline()) {
        break;
      }
      // One mail after another: each is taken and moved before the next is read.
      const mailKey = mailKeyOf(mail);
      // eslint-disable-next-line no-await-in-loop -- See above.
      const attempts = await noteAttempt(ctx.db, mailKey);
      // eslint-disable-next-line no-await-in-loop -- See above.
      const taken = await takeWaitingMail(ctx, mailbox, { mail, attempts }, replyAddress);
      if (taken !== null) {
        counts[taken] += 1;
        if (until.getTime() - Date.now() < MOVE_MIN_MS) {
          // Too little time to move it: the next run finds it taken before, and moves it then.
          break;
        }
        // eslint-disable-next-line no-await-in-loop -- See above.
        await mailboxStep(() => mailbox.moveToProcessed(mail));
      }
      // Moved, or gone: either way it's no longer in the inbox.
      // eslint-disable-next-line no-await-in-loop -- See above.
      await forgetAttempts(ctx.db, mailKey);
    }
  } finally {
    await mailbox.close();
  }
  return counts;
}
