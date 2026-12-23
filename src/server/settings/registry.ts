/**
 * @file Every setting Adiutor keeps in the `setting` table (decision 0034):
 * its key, the schema its value must pass and its fallback, the value it has
 * while its row is missing or holds something the schema refuses. Also the
 * checks that compare settings with each other (`SETTING_CHECKS`). Free of database code, so it can be tested alone.
 */
import { z } from 'zod';

import { DEFAULT_LOW_MINUTES, DEFAULT_TIME_ROUNDING } from '@/lib/hours';
import { type Locale, LOCALES } from '@/lib/i18n/locales';
import { FIRST_DEFAULT_TIME_FORMAT } from '@/lib/i18n/time-formats';
import { DEFAULT_TIME_ZONE } from '@/lib/i18n/time-zones';
import type { ImapConfig } from '@/lib/incoming-mail';
import { DEFAULT_REQUEST_PREFIX } from '@/lib/requests';
import type { SetupGuide } from '@/lib/setup';
import type { ProviderCredentials } from '@/lib/sign-in/providers';
import { DEFAULT_BUSINESS_HOURS } from '@/lib/slas';
import type { SmtpConfig } from '@/lib/smtp';
import { DEFAULT_MAX_FILE_MB, MAX_FILE_MB, type StorageConfig } from '@/lib/storage';
import {
  brandColourSchema,
  businessHoursSchema,
  defaultTimeFormatSchema,
  forcedThemeSchema,
  localeSchema,
  lowMinutesSchema,
  maxFileMbSchema,
  requestPrefixSchema,
  requestTypeSchema,
  staffNameSchema,
  storedImapSchema,
  storedDirectoryProviderSchema,
  storedSignInProviderSchema,
  storedSmtpSchema,
  storedStorageSchema,
  timeRoundingSchema,
  timeZoneSchema,
} from '@/lib/validation';

/**
 * A moment: a `Date` when it's written, and the string it's stored as
 * (`toISOString`, in UTC) when it's read, which becomes a `Date` again.
 */
const momentSchema = z.union([z.date(), z.iso.datetime().transform((text) => new Date(text))]);

/** How a step of the guided setup that can be skipped was left. */
const passedStepSchema = z.enum(['done', 'skipped']).optional();

/** The guided setup's stored steps: of the required ones only the basics, which can't be skipped. */
const setupStepsSchema = z.strictObject({
  basics: z.literal('done').optional(),
  email: passedStepSchema,
  branding: passedStepSchema,
  requests: passedStepSchema,
  extras: passedStepSchema,
  people: passedStepSchema,
} satisfies Record<keyof SetupGuide['steps'], z.ZodType>);

/** How far the guided setup is (`SetupGuide` in `src/lib/setup`). */
const setupGuideSchema = z.object({
  steps: setupStepsSchema,
  finishedAt: momentSchema.nullable(),
});

/**
 * Declares a setting.
 *
 * @param schema - What its value must pass, when it's written and when it's read.
 * @param fallback - Its value while its row is missing, or holds a value the schema refuses.
 * @returns The setting's definition.
 */
function defineSetting<S extends z.ZodType, F>(schema: S, fallback: F) {
  return { schema, fallback };
}

/**
 * Every setting, by key. A key is `<area>.<name>`; a new setting needs only
 * an entry here (no migration) and, when it's compared with another, a check
 * in {@link SETTING_CHECKS}.
 */
