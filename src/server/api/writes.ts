/**
 * @file What the API's changes do (decision 0082): each takes the body its
 * route read and checked, calls the service the page calls, as the token's
 * owner and marked `via: 'api'`, and answers as the API reads. The services
 * decide who may do what, check every value again, tell people and webhooks,
 * and keep their own limits per person, shared with the pages.
 */
import type { z } from 'zod';

import type { DatabaseTransaction } from '@/db';
import { INTERNAL_CHOICE, KEEP_TIME_WORKER } from '@/lib/requests';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { notFoundError } from '../errors';
import {
  addNote,
  answerSolution,
  changeRequestStatus,
  changeTime,
  logTime,
  raiseRequest,
  removeTime,
  replyToRequest,
} from '../requests';
import { readRequestTime } from './hours';
import { readRequest, requestRefOf } from './requests';
import type {
  changeTimeBodySchema,
  loggedTimeSchema,
  logTimeBodySchema,
  noteBodySchema,
  raiseBodySchema,
  replyAnswerSchema,
  replyBodySchema,
  requestSchema,
  solutionBodySchema,
  statusAnswerSchema,
  statusBodySchema,
} from './schemas';

/** How every change through the API is marked. */
const VIA_API = { via: 'api' } as const;

/** What a change stores in its own transaction: the claim of the call's `Idempotency-Key`. */
export interface StoredWith {
  /** Runs in the change's transaction once it's stored. */
  onStored?: (tx: DatabaseTransaction) => Promise<void>;
}

/**
 * Raises a request, as the page's form does, without files or a person to
 * raise it for: the API gives out neither files nor people's keys yet.
 *
 * @param ctx - Service context.
 * @param actor - The token's owner.
 * @param body - What the call sent ({@link raiseBodySchema}).
 * @param stored - What to store with it ({@link StoredWith}).
 * @returns The request as `GET /requests/{ref}` reads it, and its path there.
 * @throws {ServiceError} As `raiseRequest` refuses.
 */
export async function raiseThroughApi(
  ctx: ServiceContext,
  actor: Actor,
  body: z.infer<typeof raiseBodySchema>,
  stored: StoredWith = {},
): Promise<{ answer: z.input<typeof requestSchema>; location: string }> {
  const raised = await raiseRequest(
    ctx,
    actor,
    {
      companyId: body.company ?? INTERNAL_CHOICE,
      title: body.title,
      description: body.description,
      type: body.type,
      priority: body.priority,
      fields: body.fields,
    },
    { ...VIA_API, ...stored },
  );
  return {
    answer: await readRequest(ctx, actor, raised.id),
    location: `/api/v1/requests/${raised.number}`,
  };
}

/**
 * Replies to a request, as the page's reply form does: with a status, or,
 * from the staff, as the solution.
 *
 * @param ctx - Service context.
 * @param actor - The token's owner.
 * @param ref - The request's number (`AD-142` or `142`) or ID.
 * @param body - What the call sent ({@link replyBodySchema}).
 * @param stored - What to store with it ({@link StoredWith}).
 * @returns The request's status after the reply.
 * @throws {ServiceError} As `replyToRequest` refuses.
 */
export async function replyThroughApi(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  body: z.infer<typeof replyBodySchema>,
  stored: StoredWith = {},
): Promise<z.input<typeof replyAnswerSchema>> {
  const { status } = await replyToRequest(
    ctx,
    actor,
    {
      request: await requestRefOf(ctx, ref),
      body: body.body,
      // A solution is a reply that sets waiting for approval, for the staff alone.
      status: body.solution === true ? 'proposed' : body.status,
    },
    { ...VIA_API, ...stored },
  );
  return { data: { status } };
}

/**
 * Changes a request's status, as the page's status menu does; with `from`,
 * only while the request still has the status the caller saw.
 *
 * @param ctx - Service context.
 * @param actor - The token's owner.
 * @param ref - The request's number or ID.
 * @param body - What the call sent ({@link statusBodySchema}).
 * @returns Whether it changed, and the request's status.
 * @throws {ServiceError} As `changeRequestStatus` refuses: `conflict` when it changed meanwhile.
 */
export async function changeStatusThroughApi(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  body: z.infer<typeof statusBodySchema>,
): Promise<z.input<typeof statusAnswerSchema>> {
  const { changed, status } = await changeRequestStatus(
    ctx,
    actor,
    { request: await requestRefOf(ctx, ref), status: body.status, from: body.from },
    VIA_API,
  );
  return { data: { changed, status } };
}

/**
 * Approves or denies a solution, as the buttons on the request's page do:
 * for someone at the company who may answer it.
 *
 * @param ctx - Service context.
 * @param actor - The token's owner.
 * @param ref - The request's number or ID.
 * @param body - What the call sent ({@link solutionBodySchema}).
 * @returns The request's status after the answer.
 * @throws {ServiceError} As `answerSolution` refuses: `conflict` when it no longer waits for one.
 */
