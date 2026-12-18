/**
 * @file The job that reminds the people on tasks of their due dates, hourly
 * (decision 0091): the day before and once it passed, from 8:00 in their
 * own time zone (`checkTaskReminders`). It does nothing while projects are
 * off.
 */
import { checkTaskReminders } from '../../tasks';
import { defineRecurringJob } from '../define';

export default defineRecurringJob({
  name: 'task-reminders',
  schedule: '15 * * * *',
  /**
   * Reminds them, until the run's deadline.
   *
   * @param ctx - Service context.
   * @param options - The run's options: when to stop starting new work.
   * @returns How many tasks it looked at and how many emails it queued.
   */
  run: async (ctx, options) => ({
    summary: await checkTaskReminders(ctx, options.deadline),
  }),
});
