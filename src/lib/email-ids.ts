/**
 * @file The IDs that tie emails together in mail apps: an email's own
 * `Message-ID`, and the thread of the emails about one request, which they
 * name as the message they answer (`In-Reply-To` and `References`, set by
 * `sendEmail` from `Email.thread`). Both are `<local@host>` with the app's
 * host, made from IDs only, never from a name or an address. An email with a
 * reply address carries its token in its `Message-ID` too
 * ({@link replyMessageId}), so a reply that reaches the mailbox through the
 * plain reply address is still found by the message it answers.
 */
import { randomUUID } from 'node:crypto';

/**
 * The host the IDs end in: the app's own.
 *
 * @param appUrl - The app's public URL.
 * @returns Its host name.
 */
function hostOf(appUrl: string): string {
  return new URL(appUrl).hostname;
}

/**
 * A new email's own `Message-ID`, unique to it.
 *
 * @param appUrl - The app's public URL.
 * @returns The ID, `<random@host>`.
 */
export function newMessageId(appUrl: string): string {
  return `<${randomUUID()}@${hostOf(appUrl)}>`;
}

/**
 * The thread of the emails about one request: the same for every email
 * about it, to every reader, so mail apps show them together.
 *
 * @param requestId - The request's ID.
 * @param appUrl - The app's public URL.
 * @returns The thread, as a `Message-ID`: `<request.<id>@host>`.
 */
export function requestThreadId(requestId: string, appUrl: string): string {
  return `<request.${requestId}@${hostOf(appUrl)}>`;
}

/**
 * The thread of the emails about one task (decision 0091), as
 * {@link requestThreadId} is for a request.
 *
 * @param taskId - The task's ID.
 * @param appUrl - The app's public URL.
 * @returns The thread, as a `Message-ID`: `<task.<id>@host>`.
 */
export function taskThreadId(taskId: string, appUrl: string): string {
  return `<task.${taskId}@${hostOf(appUrl)}>`;
}

/**
 * The `Message-ID` of an email with a reply address: its token, which is
 * unique to the email, so mail apps name it in a reply's `In-Reply-To` and
 * `References`.
 *
 * @param token - The reply address's token.
 * @param appUrl - The app's public URL.
 * @returns The ID, `<reply.<token>@host>`.
 */
export function replyMessageId(token: string, appUrl: string): string {
  return `<reply.${token}@${hostOf(appUrl)}>`;
}
