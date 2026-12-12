/**
 * @file What the API's changes do (decision 0082): each takes the body its
 * route read and checked, calls the service the page calls, as the token's
 * owner and marked `via: 'api'`, and answers as the API reads. The services
 * decide who may do what, check every value again, tell people and webhooks,
 * and keep their own limits per person, shared with the pages.
 */
import type { z } from 'zod';

import { INTERNAL_CHOICE } from '@/lib/requests';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import {
  addNote,
  answerSolution,
  changeRequestStatus,
  raiseRequest,
  replyToRequest,
} from '../requests';
import { readRequest, requestRefOf } from './requests';
import type {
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

/**
 * Raises a request, as the page's form does, without files or a person to
 * raise it for: the API gives out neither files nor people's keys yet.
 *
 * @param ctx - Service context.
 * @param actor - The token's owner.
 * @param body - What the call sent ({@link raiseBodySchema}).
 * @returns The request as `GET /requests/{ref}` reads it, and its path there.
 * @throws {ServiceError} As `raiseRequest` refuses.
 */
export async function raiseThroughApi(
  ctx: ServiceContext,
  actor: Actor,
  body: z.infer<typeof raiseBodySchema>,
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
    VIA_API,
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
 * @returns The request's status after the reply.
 * @throws {ServiceError} As `replyToRequest` refuses.
 */
export async function replyThroughApi(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  body: z.infer<typeof replyBodySchema>,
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
    VIA_API,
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
 * @throws {ServiceError} As `addNote` refuses.
 */
export async function addNoteThroughApi(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  body: z.infer<typeof noteBodySchema>,
): Promise<void> {
  await addNote(ctx, actor, { request: await requestRefOf(ctx, ref), body: body.body }, VIA_API);
}
