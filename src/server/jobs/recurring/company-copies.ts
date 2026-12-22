/**
 * @file The job that tidies up the copies of companies' data, hourly
 * (decision 0102): it deletes those whose 7 days are over, and gives up one
 * that nothing is making any more, so the company can make another.
 */
import { tidyCompanyCopies } from '../../company-copy';
import { defineRecurringJob } from '../define';

export default defineRecurringJob({
  name: 'company-copies',
  schedule: '50 * * * *',
  /**
   * Tidies up.
   *
   * @param ctx - Service context.
   * @returns How many copies it deleted and gave up.
   */
  run: async (ctx) => ({ summary: await tidyCompanyCopies(ctx) }),
});
