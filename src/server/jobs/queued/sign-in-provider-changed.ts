/**
 * @file Sends one staff Admin the "signing in with a provider changed" email
 * (`sign-in-provider-changed`), queued when a staff Admin sets up, changes or
 * turns off GitHub, Google or Microsoft sign-in (`src/server/auth/provider-settings.ts`).
 * It's read now: nothing for someone who is no longer an active staff Admin.
 */
import { signInProviderChangedEmailFor } from '../../auth/provider-notice';
import { signInProviderChangedJob } from '../../queue';
import { handleQueuedJob } from '../define';

export default handleQueuedJob(signInProviderChangedJob, async (ctx, job) => {
  const email = await signInProviderChangedEmailFor(ctx, job.payload);
  if (!email) {
    return 'skipped';
  }
  await ctx.sendEmail(email);
  return 'done';
});
