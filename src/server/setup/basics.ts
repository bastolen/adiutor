/**
 * @file The setup's Basics step (decision 0097): the name users see, the
 * languages, the time zone and the time format, saved in one go. They're the
 * same settings as on the General tab, written with the same consequences
 * (`writeStaffBasics`), so the step can also be opened again later.
 */
import { and, eq, isNull } from 'drizzle-orm';

import { user } from '@/db/schema';
import type { Locale } from '@/lib/i18n/locales';
import { defaultTimeFormatSchema, staffNameSchema, timeZoneSchema } from '@/lib/validation';

import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { parseLanguages, writeStaffBasics } from '../people/staff';
import { nameBuiltInRequestTypes } from '../requests';
import { updateSetting } from '../settings';

/** Input for {@link saveSetupBasics}, as the form sent it. */
export interface SetupBasicsInput {
  /** The name users see. */
  name: unknown;
  /** Adiutor's default language. */
  defaultLocale: unknown;
  /** The languages people can choose; the default always is one. */
  offered: unknown;
  /** Adiutor's default time zone. */
  timeZone: unknown;
  /** Adiutor's default time format. */
  timeFormat: unknown;
  /** The language the page was shown in (`requestLocale`, not a field). */
  pageLocale: Locale;
}

/**
 * Saves the basics and marks the step done.
 *
 * The first time in a guided setup, two things follow the default language
 * that was only now chosen. The built-in request types nobody changed are
 * named in it (setup had named them in the language of the first page). And
 * an Admin who has no language of their own keeps the one they're reading,
 * saved with their account, when they chose another default: choosing what
 * others start with doesn't switch their own screens.
 *
 * Without a guided setup (an installation from before there was one) it
 * saves the settings and records nothing about the setup.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The values, as the form sent them.
 * @returns The language that was saved with the Admin's account, or `null` when none was.
 * @throws {ZodError} When a value isn't one Adiutor takes; nothing is saved.
 */
export async function saveSetupBasics(
  ctx: ServiceContext,
  actor: Actor,
  input: SetupBasicsInput,
): Promise<Locale | null> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  const name = staffNameSchema.parse(input.name);
  const { defaultLocale, offeredLocales } = parseLanguages(input);
  const timeZone = timeZoneSchema.parse(input.timeZone);
  const timeFormat = defaultTimeFormatSchema.parse(input.timeFormat);
  const { pageLocale } = input;

  return ctx.db.transaction(async (tx) => {
    // First: it sorts before the staff's settings, and settings are locked in key order.
    const before = await updateSetting(tx, 'setup.guide', (guide) => ({
      ...guide,
      steps: { ...guide.steps, basics: 'done' },
    }));
    await writeStaffBasics(ctx, tx, actor, {
      'staff.name': name,
      'staff.default_locale': defaultLocale,
      'staff.offered_locales': offeredLocales,
      'staff.default_time_zone': timeZone,
      'staff.default_time_format': timeFormat,
    });
    if (before === null || before.steps.basics === 'done') {
      return null;
    }
    await nameBuiltInRequestTypes(tx, defaultLocale);
    if (pageLocale === defaultLocale || !offeredLocales.includes(pageLocale)) {
      return null;
    }
    const kept = await tx
      .update(user)
      .set({ locale: pageLocale })
      .where(and(eq(user.id, actor.id), isNull(user.locale)))
      .returning({ id: user.id });
    return kept.length > 0 ? pageLocale : null;
  });
}
