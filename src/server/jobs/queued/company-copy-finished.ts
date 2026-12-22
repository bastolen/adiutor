/**
 * @file Tells whoever asked for a copy of a company's data that it's ready,
 * or that it couldn't be made (`company-copy-finished`, decision 0102). It's
 * read now: nothing once the copy was thrown away, or for someone who may no
 * longer have it.
 */
import { companyCopyEmailFor } from '../../company-copy';
import { companyCopyFinishedJob } from '../../queue';
import { handleQueuedJob } from '../define';

export default handleQueuedJob(companyCopyFinishedJob, async (ctx, job) => {
  const email = await companyCopyEmailFor(ctx, job.payload.copyId);
  if (!email) {
    return 'skipped';
  }
  await ctx.sendEmail(email);
  return 'done';
});
