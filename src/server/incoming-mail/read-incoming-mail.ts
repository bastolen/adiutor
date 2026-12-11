/**
 * @file The work of the `incoming-mail` job (decision 0072): on every tick
 * while incoming mail is set up, it opens the mailbox, takes its oldest
 * mails one by one (`takeMail`) and moves each to the Processed folder, until
 * the run's deadline. It starts no mail past the deadline, and the mailbox
 * is done with at most one step's time limit after it (`IMAP_STEP_TIMEOUT_MS`,
 * as long as the longest other piece of work a job may start then), so a slow
 * server never holds the tick longer than its time allows; a mail taken too
 * close to that is moved by the next run (`MOVE_MIN_MS`). A mailbox's
 * failure is named by its kind only (`imapFailureOf`), so the server's reply,
 * which can hold the mailbox's user name, is never recorded or logged.
 */
import { env } from '@/lib/env';
import { imapFailureOf, MAIL_MAX_BYTES, MAILS_PER_RUN } from '@/lib/incoming-mail';

import type { ServiceContext } from '../context';
import { IMAP_STEP_TIMEOUT_MS } from './imap-mailbox';
import { openActiveMailbox } from './mailbox';
import type { IncomingMailEnvironment } from './settings';
import takeMail, { type TakenMail } from './take-mail';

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
 * Reads the mailbox for replies: takes its oldest mails, up to
 * `MAILS_PER_RUN`, and moves each to the Processed folder once it's taken,
 * whatever became of it, until the deadline. A mail that's no longer there
 * is skipped; a fault while taking one stops the run and leaves it in the
 * mailbox for the next.
 *
 * @param ctx - Service context.
 * @param deadline - When to stop starting on another mail.
 * @param environment - The environment: its mailbox, reply address and test folder.
 * @returns How many mails were added, refused and set aside; nothing while incoming mail isn't
 *   set up.
 */
export default async function readIncomingMail(
  ctx: ServiceContext,
  deadline: Date,
  environment: IncomingMailEnvironment = env,
): Promise<Partial<Record<TakenMail, number>>> {
  const until = new Date(deadline.getTime() + IMAP_STEP_TIMEOUT_MS);
  const opened = await mailboxStep(() => openActiveMailbox(ctx.db, environment, until));
  if (!opened) {
    return {};
  }
  const { mailbox, replyAddress } = opened;
  const counts: Record<TakenMail, number> = { added: 0, refused: 0, ignored: 0 };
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
      // eslint-disable-next-line no-await-in-loop -- See above.
      const read = await mailboxStep(() => mailbox.read(mail, MAIL_MAX_BYTES));
      if (read) {
        // eslint-disable-next-line no-await-in-loop -- See above.
        counts[await takeMail(ctx, read, replyAddress)] += 1;
        if (until.getTime() - Date.now() < MOVE_MIN_MS) {
          // Too little time to move it: the next run finds it taken before, and moves it then.
          break;
        }
        // eslint-disable-next-line no-await-in-loop -- See above.
        await mailboxStep(() => mailbox.moveToProcessed(mail));
      }
    }
  } finally {
    await mailbox.close();
  }
  return counts;
}
