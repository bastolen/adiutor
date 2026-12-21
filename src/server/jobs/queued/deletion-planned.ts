/**
 * @file Sends one staff Admin the "a deletion was planned" email
 * (`deletion-planned`), queued when another staff Admin plans to delete a
 * project for good (`src/server/projects/deletion.ts`). It's read now:
 * nothing for someone who is no longer an active staff Admin, or once the
 * deletion was cancelled or has started.
 */
import { deletionPlannedEmailFor } from '../../projects';
import { deletionPlannedJob } from '../../queue';
import { handleQueuedJob } from '../define';

export default handleQueuedJob(deletionPlannedJob, async (ctx, job) => {
  const email = await deletionPlannedEmailFor(ctx, job.payload);
  if (!email) {
    return 'skipped';
  }
  await ctx.sendEmail(email);
  return 'done';
});
