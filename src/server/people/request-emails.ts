/**
 * @file The signed-in user's own choices about emails about requests:
 * whether they get them at all (`user.request_emails`), on unless they turn
 * it off on their account's Preferences page, and, for a staff member who
 * works on requests, whether they also get one about each new request
 * someone else raises (`user.new_request_emails`), off until they turn it on
 * (decision 0064). Unsubscribing from one request stops that request's
 * emails; the first switch stops all of them, also for the requests assigned
 * to them and new ones. The emails are checked against both when they're
 * sent (`readRequestUpdate`). Not a security change: no audit event or notice.
 */
import { eq } from 'drizzle-orm';

import { user } from '@/db/schema';
import { getStaffPermissionsInCompanies } from '@/lib/authz/permissions';
import { mayBeAssigned } from '@/lib/requests';

import { assertNotSignedInAs } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { forbiddenError } from '../errors';

/**
 * Whether the user gets emails about requests, for the account's card.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @returns Whether they get them.
 */
export async function ownRequestEmails(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  const [found] = await ctx.db
    .select({ requestEmails: user.requestEmails })
    .from(user)
    .where(eq(user.id, actor.id));
  return found?.requestEmails !== false;
}

/**
 * Turns emails about requests on or off for the user's own account. Anyone
 * signed in may choose it for themselves, and only for themselves. An email
 * that waits in the queue is checked when it's sent, so turning it off also
 * stops what's on its way.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @param on - Whether they want them.
 * @returns What's set now.
 * @throws {ServiceError} `signed_in_as` while a staff member is signed in as them.
 */
export async function setOwnRequestEmails(
  ctx: ServiceContext,
  actor: Actor,
  on: boolean,
): Promise<boolean> {
  assertNotSignedInAs(actor);
  await ctx.db.update(user).set({ requestEmails: on }).where(eq(user.id, actor.id));
  return on;
}

/**
 * Whether someone may choose emails about new requests: a staff member whose
 * role works on requests (Admin, Manager or Support), the staff who could be
 * assigned one.
 *
 * @param actor - The signed-in user.
 * @returns Whether the choice is theirs.
 */
function mayChooseNewRequestEmails(actor: Actor): boolean {
  return mayBeAssigned(getStaffPermissionsInCompanies({ platformRole: actor.platformRole }));
}

/**
 * Whether a staff member gets an email about each new request someone else
 * raises, for the account's card.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @returns Whether they get them, or `null` when the choice isn't theirs (anyone at a company, Finance).
 */
export async function ownNewRequestEmails(
  ctx: ServiceContext,
  actor: Actor,
): Promise<boolean | null> {
  if (!mayChooseNewRequestEmails(actor)) {
    return null;
  }
  const [found] = await ctx.db
    .select({ newRequestEmails: user.newRequestEmails })
    .from(user)
    .where(eq(user.id, actor.id));
  return found?.newRequestEmails === true;
}

/**
 * Turns emails about new requests on or off for a staff member's own
 * account. Only the staff who work on requests choose it, each for
 * themselves. Who is told is read again when an email is sent, so a role
 * that no longer works on requests gets none, whatever was chosen.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @param on - Whether they want them.
 * @returns What's set now.
 * @throws {ServiceError} `signed_in_as` while a staff member is signed in as them,
 *   `forbidden` for anyone whose role doesn't work on requests.
 */
export async function setOwnNewRequestEmails(
  ctx: ServiceContext,
  actor: Actor,
  on: boolean,
): Promise<boolean> {
  assertNotSignedInAs(actor);
  if (!mayChooseNewRequestEmails(actor)) {
    throw forbiddenError();
  }
  await ctx.db.update(user).set({ newRequestEmails: on }).where(eq(user.id, actor.id));
  return on;
}
