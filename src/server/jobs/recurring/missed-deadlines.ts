/**
 * @file The job that notes the SLA deadlines that passed (decision 0061),
 * every five minutes: a line in each request's conversation and the news for
 * the webhooks that chose it (`noteMissedDeadlines`). It emails nobody.
 */
import { noteMissedDeadlines } from '../../requests';
import { defineRecurringJob } from '../define';

export default defineRecurringJob({
  name: 'missed-deadlines',
  schedule: '*/5 * * * *',
  /**
   * Notes them, until the run's deadline.
   *
   * @param ctx - Service context.
   * @param options - The run's options: when to stop starting new work.
   * @returns How many deadlines it noted.
   */
  run: async (ctx, options) => ({
    summary: await noteMissedDeadlines(ctx, options.deadline),
  }),
});
