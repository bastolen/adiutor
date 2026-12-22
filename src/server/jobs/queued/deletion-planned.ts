/**
 * @file Sends one staff Admin the "a deletion was planned" email
 * (`deletion-planned`), queued when another staff Admin plans to delete a
 * project (`src/server/projects/deletion.ts`) or a company
 * (`src/server/people/company-deletion.ts`) for good. It's read now, by the
 * module whose deletion it is: nothing for someone who is no longer an
 * active staff Admin, or once the deletion was cancelled or has started.
 */
import companyDeletionPlannedEmailFor from '../../people/company-deletion-notice';
import { deletionPlannedEmailFor } from '../../projects';
import { deletionPlannedJob } from '../../queue';
import { handleQueuedJob } from '../define';

export default handleQueuedJob(deletionPlannedJob, async (ctx, job) => {
  const email =
    (await deletionPlannedEmailFor(ctx, job.payload)) ??
    (await companyDeletionPlannedEmailFor(ctx, job.payload));
  if (!email) {
    return 'skipped';
  }
  await ctx.sendEmail(email);
  return 'done';
});
