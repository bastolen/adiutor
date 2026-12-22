/**
 * @file Makes a copy of a company's data (decision 0102), one step per job:
 * each step queues the next in the transaction that stores what it read. A
 * step that fails is tried again like any job; when the last attempt fails,
 * the copy is given up and whoever asked is told. Safe to run again: a step
 * that was done already does nothing.
 */
import { giveUpCompanyCopy, makeCompanyCopy } from '../../company-copy';
import { companyCopyJob } from '../../queue';
import { handleQueuedJob } from '../define';

export default handleQueuedJob(companyCopyJob, async (ctx, job) => {
  try {
    return (await makeCompanyCopy(ctx, job.payload.copyId)) ? 'done' : 'skipped';
  } catch (error) {
    if (job.attempts >= companyCopyJob.maxAttempts) {
      await giveUpCompanyCopy(ctx, job.payload.copyId);
    }
    throw error;
  }
});