export const SETTINGS = {
  /** How the staff are named to users and in invitations; "Adiutor" until setup names them. */
  'staff.name': defineSetting(staffNameSchema, 'Adiutor'),
  /**
   * Adiutor's own language for everyone who hasn't chosen one, chosen at
   * setup and in Settings (docs/i18n.md). `null` before setup, when the
   * browser's language is used instead.
   */
  'staff.default_locale': defineSetting(localeSchema, null),
  /**
   * The languages Adiutor offers (decision 0029), always with the default
   * ({@link SETTING_CHECKS}). Setup lists every language there is then, so a
   * language added to `LOCALES` later starts off; before setup every language
   * is offered.
   */
  'staff.offered_locales': defineSetting(
    z.array(localeSchema).min(1),
    LOCALES as readonly Locale[],
  ),
  /**
   * Adiutor's own time zone, for signed-out pages and people whose zone isn't
   * known yet: the first Admin's browser's at setup, changeable on the staff
   * page (docs/i18n.md, "Time zones"). UTC until then.
   */
  'staff.default_time_zone': defineSetting(timeZoneSchema, DEFAULT_TIME_ZONE as string),
  /**
   * How times are written for everyone who hasn't chosen a time format, on
   * pages and in emails (docs/i18n.md, "Time format", decision 0095): 24-hour
   * until a staff Admin chooses 12-hour or Automatic (by each reader's language).
   */
  'staff.default_time_format': defineSetting(defaultTimeFormatSchema, FIRST_DEFAULT_TIME_FORMAT),
  /**
   * What request numbers are shown with ("AD" in "AD-142"), changeable on the
   * Requests tab of Settings. A request's number doesn't change with it, but its address
   * does (`/requests/AD-142`), and one with an earlier prefix stops working (decision 0085).
   */
  'requests.prefix': defineSetting(requestPrefixSchema, DEFAULT_REQUEST_PREFIX as string),
  /**
   * The type a request raised by email gets (decision 0075), a type's key,
   * set on the Requests tab of Settings: `null` until one is chosen, and the
   * first type in the list is given while it's `null`, or once the chosen
   * one is archived (`emailRequestType`).
   */
  'requests.email_type': defineSetting(requestTypeSchema.nullable(), null as string | null),
  /**
   * The staff's business hours and working days (decision 0061), set on the
   * SLAs tab of Settings: SLA times counted in business hours count only
   * these hours of these days, and those counted on working days these days
   * whole, both in the default time zone and without closed days. 09:00 to
   * 17:00, Monday to Friday, until a staff Admin sets others.
   */
  'slas.business_hours': defineSetting(businessHoursSchema, DEFAULT_BUSINESS_HOURS),
  /**
   * Whether the staff log time on requests and keep companies' reserved hours
   * (decision 0066), "Log time on requests" on the Requests tab of
   * Settings: off until a staff Admin turns it on. Off, nothing about time
   * shows and nothing about it can change, and what's stored stays.
   */
  'hours.enabled': defineSetting(z.boolean(), false),
  /**
   * Whether companies rate the requests that are done (decision 0079),
   * Ratings on the Requests tab of Settings:
   * off until a staff Admin turns it on. Off, no rating shows or can be
   * given, and what's stored stays.
   */
  'ratings.enabled': defineSetting(z.boolean(), false),
  /**
   * Whether people's own tools may use the API with access tokens (decision
   * 0081), API on the Integrations tab of Settings: off
   * until a staff Admin turns it on. Off, every token is refused and none can
   * be made, and the tokens stay.
   */
  'api.enabled': defineSetting(z.boolean(), false),
  /**
   * Whether the staff run projects (decision 0088), whose tasks they and the
   * companies given access work on together: Projects on the General tab of
   * Settings, off until a staff Admin turns it on. Off, no project shows and
   * nothing about one can change, and what's stored stays.
   */
  'projects.enabled': defineSetting(z.boolean(), false),
  /**
   * The minutes logged time is rounded up to (`TIME_ROUNDINGS`), set on the
   * Requests tab of Settings: to the minute until a staff Admin chooses
   * another. Each entry keeps the rounding it was logged with.
   */
  'hours.rounding': defineSetting(timeRoundingSchema, DEFAULT_TIME_ROUNDING),
  /**
   * What a company's reserved hours are low below, in minutes (decision
   * 0068), set on the Requests tab of Settings: one limit for every company,
   * 2 hours until a staff Admin sets another. Below it, its balance says
   * "Low".
   */
  'hours.low_minutes': defineSetting(lowMinutesSchema, DEFAULT_LOW_MINUTES),
  /**
   * Whether the email that a company's reserved hours are running low goes
   * out, set in Time and reserved hours on the Requests tab of
   * Settings, like the three after it: on until a staff Admin turns it off.
   */
  'hours.email_low': defineSetting(z.boolean(), true),
  /** Whether the email that a company's reserved hours are used up goes out. */
  'hours.email_used_up': defineSetting(z.boolean(), true),
  /** Whether the email that a bundle of reserved hours is about to expire goes out. */
  'hours.email_expiring': defineSetting(z.boolean(), true),
  /** Whether the email that reserved hours were added goes out. */
  'hours.email_added': defineSetting(z.boolean(), true),
  /**
   * The brand colours (decision 0049), set on the General tab of Settings
   * and worked out into the palette every page and email uses
   * (`src/lib/branding`). `null` is the theme's own: the accent is the main
   * actions, links and focus rings (teal and green), the dark accent the
   * accent in dark mode only (with or without an accent), and the tint the
   * colour whose hue the greys take (navy).
   */
  'brand.accent': defineSetting(brandColourSchema.nullable(), null),
  /** The accent in dark mode; `null` works it out from `brand.accent`. */
  'brand.accent_dark': defineSetting(brandColourSchema.nullable(), null),
  /** The colour whose hue the greys take; `null` keeps the theme's navy. */
  'brand.tint': defineSetting(brandColourSchema.nullable(), null),
  /**
   * The one mode every page shows (decision 0053), set on the General tab
   * of Settings; `null` offers both, each person choosing their own.
   */
  'brand.forced_theme': defineSetting(forcedThemeSchema.nullable(), null),
  /**
   * The highest number a request has: raising a request adds one to it in its
   * transaction (`incrementSetting`), so two requests never share a number and
   * a refused one uses none up. A setting instead of a sequence: IDs and
   * defaults never come from sequences here.
   */
  'requests.last_number': defineSetting(z.int().min(0), 0),
  /**
   * When the last tick of the background jobs started, from any source, so
   * staff are warned when the ticks stop (docs/jobs.md). `null` before the
   * first.
   */
  'jobs.last_tick': defineSetting(momentSchema, null),
  /**
   * When the first-run setup was done: while it's `null`, Adiutor isn't set
   * up and only setup may run (`isSetUp` in `src/server/setup/`). Written
   * once, by setup (`addSetting`).
   */
  'setup.completed_at': defineSetting(momentSchema, null),
  /**
   * How far the guided setup is (decision 0097): which stored steps are
   * done or skipped, and when it was finished. Started by setup when it
   * makes the first Admin's account; `null` on an installation set up before
   * there was a guide, which is never sent to it.
   */
  'setup.guide': defineSetting(setupGuideSchema, null as SetupGuide | null),
  /**
   * Where attached files are kept, chosen on the Requests tab of Settings
   * (decision 0044), with its secrets encrypted (`sealStorage`). The server's
   * environment wins over it when it chooses a storage (`ATTACHMENTS_STORAGE`).
   * `null` until a staff Admin chooses one.
   */
  'attachments.storage': defineSetting(storedStorageSchema, null as StorageConfig | null),
  /**
   * The largest file anyone may attach, in megabytes, unless the server's
   * environment chooses it (`ATTACHMENTS_MAX_FILE_MB`). On Vercel the
   * services refuse more than 4 whatever is saved.
   */
  'attachments.max_file_mb': defineSetting(maxFileMbSchema(MAX_FILE_MB), DEFAULT_MAX_FILE_MB),
  /**
   * Whether people can attach files (Attaching files on the
   * Requests tab of Settings): off until a staff Admin turns it on, and
   * it counts only while a storage is chosen. Off, files already attached
   * stay downloadable.
   */
  'attachments.enabled': defineSetting(z.boolean(), false),
  /**
   * The mail server emails go out through, and their sender, chosen on the
   * General tab of Settings, with its password encrypted (`sealSecret`). The
   * server's environment wins over it: `SMTP_URL` for the server, and
   * `EMAIL_FROM` for the sender. `null` until a staff Admin saves one.
   */
  'email.smtp': defineSetting(storedSmtpSchema, null as SmtpConfig | null),
  /**
   * The mailbox emailed replies are read from, and the address they go to,
   * chosen as Incoming mail on the General tab of Settings, with
   * its password encrypted (`sealSecret`). The server's environment wins over
   * it (`IMAP_URL` with `EMAIL_REPLY_ADDRESS`). `null` while there's none:
   * emails about requests then have no reply address.
   */
  'email.imap': defineSetting(storedImapSchema, null as ImapConfig | null),
  /**
   * The credentials people sign in with GitHub through (decision 0096),
   * chosen on the General tab of Settings, with the client secret encrypted
   * (`sealSecret`). The server's environment wins over it
   * (`GITHUB_CLIENT_ID` with `GITHUB_CLIENT_SECRET`). `null` while it's off;
   * read only through `src/server/auth/providers.ts`.
   */
  'sign_in.github': defineSetting(storedSignInProviderSchema, null as ProviderCredentials | null),
  /** The same for Google (`GOOGLE_CLIENT_ID` with `GOOGLE_CLIENT_SECRET`). */
  'sign_in.google': defineSetting(storedSignInProviderSchema, null as ProviderCredentials | null),
  /**
   * The same for Microsoft (`MICROSOFT_CLIENT_ID` with
   * `MICROSOFT_CLIENT_SECRET`), with the directory its app belongs to and
   * whether only that one's accounts may sign in (decision 0105).
   */
  'sign_in.microsoft': defineSetting(
    storedDirectoryProviderSchema,
    null as ProviderCredentials | null,
  ),
} as const;

