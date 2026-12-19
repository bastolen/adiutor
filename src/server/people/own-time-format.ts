/**
 * @file The signed-in user's own time format, saved with their account, so
 * every page and email writes times with the clock they chose, on every
 * browser they sign in on (the time format cookie mirrors it: set at sign-in,
 * `rememberPreferences`, and whenever it's saved). Until they choose one they
 * follow the platform's default, now and after it changes. Not a security
 * change: no audit event or notice. See docs/i18n.md, "Time format".
 */
import { eq } from 'drizzle-orm';

import { user } from '@/db/schema';
import loadDefaultTimeFormat from '@/lib/i18n/default-time-format';
import { FOLLOW_DEFAULT } from '@/lib/i18n/locales';
import { type DefaultTimeFormat, isTimeFormat, type TimeFormat } from '@/lib/i18n/time-formats';
import { timeFormatChoiceSchema } from '@/lib/validation';

import { assertNotSignedInAs } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';

/**
 * Saves the user's own time format, from the account's Time format row.
 * Anyone signed in may choose theirs, and only theirs.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @param choice - A clock, or `FOLLOW_DEFAULT`, as the form sent it.
 * @returns The saved clock, or `null` when they follow the default.
 * @throws {ServiceError} `signed_in_as` while a staff member is signed in as the user.
 * @throws {ZodError} When it's neither (`validation.timeFormat`).
 */
export default async function setOwnTimeFormat(
  ctx: ServiceContext,
  actor: Actor,
  choice: unknown,
): Promise<TimeFormat | null> {
  assertNotSignedInAs(actor);
  const chosen = timeFormatChoiceSchema.parse(choice);
  const timeFormat = chosen === FOLLOW_DEFAULT ? null : chosen;
  await ctx.db.update(user).set({ timeFormat }).where(eq(user.id, actor.id));
  return timeFormat;
}

/**
 * The user's own time format, for the account's Time format row, with the
 * platform's default, which they follow while they chose none.
 *
 * @param ctx - Service context.
 * @param actor - The signed-in user.
 * @returns Their clock (`null` while they follow the default) and the default.
 */
export async function ownTimeFormat(
  ctx: ServiceContext,
  actor: Actor,
): Promise<{ chosen: TimeFormat | null; defaultTimeFormat: DefaultTimeFormat }> {
  const [[found], defaultTimeFormat] = await Promise.all([
    ctx.db.select({ timeFormat: user.timeFormat }).from(user).where(eq(user.id, actor.id)),
    loadDefaultTimeFormat(ctx.db),
  ]);
  return { chosen: isTimeFormat(found?.timeFormat) ? found.timeFormat : null, defaultTimeFormat };
}
