/**
 * @file The signed-in user's own time zone, saved with their account, so
 * every page, email and copied note shows times in it, on every browser they
 * sign in on (the time zone cookie mirrors it: set at sign-in,
 * `rememberPreferences`, and whenever it's saved). Their browser saves the first
 * one, the first time they're signed in; after that they choose it on the
 * account's Time zone row. Not a security change: no audit event or notice.
 * See docs/i18n.md, "Time zones".
 */
import { and, eq, isNull } from 'drizzle-orm';

import { user } from '@/db/schema';
import loadDefaultTimeZone from '@/lib/i18n/default-time-zone';
import { isTimeZone } from '@/lib/i18n/time-zones';
import { timeZoneSchema } from '@/lib/validation';

import { assertNotSignedInAs } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';

/**
 * Reads the zone saved with the user's account, accepted or not.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @returns The saved value, or `null` when there's none.
 */
async function savedZone(ctx: ServiceContext, actor: Actor): Promise<string | null> {
  const [found] = await ctx.db
    .select({ timeZone: user.timeZone })
    .from(user)
    .where(eq(user.id, actor.id));
  return found?.timeZone ?? null;
}

/**
 * Saves the zone the user's browser shows as their account's, the first time
 * they're signed in: only while the account has no zone yet, so it never
 * overwrites one they (or another browser) saved before. A saved value
 * Adiutor doesn't accept (`isTimeZone`) counts as none, as it does wherever
 * the zone is read, so it's replaced. A browser's zone Adiutor doesn't accept
 * saves nothing.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @param browserZone - The browser's zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`).
 * @returns The account's zone afterwards (this one, or the one it had), or
 *   `null` when it still has none.
 * @throws {ServiceError} `signed_in_as` while a staff member is signed in as
 *   the user: the browser is the staff member's.
 */
export default async function saveFirstTimeZone(
  ctx: ServiceContext,
  actor: Actor,
  browserZone: unknown,
): Promise<string | null> {
  assertNotSignedInAs(actor);
  const before = await savedZone(ctx, actor);
  if (isTimeZone(before) || !isTimeZone(browserZone)) {
    return isTimeZone(before) ? before : null;
  }
  // Only over what was read: another browser may save a zone meanwhile.
  await ctx.db
    .update(user)
    .set({ timeZone: browserZone })
    .where(
      and(
        eq(user.id, actor.id),
        before === null ? isNull(user.timeZone) : eq(user.timeZone, before),
      ),
    );
  const after = await savedZone(ctx, actor);
  return isTimeZone(after) ? after : null;
}

/**
 * Saves the user's own time zone, from the account's Time zone row. Anyone
 * signed in may choose theirs, and only theirs.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @param zone - The zone, as the form sent it.
 * @returns The saved zone.
 * @throws {ServiceError} `signed_in_as` while a staff member is signed in as the user.
 * @throws {ZodError} When it isn't a zone Adiutor accepts (`validation.timeZone`).
 */
export async function setOwnTimeZone(
  ctx: ServiceContext,
  actor: Actor,
  zone: unknown,
): Promise<string> {
  assertNotSignedInAs(actor);
  const timeZone = timeZoneSchema.parse(zone);
  await ctx.db.update(user).set({ timeZone }).where(eq(user.id, actor.id));
  return timeZone;
}

/**
 * The user's own time zone, for the account's Time zone row, with Adiutor's
 * default zone, which pages use while the account has none.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @returns Their zone (`null` while they have none) and the default zone.
 */
export async function ownTimeZone(
  ctx: ServiceContext,
  actor: Actor,
): Promise<{ timeZone: string | null; defaultTimeZone: string }> {
  const [[found], defaultTimeZone] = await Promise.all([
    ctx.db.select({ timeZone: user.timeZone }).from(user).where(eq(user.id, actor.id)),
    loadDefaultTimeZone(ctx.db),
  ]);
  return { timeZone: isTimeZone(found?.timeZone) ? found.timeZone : null, defaultTimeZone };
}