/** The key of a setting, e.g. `staff.name`. */
export type SettingKey = keyof typeof SETTINGS;

/** A setting's definition. */
type Definition<K extends SettingKey> = (typeof SETTINGS)[K];

/** A value that may be written to a setting: what its schema gives (never its fallback `null`). */
export type SettingInput<K extends SettingKey> = z.output<Definition<K>['schema']>;

/** A setting's value as it's read: what its schema gave, or its fallback. */
export type SettingValue<K extends SettingKey> = SettingInput<K> | Definition<K>['fallback'];

/** Every setting's value as it's read. */
export type SettingValues = { [K in SettingKey]: SettingValue<K> };

/** A change to some settings: the values to write, by key. */
export type SettingChange = { [K in SettingKey]?: SettingInput<K> };

/** The settings that count, whose value is a number that only grows (`incrementSetting`). */
export type CounterKey = {
  [K in SettingKey]: SettingInput<K> extends number ? K : never;
}[SettingKey];

/** Every setting's key, in the order of {@link SETTINGS}. */
export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];

/**
 * A setting's definition, typed by its key. TypeScript can't follow a key
 * through `SETTINGS[key]` to its own schema and fallback, so this says it.
 *
 * @param key - The setting.
 * @returns Its schema and fallback.
 */
function definitionOf<K extends SettingKey>(
  key: K,
): { schema: z.ZodType<SettingInput<K>>; fallback: SettingValue<K> } {
  return SETTINGS[key] as unknown as {
    schema: z.ZodType<SettingInput<K>>;
    fallback: SettingValue<K>;
  };
}

