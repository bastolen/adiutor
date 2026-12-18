/**
 * @file The signed-in user's own choice about emails about tasks
 * (`user.task_emails`): news of the tasks they're on in a project and the
 * reminders about due dates. On unless they turn it off on their account's
 * Preferences page; off stops all of them, while unsubscribing from one task
 * stops only that task's. The emails are checked against it when they're
 * sent. The choice is shown only to someone who sees a project
 * (`showsProjects`). Not a security change: no audit event or notice.
 */
import { eq } from 'drizzle-orm';

import { user } from '@/db/schema';

import { assertNotSignedInAs } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { showsProjects } from '../projects';

/**
 * Whether the user gets emails about tasks, for the account's card.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @returns Whether they get them, or `null` while the choice means nothing to them (projects are off, or they see no project that isn't archived).
 */
export async function ownTaskEmails(ctx: ServiceContext, actor: Actor): Promise<boolean | null> {
  if (!(await showsProjects(ctx, actor))) {
    return null;
  }
  const [found] = await ctx.db
    .select({ taskEmails: user.taskEmails })
    .from(user)
    .where(eq(user.id, actor.id));
  return found?.taskEmails !== false;
}

/**
 * Turns emails about tasks on or off for the user's own account. Anyone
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
export async function setOwnTaskEmails(
  ctx: ServiceContext,
  actor: Actor,
  on: boolean,
): Promise<boolean> {
  assertNotSignedInAs(actor);
  await ctx.db.update(user).set({ taskEmails: on }).where(eq(user.id, actor.id));
  return on;
}
