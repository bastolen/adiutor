/**
 * @file Turning a request into a task (decision 0089): the staff who work on
 * a request and on a project open the project's new-task form from the
 * request, filled in with the request's title and description as a text
 * everyone in the project will read, change it, and create the task, which
 * is linked to the request in the same transaction. The request itself
 * stays as it is: its status, its people and its files.
 */
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import {
  assertMayLinkRequests,
  type LinkableRequest,
  requestAsNewText,
  requestToLink,
} from '../requests';
import { createTask, type NewTask, projectForNewTask } from '../tasks';
import { isUnlinkableRequest, requestSide } from './links';

/** A request as the new-task form takes it in. */
export interface NewTaskFromRequest {
  /** Its number. */
  number: number;
  /** Its number with the prefix ("AD-142"), which the form names it by and sends back. */
  reference: string;
  /** Its title, for the task's. */
  title: string;
  /** Its description as a new text: mentions as names, without links to the staff's pages. */
  description: string;
  /** Whether it's an internal request, which only the staff read: the form says so. */
  internal: boolean;
}

/**
 * Finds the request a new task would be made from, if the actor may do it:
 * create a task in the project, and link the request.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param input - What the form's address names.
 * @param input.project - The project's key.
 * @param input.request - The request's number, as the address has it.
 * @returns The request.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden` or `invalid` for the project
 *   (`projectForNewTask`), `forbidden` for someone who doesn't work on requests, `invalid`
 *   (`errors.links.unknown`) for a request there isn't for them.
 * @throws {ZodError} When the number isn't one.
 */
async function requestForTask(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; request: string },
): Promise<LinkableRequest> {
  await projectForNewTask(ctx, actor, input.project);
  assertMayLinkRequests(actor);
  return requestToLink(ctx, actor, input.request);
}

/**
 * The request a new-task form is filled in from, by the number in its
 * address: nothing when the actor may not create a task in the project or
 * link the request, without saying why, as a parent they can't use leaves
 * the form empty.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param input - What the form's address names.
 * @param input.project - The project's key.
 * @param input.request - The request's number.
 * @returns The request as the form takes it in, or `null`.
 */
export async function requestForNewTask(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; request: string },
): Promise<NewTaskFromRequest | null> {
  try {
    const found = await requestForTask(ctx, actor, input);
    return {
      number: found.number,
      reference: found.reference,
      ...(await requestAsNewText(ctx, found)),
    };
  } catch (error) {
    if (isUnlinkableRequest(error)) {
      return null;
    }
    throw error;
  }
}

/**
 * Creates a task from a request: as `createTask` does, then links it to the
 * request in the same transaction. The actor needs `project:work` in the
 * project and `requests:manage` on the request.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param input - The form's fields.
 * @param requestNumber - The request's number, as the form sends it back.
 * @returns The new task's number with its project's key.
 * @throws {ServiceError} What `createTask` refuses; `forbidden` for someone who doesn't work on
 *   requests, `invalid` (`errors.tasks.requests.unavailable`) when the request can't be linked by
 *   them anymore, or past its limit.
 * @throws {ZodError} When a field isn't valid.
 */
export async function createTaskFromRequest(
  ctx: ServiceContext,
  actor: Actor,
  input: NewTask,
  requestNumber: string,
): Promise<{ reference: string }> {
  await projectForNewTask(ctx, actor, input.project);
  assertMayLinkRequests(actor);
  let found: LinkableRequest;
  try {
    found = await requestToLink(ctx, actor, requestNumber);
  } catch (error) {
    if (isUnlinkableRequest(error)) {
      throw new ServiceError('invalid', 'errors.tasks.requests.unavailable');
    }
    throw error;
  }
  return createTask(ctx, actor, input, { request: requestSide(actor, found) });
}