/**
 * Checks a value for a setting.
 *
 * @param key - The setting.
 * @param value - The value to write.
 * @returns The value as it's stored (e.g. a prefix in capitals).
 * @throws {ZodError} When the setting's schema refuses it.
 */
export function settingValue<K extends SettingKey>(key: K, value: unknown): SettingInput<K> {
  return definitionOf(key).schema.parse(value);
}

/**
 * Reads a setting's stored value.
 *
 * @param key - The setting.
 * @param stored - Its row's value, or `undefined` when it has no row.
 * @returns The value, or the setting's fallback when there's no row or its schema refuses it.
 */
export function storedSettingValue<K extends SettingKey>(key: K, stored: unknown): SettingValue<K> {
  const { schema, fallback } = definitionOf(key);
  if (stored === undefined) {
    return fallback;
  }
  const parsed = schema.safeParse(stored);
  return parsed.success ? parsed.data : fallback;
}

/** A check that compares settings with each other, made whenever one of them is written. */
export interface SettingCheck {
  /** The settings it compares. */
  keys: readonly SettingKey[];
  /** Whether the settings' values (as they'd be after the change) hold together. */
  holds: (values: SettingValues) => boolean;
  /** What's wrong when they don't, for the error: a mistake in the code, never shown to anyone. */
  problem: string;
}

/**
 * The checks between settings, made in the transaction that writes them
 * (`writeSettings`), since no database constraint spans the settings' rows. Each setting's own rules (a known language, at least one
 * offered) are in its schema.
 */
export const SETTING_CHECKS: readonly SettingCheck[] = [
  {
    keys: ['staff.default_locale', 'staff.offered_locales'],
    /**
     * Whether the default language is offered (or there's none yet, before setup).
     *
     * @param values - The settings as they'd be after the change.
     * @returns Whether it holds.
     */
    holds: (values) => {
      const defaultLocale = values['staff.default_locale'];
      return defaultLocale === null || values['staff.offered_locales'].includes(defaultLocale);
    },
    problem: 'the default language must be one of the languages offered',
  },
];
