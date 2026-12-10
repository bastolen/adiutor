/**
 * @file The settings of logged time and reserved hours (decisions 0066 and
 * 0068), as staff Admins set them on the Requests tab of Settings: whether
 * the staff log time at all (`hours.enabled`, off until one turns it on),
 * what logged time is rounded up to (`hours.rounding`) and what a company's
 * reserved hours are low below (`hours.low_minutes`). Every change is in the
 * audit log.
 */
import type { DatabaseOrTransaction } from '@/db';
import { minutesFromFields } from '@/lib/calendar';
import {
  DEFAULT_LOW_MINUTES,
  DEFAULT_TIME_ROUNDING,
  LOW_MAX_HOURS,
  LOW_MAX_MINUTES,
  type TimeRounding,
} from '@/lib/hours';
import { timeRoundingSchema } from '@/lib/validation';

import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { readSettings, writeSettings } from '../settings';

/** The settings of logged time. */
export interface HoursSettings {
  /** Whether the staff log time on requests: off, nothing about time shows or changes. */
  enabled: boolean;
  /** What logged time is rounded up to, in minutes. */
  rounding: TimeRounding;
  /** What a company's reserved hours are low below, in minutes. */
  lowMinutes: number;
}

/** The settings form's fields, as sent. */
export interface HoursSettingsInput {
  /** Whether time is logged. */
  enabled: boolean;
  /** The rounding, as the select sends it (`TIME_ROUNDINGS`). */
  rounding: string;
  /** The low limit's hours, as typed. */
  lowHours: string;
  /** The low limit's minutes, as typed. */
  lowMinutes: string;
}

/**
 * Reads the settings of logged time, for whatever needs them (a request's
 * page, a service that logs time): it checks no one.
 *
 * @param db - The database, or the change's transaction.
 * @returns The settings.
 */
export async function readHoursSettings(db: DatabaseOrTransaction): Promise<HoursSettings> {
  const settings = await readSettings(db, ['hours.enabled', 'hours.rounding', 'hours.low_minutes']);
  return {
    enabled: settings['hours.enabled'],
    rounding: settings['hours.rounding'],
    lowMinutes: settings['hours.low_minutes'],
  };
}

/**
 * Refuses a change to logged time while logging time is turned off: what's
 * stored stays, and nothing about it changes until a staff Admin turns it on
 * again.
 *
 * @param settings - The settings, as {@link readHoursSettings} read them.
 * @throws {ServiceError} `invalid` with `errors.time.off` while it's off.
 */
export function assertHoursOn(settings: HoursSettings): void {
  if (!settings.enabled) {
    throw new ServiceError('invalid', 'errors.time.off');
  }
}

/**
 * Reads the settings of logged time for Settings.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @returns The settings.
 * @throws {ServiceError} `forbidden`.
 */
export async function getHoursSettings(ctx: ServiceContext, actor: Actor): Promise<HoursSettings> {
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  return readHoursSettings(ctx.db);
}

/**
 * Turns logging time on or off, sets what it's rounded up to and what
 * reserved hours are low below. A new rounding is for time logged from now
 * on: each entry keeps the rounding it was logged with.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The form's fields.
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `invalid` for a low limit that isn't 1 minute
 *   to `LOW_MAX_MINUTES` (`errors.hours.lowLimit`).
 * @throws {ZodError} When the rounding isn't one of `TIME_ROUNDINGS`.
 */
export async function setHoursSettings(
  ctx: ServiceContext,
  actor: Actor,
  input: HoursSettingsInput,
): Promise<{ changed: boolean }> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  const lowMinutes = minutesFromFields(input.lowHours, input.lowMinutes, LOW_MAX_HOURS);
  if (lowMinutes === null || lowMinutes === undefined || lowMinutes > LOW_MAX_MINUTES) {
    throw new ServiceError('invalid', 'errors.hours.lowLimit');
  }
  const to: HoursSettings = {
    enabled: input.enabled,
    rounding: timeRoundingSchema.parse(Number(input.rounding)),
    lowMinutes,
  };
  return ctx.db.transaction(async (tx) => {
    // What was stored, read under the settings' locks as they're written, so two saves at once
    // each record what the other left.
    const written = await writeSettings(tx, {
      'hours.enabled': to.enabled,
      'hours.rounding': to.rounding,
      'hours.low_minutes': to.lowMinutes,
    });
    const from: HoursSettings = {
      enabled: written['hours.enabled'] ?? false,
      rounding: written['hours.rounding'] ?? DEFAULT_TIME_ROUNDING,
      lowMinutes: written['hours.low_minutes'] ?? DEFAULT_LOW_MINUTES,
    };
    if (
      from.enabled === to.enabled &&
      from.rounding === to.rounding &&
      from.lowMinutes === to.lowMinutes
    ) {
      return { changed: false };
    }
    await recordEvent(
      ctx,
      { action: 'hours_settings_changed', actorUserId: actor.id, details: { from, to } },
      tx,
    );
    return { changed: true };
  });
}
