/**
 * @file The job that reads the mailbox for replies by email (decision 0072)
 * on every tick, so a reply reaches its request within a tick: every minute
 * where the tick runs every minute. It does nothing, and connects to nothing,
 * while incoming mail isn't set up.
 */
import { readIncomingMail } from '../../incoming-mail';
import { defineRecurringJob } from '../define';

export default defineRecurringJob({
  name: 'incoming-mail',
  schedule: '* * * * *',
  /**
   * Reads the mailbox, until the run's deadline.
   *
   * @param ctx - Service context.
   * @param options - The run's options: when to stop starting new work.
   * @returns How many mails it added, refused and set aside.
   */
  run: async (ctx, options) => ({
    summary: await readIncomingMail(ctx, options.deadline),
  }),
});
