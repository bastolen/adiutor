/**
 * @file The queue of background jobs (docs/jobs.md): declaring a kind of
 * queued job (`defineQueuedKind`), adding jobs of it (`queueJob`, `queueJobs`), and the
 * kinds the app queues. It knows nothing of what jobs do: their handlers and the runner live in
 * `src/server/jobs`, which imports the code it runs. So code anywhere can
 * queue a job without an import cycle.
 *
 * This is the module's public API: nothing outside this folder imports its
 * files directly.
 */
export { defineQueuedKind } from './define';
export type { JobPayload, QueuedJobKind } from './define';
export { queueJob, queueJobs } from './queue-job';
export { companyCopyFinishedJob, companyCopyJob } from './company-copies';
export { type HoursNoticePayload, hoursNoticeJob } from './hours-notices';
export {
  type HeldMailPayload,
  heldMailJob,
  incomingMailChangedJob,
  type ReplyNoticePayload,
  replyNoticeJob,
} from './incoming-mail-emails';
export { smtpChangedJob } from './mail-server-emails';
export { addedToCompanyJob, staffAdminAddedJob } from './people-emails';
export { isWebhookNews, REQUEST_UPDATES_GROUP, requestUpdateJob } from './request-updates';
export type { RequestUpdateEvent, WebhookNewsPayload } from './request-updates';
export {
  signInProviderChangedJob,
  type SignInProviderChangedPayload,
} from './sign-in-provider-emails';
export { deletionPlannedJob, type DeletionPlannedPayload } from './deletion-emails';
export { queueDeadlineSweep, requestDeadlinesJob } from './request-deadlines';
export { securityNoticeJob } from './security-notice';
export {
  TASK_UPDATE_EVENTS,
  TASK_UPDATES_GROUP,
  type TaskUpdateEvent,
  type TaskUpdatePayload,
  taskUpdateJob,
} from './task-updates';
export { webhookDeliveryJob, webhookTurnedOffJob } from './webhooks';
export type { SecurityNoticePayload } from './security-notice';
