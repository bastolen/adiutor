/**
 * @file The job that checks every company's reserved hours, hourly
 * (decision 0071), and queues the emails about them: running low or used
 * up by logged time, a bundle about to expire, and hours added
 * (`checkHoursNotices`). It does nothing while logging time is off.
 */
import { checkHoursNotices } from '../../hours';
import { defineRecurringJob } from '../define';

export default defineRecurringJob({
  name: 'reserved-hours',
  schedule: '40 * * * *',
  /**
   * Checks them, until the run's deadline.
   *
   * @param ctx - Service context.
   * @param options - The run's options: when to stop starting new work.
   * @returns How many companies it checked and how many emails it queued.
   */
  run: async (ctx, options) => ({
    summary: await checkHoursNotices(ctx, options.deadline),
  }),
});