export async function answerSolutionThroughApi(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  body: z.infer<typeof solutionBodySchema>,
): Promise<z.input<typeof replyAnswerSchema>> {
  const { status } = await answerSolution(
    ctx,
    actor,
    { request: await requestRefOf(ctx, ref), answer: body.answer, body: body.reason },
    VIA_API,
  );
  return { data: { status } };
}

/**
 * Adds an internal note, which only the staff read, as the page's note form
 * does.
 *
 * @param ctx - Service context.
 * @param actor - The token's owner: staff who work on requests.
 * @param ref - The request's number or ID.
 * @param body - What the call sent ({@link noteBodySchema}).
 * @param stored - What to store with it ({@link StoredWith}).
 * @throws {ServiceError} As `addNote` refuses.
 */
export async function addNoteThroughApi(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  body: z.infer<typeof noteBodySchema>,
  stored: StoredWith = {},
): Promise<void> {
  await addNote(
    ctx,
    actor,
    { request: await requestRefOf(ctx, ref), body: body.body },
    { ...VIA_API, ...stored },
  );
}

/**
 * The time fields as the page's form sends them: whole hours and minutes.
 *
 * @param minutes - The time worked, in minutes.
 * @returns The hours and minutes, as text.
 */
function timeFields(minutes: number): { hours: string; minutes: string } {
  return { hours: String(Math.floor(minutes / 60)), minutes: String(minutes % 60) };
}

/**
 * Reads logged time back as the staff read it on `/time`.
 *
 * @param ctx - Service context.
 * @param actor - The token's owner.
 * @param ref - The request's number or ID.
 * @param id - The logged time's ID.
 * @returns It, as `GET /requests/{ref}/time` gives it.
 * @throws {ServiceError} `not_found` when it isn't there, or logging time was turned off.
 */
async function loggedTime(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  id: string,
): Promise<z.input<typeof loggedTimeSchema>> {
  const { data } = await readRequestTime(ctx, actor, ref, id);
  const entry = data?.entries.find((logged) => logged.id === id);
  if (!entry) {
    throw notFoundError();
  }
  return { data: entry };
}

/**
 * Logs time worked on a request, as the page's Log time form does: the
 * owner's own, or, for staff Admins and Managers, a colleague's.
 *
 * @param ctx - Service context.
 * @param actor - The token's owner.
 * @param ref - The request's number or ID.
 * @param body - What the call sent ({@link logTimeBodySchema}).
 * @param stored - What to store with it ({@link StoredWith}).
 * @returns The logged time, as `/time` shows it.
 * @throws {ServiceError} As `logTime` refuses.
 */
export async function logTimeThroughApi(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  body: z.infer<typeof logTimeBodySchema>,
  stored: StoredWith = {},
): Promise<z.input<typeof loggedTimeSchema>> {
  const request = await requestRefOf(ctx, ref);
  const { id } = await logTime(
    ctx,
    actor,
    {
      request,
      worker: body.worker ?? '',
      day: body.day,
      ...timeFields(body.minutes),
      description: body.description,
      counts: body.counts,
      shown: body.shown,
    },
    { ...VIA_API, ...stored },
  );
  return loggedTime(ctx, actor, request, id);
}

/**
 * Corrects logged time, as the page's Change form does: what's left out
 * stays as it is, and the version the caller read must still be the time's.
 *
 * @param ctx - Service context.
 * @param actor - The token's owner.
 * @param ref - The request's number or ID.
 * @param id - The logged time's ID.
 * @param body - What the call sent ({@link changeTimeBodySchema}).
 * @returns The time as it is now, as `/time` shows it.
 * @throws {ServiceError} As `changeTime` refuses: `conflict` when it changed meanwhile.
 */
export async function changeTimeThroughApi(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  id: string,
  body: z.infer<typeof changeTimeBodySchema>,
): Promise<z.input<typeof loggedTimeSchema>> {
  const request = await requestRefOf(ctx, ref);
  // What's left out is as the caller may read it now; the version decides whether that holds.
  const { data: current } = await loggedTime(ctx, actor, request, id);
  await changeTime(
    ctx,
    actor,
    {
      request,
      time: id,
      version: body.version,
      worker: body.worker ?? KEEP_TIME_WORKER,
      day: body.day ?? current.day,
      ...timeFields(body.minutes ?? current.minutes),
      description: body.description ?? current.description,
      counts: body.counts ?? current.counts,
      shown: body.shown ?? current.shown ?? false,
    },
    VIA_API,
  );
  return loggedTime(ctx, actor, request, id);
}

/**
 * Removes logged time, as the page's Remove button does, while it still has
 * the version the caller read.
 *
 * @param ctx - Service context.
 * @param actor - The token's owner.
 * @param ref - The request's number or ID.
 * @param id - The logged time's ID.
 * @param version - The version the caller read, from the call's `version` parameter.
 * @throws {ServiceError} As `removeTime` refuses: `conflict` when it changed meanwhile.
 */
export async function removeTimeThroughApi(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  id: string,
  version: number,
): Promise<void> {
  await removeTime(
    ctx,
    actor,
    { request: await requestRefOf(ctx, ref), time: id, version },
    VIA_API,
  );
}
