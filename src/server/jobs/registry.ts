/**
 * @file Every background job Adiutor has. A new job gets a file of its own
 * (in `recurring/` or `queued/`) and a line here; see docs/jobs.md.
 */
import type { JobBatch, QueuedJobRunner, RecurringJob } from './define';
import addedToCompanyJob from './queued/added-to-company';
import companyCopyJob from './queued/company-copy';
import companyCopyFinishedJob from './queued/company-copy-finished';
import deletionPlannedJob from './queued/deletion-planned';
import heldMailJob from './queued/held-mail';
import hoursNoticeJob from './queued/hours-notice';
import incomingMailChangedJob from './queued/incoming-mail-changed';
import replyNoticeJob from './queued/reply-notice';
import requestDeadlinesJob from './queued/request-deadlines';
import { requestUpdateRunner, requestUpdatesBatch } from './queued/request-updates';
import securityNoticeJob from './queued/security-notice';
import signInProviderChangedJob from './queued/sign-in-provider-changed';
import smtpChangedJob from './queued/smtp-changed';
import staffAdminAddedJob from './queued/staff-admin-added';
import { taskUpdateRunner, taskUpdatesBatch } from './queued/task-updates';
import webhookDeliveryJob from './queued/webhook-delivery';
import webhookTurnedOffJob from './queued/webhook-turned-off';
import attachmentFiles from './recurring/attachment-files';
import attachmentPreviews from './recurring/attachment-previews';
import companyCopies from './recurring/company-copies';
import expiredSignInData from './recurring/expired-sign-in-data';
import finishedSignInsAsUsers from './recurring/finished-sign-ins-as-users';
import incomingMail from './recurring/incoming-mail';
import invitationReminders from './recurring/invitation-reminders';
import leftoverProviderTokens from './recurring/leftover-provider-tokens';
import missedDeadlines from './recurring/missed-deadlines';
import plannedDeletions from './recurring/planned-deletions';
import reservedHours from './recurring/reserved-hours';
import retention from './recurring/retention';
import taskReminders from './recurring/task-reminders';

/** The recurring jobs, in the order the tick runs them when several are due. */
export const RECURRING_JOBS: readonly RecurringJob[] = [
  leftoverProviderTokens,
  finishedSignInsAsUsers,
  expiredSignInData,
  invitationReminders,
  attachmentFiles,
  attachmentPreviews,
  missedDeadlines,
  reservedHours,
  taskReminders,
  plannedDeletions,
  companyCopies,
  retention,
  // Last: it's due at every tick, so a mailbox full of mail never takes the other jobs' time.
  incomingMail,
];

/**
 * Finds a recurring job by name.
 *
 * @param name - The job's name.
 * @returns The job, or `undefined` when there's none by that name.
 */
export function findRecurringJob(name: string): RecurringJob | undefined {
  return RECURRING_JOBS.find((job) => job.name === name);
}

/** The kinds of queued job; the tick only runs jobs of kinds listed here. */
export const QUEUED_JOBS: readonly QueuedJobRunner[] = [
  securityNoticeJob,
  addedToCompanyJob,
  staffAdminAddedJob,
  smtpChangedJob,
  incomingMailChangedJob,
  signInProviderChangedJob,
  replyNoticeJob,
  heldMailJob,
  requestUpdateRunner,
  requestDeadlinesJob,
  webhookDeliveryJob,
  webhookTurnedOffJob,
  hoursNoticeJob,
  taskUpdateRunner,
  deletionPlannedJob,
  companyCopyJob,
  companyCopyFinishedJob,
];

/**
 * Finds a kind of queued job by name.
 *
 * @param name - The kind's name.
 * @returns The kind, or `undefined` when the registry lists none by that name.
 */
export function findQueuedKind(name: string): QueuedJobRunner | undefined {
  return QUEUED_JOBS.find((kind) => kind.name === name);
}

/** The batches of the batch groups that kinds of queued job name in `batch.group`. */
export const JOB_BATCHES: readonly JobBatch[] = [requestUpdatesBatch, taskUpdatesBatch];
