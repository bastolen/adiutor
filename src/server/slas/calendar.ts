/**
 * @file The staff's calendar for SLAs (decision 0061), as staff Admins set
 * it on the Requests tab of Settings: the business hours and working days
 * (the `slas.business_hours` setting), counted in the default time zone, and
 * the closed days that don't count. Every change is in the audit log.
 */
import { eq } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { slaClosedDay } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { type BusinessHours, DEFAULT_BUSINESS_HOURS, type WorkCalendar } from '@/lib/slas';
import { type Paged, resolveTableState, type TableState } from '@/lib/tables/table-state';
import { SLA_CLOSED_DAYS_TABLE, type SlaClosedDaySort } from '@/lib/tables/tables';
import {
  businessHoursFormSchema,
  calendarDaySchema,
  slaClosedDayNameSchema,
} from '@/lib/validation';

import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { isUniqueViolation, notFoundError, parseId, ServiceError } from '../errors';
import { orderTerms, paginate } from '../pagination';
import { queueJob, requestDeadlinesJob } from '../queue';
import { readSettings, writeSettings } from '../settings';
import { assertManagesSlas, assertReadsSlaSettings } from './access';

/** The business hours as Settings shows them, with the zone they're counted in. */
export interface BusinessHoursView extends BusinessHours {
  /** The default time zone, which the business hours, working days and closed days follow. */
  timeZone: string;
}

/** A closed day as Settings lists it. */
export interface ClosedDayView {
  /** Its ID, for removing it. */
  id: string;
  /** The day, `YYYY-MM-DD`. */
  day: string;
  /** What it is, e.g. "Christmas Day". */
  name: string;
}

/** The business hours form's fields, as sent. */
export interface BusinessHoursInput {
  /** The opening time, `HH:MM`. */
  opensAt: string;
  /** The closing time, `HH:MM`. */
  closesAt: string;
  /** The working days' numbers, from Monday (1) to Sunday (7). */
  workingDays: readonly string[];
}

/**
 * Reads the business hours and the zone they're counted in, for Settings.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @returns The business hours.
 * @throws {ServiceError} `forbidden`.
 */
export async function getBusinessHours(
  ctx: ServiceContext,
  actor: Actor,
): Promise<BusinessHoursView> {
  assertReadsSlaSettings(actor);
  const settings = await readSettings(ctx.db, ['slas.business_hours', 'staff.default_time_zone']);
  return { ...settings['slas.business_hours'], timeZone: settings['staff.default_time_zone'] };
}

/**
 * Whether two sets of business hours are the same.
 *
 * @param a - One.
 * @param b - The other.
 * @returns Whether they're equal.
 */
function sameHours(a: BusinessHours, b: BusinessHours): boolean {
  return (
    a.opensAt === b.opensAt &&
    a.closesAt === b.closesAt &&
    a.workingDays.length === b.workingDays.length &&
    a.workingDays.every((day, index) => b.workingDays[index] === day)
  );
}

/**
 * Sets the business hours and working days.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The form's fields.
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `forbidden`.
 * @throws {ZodError} When a time isn't one, the closing time isn't after the opening time, or there's
 *   no working day.
 */
export async function setBusinessHours(
  ctx: ServiceContext,
  actor: Actor,
  input: BusinessHoursInput,
): Promise<{ changed: boolean }> {
  assertManagesSlas(actor);
  const hours = businessHoursFormSchema.parse(input);
  return ctx.db.transaction(async (tx) => {
    // What was stored, read under the setting's lock as it's written, so two saves at once each
    // record what the other left; writing the same hours again changes nothing.
    const written = await writeSettings(tx, { 'slas.business_hours': hours });
    const before = written['slas.business_hours'] ?? DEFAULT_BUSINESS_HOURS;
    if (sameHours(before, hours)) {
      return { changed: false };
    }
    // Every open request with an SLA follows the calendar.
    await queueJob(tx, requestDeadlinesJob, { companyId: null, slaId: null, after: null });
    await recordEvent(
      ctx,
      {
        action: 'sla_business_hours_changed',
        actorUserId: actor.id,
        details: { from: before, to: hours },
      },
      tx,
    );
    return { changed: true };
  });
}

