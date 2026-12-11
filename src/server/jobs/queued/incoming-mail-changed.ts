/**
 * @file Sends one staff Admin the "the mailbox for replies changed" email
 * (`incoming-mail-changed`), queued when a staff Admin saves or turns off the
 * mailbox emailed replies are read from (`src/server/incoming-mail/`). It's
 * read now: nothing for someone who is no longer an active staff Admin.
 */
import { incomingMailChangedEmailFor } from '../../incoming-mail';
import { incomingMailChangedJob } from '../../queue';
import { handleQueuedJob } from '../define';

export default handleQueuedJob(incomingMailChangedJob, async (ctx, job) => {
  const email = await incomingMailChangedEmailFor(ctx, job.payload);
  if (!email) {
    return 'skipped';
  }
  await ctx.sendEmail(email);
  return 'done';
});
