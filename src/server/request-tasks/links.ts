/**
 * @file Linking requests and tasks (decision 0089), from either one's page:
 * the staff who work on requests (`requests:manage` on the request) and on
 * the task's project (`project:work`) link a request to a task and remove the
 * link again. Each side is checked by its own module (the requests module for
 * the request, the tasks module for the task), and the change runs as a
 * change to the task that also locks the request's row, last.
 */
import { ZodError } from 'zod';

import { formatTaskNumber, taskNumberInSearch } from '@/lib/tasks';
import { taskReferenceSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import {
  assertMayLinkRequests,
  type LinkableRequest,
  lockRequestToLink,
  requestPageToLink,
  requestToLink,
} from '../requests';
import assertNotSignedInAs from '../signed-in-as';
import {
  linkTaskWithRequest,
  type RequestToLink,
  taskToLinkRequest,
  unlinkTaskFromRequest,
} from '../tasks';

/**
 * The request's side of a link, as the tasks module takes it: checked again
 * and locked by the requests module inside the task's change.
 *
 * @param actor - The acting user.
 * @param found - The request, as the requests module found it.
 * @returns The request to link.
 */
export function requestSide(actor: Actor, found: LinkableRequest): RequestToLink {
  return {
    id: found.id,
    reference: found.reference,
    /**
     * Checks the request's side again and locks its row, inside the task's change.
     *
     * @param tx - The task's change.
     * @returns Once it's locked.
     */
    lock: (tx) => lockRequestToLink(tx, actor, found),
  };
}

/**
 * Links a request to a task from the task's page, by the request's number
 * as typed, with or without the prefix.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param input - What the dialog sends.
 * @param input.task - The task, as its address names it.
 * @param input.request - The request, as typed: "142", "#142" or "AD-142".
 * @returns Whether it changed, and the request's number with the prefix.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden` (also for someone who doesn't
 *   work on requests), `invalid` while the project is archived, for a request there isn't for
 *   them (`errors.links.unknown`) or past a limit, `rate_limited`.
 * @throws {ZodError} When nothing, or too much, was typed.
 */
export async function linkRequestToTask(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; request: string },
): Promise<{ changed: boolean; request: string }> {
  const access = await taskToLinkRequest(ctx, actor, input.task);
  assertMayLinkRequests(actor);
  const found = await requestToLink(ctx, actor, input.request);
  const result = await linkTaskWithRequest(ctx, actor, access, requestSide(actor, found));
  return { ...result, request: found.reference };
}

/**
 * Finds the task someone typed on a request's page, with its project's key:
 * one they may link, or one there isn't, without saying which.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param typed - What was typed: "WEB-12".
 * @returns The task.
 * @throws {ServiceError} `invalid` (`errors.tasks.requests.unknownTask`) for a task there isn't
 *   for them, or while its project is archived; `rate_limited`.
 * @throws {ZodError} When nothing, or too much, was typed.
 */
async function typedTask(ctx: ServiceContext, actor: Actor, typed: string) {
  // As a task's own dialogs read a number ("WEB-12", "WEB 12", "#WEB-12"), but with the key,
  // since a request belongs to no project.
  const read = taskNumberInSearch(taskReferenceSchema.parse(typed));
  if (read?.key == null) {
    throw new ServiceError('invalid', 'errors.tasks.requests.unknownTask');
  }
  try {
    return await taskToLinkRequest(ctx, actor, formatTaskNumber(read.key, Number(read.digits)));
  } catch (error) {
    if (
      error instanceof ServiceError &&
      (error.code === 'not_found' || error.code === 'forbidden')
    ) {
      throw new ServiceError('invalid', 'errors.tasks.requests.unknownTask');
    }
    throw error;
  }
}

/**
 * Links a task to a request from the request's page, by the task's number
 * as typed, with its project's key.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param input - What the dialog sends.
 * @param input.request - The request, by its number or ID.
 * @param input.task - The task, as typed: "WEB-12".
 * @returns Whether it changed, and the task's number with its project's key.
 * @throws {ServiceError} `signed_in_as`, `not_found` when the actor may not see the request,
 *   `forbidden` without `requests:manage` there, `invalid` for a deactivated company, for a task
 *   there isn't for them (`errors.tasks.requests.unknownTask`), while its project is archived or
 *   past a limit, `rate_limited`.
 * @throws {ZodError} When nothing, or too much, was typed.
 */
export async function linkTaskToRequest(
  ctx: ServiceContext,
  actor: Actor,
  input: { request: string; task: string },
): Promise<{ changed: boolean; task: string }> {
  assertNotSignedInAs(actor);
  const found = await requestPageToLink(ctx, actor, input.request);
  const access = await typedTask(ctx, actor, input.task);
  const result = await linkTaskWithRequest(ctx, actor, access, requestSide(actor, found));
  return { ...result, task: formatTaskNumber(access.project.key, access.task.number) };
}

/**
 * Removes the link between a request and a task, from either one's page,
 * each named as its page names it. A pair that isn't linked changes nothing.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param input - What the page sends.
 * @param input.task - The task, as its address names it.
 * @param input.request - The request, by its number or ID.
 * @returns Whether it changed, and each one's number as its page shows it.
 * @throws {ServiceError} `signed_in_as`, `not_found` when the actor may not see either one,
 *   `forbidden` without `project:work` or `requests:manage`, `invalid` while the project is
 *   archived or the company deactivated, `rate_limited`.
 */
export async function unlinkRequestAndTask(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; request: string },
): Promise<{ changed: boolean; request: string; task: string }> {
  const access = await taskToLinkRequest(ctx, actor, input.task);
  assertMayLinkRequests(actor);
  const found = await requestPageToLink(ctx, actor, input.request);
  const result = await unlinkTaskFromRequest(ctx, actor, access, requestSide(actor, found));
  return {
    ...result,
    request: found.reference,
    task: formatTaskNumber(access.project.key, access.task.number),
  };
}

/**
 * Whether an error only says that a request can't be linked by the actor:
 * there's none they may link, they may not link here (also while signed in
 * as someone), or nothing usable was typed.
 *
 * @param error - What was thrown.
 * @returns Whether it's such a refusal.
 */
export function isUnlinkableRequest(error: unknown): boolean {
  return (
    error instanceof ZodError ||
    (error instanceof ServiceError &&
      ['invalid', 'not_found', 'forbidden', 'signed_in_as'].includes(error.code))
  );
}