/**
 * Lists the closed days, a page at a time, past ones too: requests raised
 * before a day are still counted without it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param options - The table's state (sort, page, size); missing parts take the table's defaults.
 * @returns One page of closed days.
 * @throws {ServiceError} `forbidden`.
 */
export async function listClosedDays(
  ctx: ServiceContext,
  actor: Actor,
  options: Partial<TableState<SlaClosedDaySort>> = {},
): Promise<Paged<ClosedDayView>> {
  assertReadsSlaSettings(actor);
  const state = resolveTableState(SLA_CLOSED_DAYS_TABLE, options);
  return paginate(
    state,
    () => ctx.db.$count(slaClosedDay),
    (limit, offset) =>
      ctx.db
        .select({ id: slaClosedDay.id, day: slaClosedDay.day, name: slaClosedDay.name })
        .from(slaClosedDay)
        .orderBy(...orderTerms(state.dir, slaClosedDay.day, slaClosedDay.id))
        .limit(limit)
        .offset(offset),
  );
}

/**
 * Adds a closed day.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The day and its name.
 * @param input.day - The day, `YYYY-MM-DD`.
 * @param input.name - What it is.
 * @returns The new closed day's ID.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `invalid` when the day is closed already
 *   (`errors.slas.closedDayTaken`).
 * @throws {ZodError} When the day or the name isn't valid.
 */
export async function addClosedDay(
  ctx: ServiceContext,
  actor: Actor,
  input: { day: string; name: string },
): Promise<{ id: string }> {
  assertManagesSlas(actor);
  const day = calendarDaySchema.parse(input.day);
  const name = slaClosedDayNameSchema.parse(input.name);
  try {
    return await ctx.db.transaction(async (tx) => {
      const { id } = firstRow(
        await tx.insert(slaClosedDay).values({ day, name }).returning({ id: slaClosedDay.id }),
        'the new closed day',
      );
      // Every open request with an SLA follows the calendar.
      await queueJob(tx, requestDeadlinesJob, { companyId: null, slaId: null, after: null });
      await recordEvent(
        ctx,
        { action: 'sla_closed_day_added', actorUserId: actor.id, details: { day, name } },
        tx,
      );
      return { id };
    });
  } catch (error) {
    // The unique index on the day decides it, also for two staff Admins adding one at once.
    if (isUniqueViolation(error)) {
      throw new ServiceError('invalid', 'errors.slas.closedDayTaken');
    }
    throw error;
  }
}

/**
 * Removes a closed day: it counts as a working day again.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The closed day.
 * @param input.closedDay - Its ID.
 * @returns The day and its name, for the confirmation.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` when it isn't there (any more).
 */
export async function removeClosedDay(
  ctx: ServiceContext,
  actor: Actor,
  input: { closedDay: string },
): Promise<{ day: string; name: string }> {
  assertManagesSlas(actor);
  const id = parseId(input.closedDay);
  return ctx.db.transaction(async (tx) => {
    const [removed] = await tx
      .delete(slaClosedDay)
      .where(eq(slaClosedDay.id, id))
      .returning({ day: slaClosedDay.day, name: slaClosedDay.name });
    if (!removed) {
      throw notFoundError();
    }
    // Every open request with an SLA follows the calendar.
    await queueJob(tx, requestDeadlinesJob, { companyId: null, slaId: null, after: null });
    await recordEvent(
      ctx,
      { action: 'sla_closed_day_removed', actorUserId: actor.id, details: removed },
      tx,
    );
    return removed;
  });
}

/**
 * The calendar SLA time is counted with, as it is now: the business hours,
 * the default time zone and every closed day (a short list). For working
 * out deadlines, which anyone's change may need, so it checks no one.
 *
 * @param db - The database, or the change's transaction.
 * @returns The calendar.
 */
export async function loadWorkCalendar(db: DatabaseOrTransaction): Promise<WorkCalendar> {
  const [settings, days] = await Promise.all([
    readSettings(db, ['slas.business_hours', 'staff.default_time_zone']),
    db.select({ day: slaClosedDay.day }).from(slaClosedDay),
  ]);
  return {
    timeZone: settings['staff.default_time_zone'],
    hours: settings['slas.business_hours'],
    closedDays: new Set(days.map(({ day }) => day)),
  };
}
