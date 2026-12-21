/**
 * @file Integration tests for the setup's Basics step: what it saves, what
 * follows only the first time, and that it leaves an installation without a
 * guided setup alone.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { requestType, setting, user } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import type { Locale } from '@/lib/i18n/locales';

import {
  actorFor,
  atTheSameMoment,
  auditEvents,
  createStaffSettings,
  setupTestContext,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { getStaffSettings } from '../people/staff';
import { updateSetting } from '../settings';
import { saveSetupBasics, type SetupBasicsInput } from './basics';
import { readSetupGuide } from './guide';
import { setUpPlatform } from './platform';

const { ctx, db } = setupTestContext();

/** What the form sends, in Dutch, from a page in English. */
const input: SetupBasicsInput = {
  name: ' Adiutor Tests ',
  defaultLocale: 'nl-NL',
  offered: ['en-US'],
  timeZone: 'Europe/Amsterdam',
  timeFormat: '12h',
  pageLocale: 'en-US',
};

/**
 * Makes the first Admin through the web form's setup, as at step 1.
 *
 * @returns The Admin.
 */
async function firstAdmin(): Promise<Actor> {
  const { userId } = await setUpPlatform(
    { db },
    {
      name: 'Setup Admin',
      email: 'setup@adiutor.test',
      defaultLocale: 'en-US',
      adminLocale: 'en-US',
    },
  );
  return actorFor(db, userId);
}

/**
 * Reads a user's saved language.
 *
 * @param actor - The user.
 * @returns It, or `null` on Default.
 */
async function localeOf(actor: Actor): Promise<string | null> {
  const rows = await db.select({ locale: user.locale }).from(user).where(eq(user.id, actor.id));
  return firstRow(rows, 'the user').locale;
}

/**
 * Reads the name of the built-in type that differs per language.
 *
 * @returns Its name.
 */
async function newFeatureName(): Promise<string> {
  const rows = await db
    .select({ name: requestType.name })
    .from(requestType)
    .where(eq(requestType.key, 'new_feature'));
  return firstRow(rows, 'the type').name;
}

describe('saveSetupBasics', () => {
  it('saves every setting, records the name and marks the step done', async () => {
    const admin = await firstAdmin();

    await saveSetupBasics(ctx, admin, input);

    expect(await getStaffSettings(ctx, admin)).toEqual({
      name: 'Adiutor Tests',
      defaultLocale: 'nl-NL',
      // The default is always one of them.
      offeredLocales: ['en-US', 'nl-NL'],
      defaultTimeZone: 'Europe/Amsterdam',
      defaultTimeFormat: '12h',
      requestPrefix: 'AD',
    });
    expect(await readSetupGuide(db)).toEqual({ steps: { basics: 'done' }, finishedAt: null });
    const event = firstRow(await auditEvents(db, { action: 'staff_renamed' }), 'the audit event');
    expect(event.details).toMatchObject({ from: null, to: 'Adiutor Tests' });
  });

  it('names the built-in request types in the default language, the first time only', async () => {
    const admin = await firstAdmin();

    await saveSetupBasics(ctx, admin, input);
    expect(await newFeatureName()).toBe('Nieuwe functie');

    await saveSetupBasics(ctx, admin, { ...input, defaultLocale: 'es-ES' });
    expect(await newFeatureName()).toBe('Nieuwe functie');
  });

  it("keeps the Admin's language when they choose another default", async () => {
    const admin = await firstAdmin();

    await expect(saveSetupBasics(ctx, admin, input)).resolves.toBe('en-US');

    expect(await localeOf(admin)).toBe('en-US');
  });

  it.each<[string, Locale, string[]]>([
    ['is the default they chose', 'nl-NL', ['en-US']],
    ['is one they turned off', 'es-ES', ['en-US']],
  ])('leaves the Admin on Default when their language %s', async (_, pageLocale, offered) => {
    const admin = await firstAdmin();

    await expect(saveSetupBasics(ctx, admin, { ...input, pageLocale, offered })).resolves.toBe(
      null,
    );

    expect(await localeOf(admin)).toBeNull();
  });

  it('never replaces a language the Admin chose', async () => {
    const admin = await firstAdmin();
    await db.update(user).set({ locale: 'es-ES' }).where(eq(user.id, admin.id));

    await expect(saveSetupBasics(ctx, admin, input)).resolves.toBe(null);

    expect(await localeOf(admin)).toBe('es-ES');
  });

  it('waits for another save, and is then no longer the first', async () => {
    const admin = await firstAdmin();

    const { second } = await atTheSameMoment(
      db,
      (tx) =>
        updateSetting(tx, 'setup.guide', (guide) => ({ ...guide, steps: { basics: 'done' } })),
      () => saveSetupBasics(ctx, admin, input),
    );

    expect(second).toEqual({ status: 'fulfilled', value: null });
    expect(await newFeatureName()).toBe('New feature');
  });

  it('saves the settings without a guided setup, and starts none', async () => {
    await createStaffSettings(db, 'Adiutor Tests');
    const admin = await staffActor(db, 'platform_admin', 'admin@adiutor.test');

    await expect(saveSetupBasics(ctx, admin, input)).resolves.toBe(null);

    expect((await getStaffSettings(ctx, admin)).defaultTimeZone).toBe('Europe/Amsterdam');
    expect(await readSetupGuide(db)).toBeNull();
    expect(await db.select().from(setting).where(eq(setting.key, 'setup.guide'))).toEqual([]);
    expect(await localeOf(admin)).toBeNull();
    expect(await newFeatureName()).toBe('New feature');
  });

  it.each<[string, Partial<SetupBasicsInput>]>([
    ['name', { name: ' ' }],
    ['default language', { defaultLocale: 'fr-FR' }],
    ['language to offer', { offered: ['fr-FR'] }],
    ['time zone', { timeZone: 'Mars/Olympus_Mons' }],
    ['time format', { timeFormat: '25h' }],
  ])('refuses a wrong %s and saves nothing', async (_, wrong) => {
    const admin = await firstAdmin();
    const before = await db.select().from(setting).orderBy(setting.key);

    await expect(saveSetupBasics(ctx, admin, { ...input, ...wrong })).rejects.toThrow(ZodError);

    expect(await db.select().from(setting).orderBy(setting.key)).toEqual(before);
  });
});
