/**
 * @file Logging time on a request, and correcting or removing it (decision
 * 0066): the staff who work on requests log the time they worked on one with
 * Log time and correct or remove their own, and staff Admins and Managers do
 * the same for a colleague's. Each entry is rounded up as Settings says when
 * it's logged (a correction keeps that rounding), keeps the time as typed,
 * and says whether it counts; an internal request's time never does. Time
 * that doesn't count can be shown to the company all the same (decision
 * 0069); time that counts always is, once the company has reserved hours. Each
 * of these is a change to the request like any other (`changeRequest`), so
 * it's refused in a deactivated company, and allowed while a staff member is
 * signed in as the actor, as their own work (decision 0028). Each leaves a
 * `time` entry in the history, which only the staff see, emails nobody and
 * doesn't move the request's last activity, and the entry as the change left
 * it as a version (`request_time_version`). A removed entry keeps its row.
 * Webhooks that chose logged time hear of each change (decision 0046).
 */
import { and, eq } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { requestEntry, requestTime, requestTimeVersion } from '@/db/schema';
import { getStaffPermissionsInCompanies } from '@/lib/authz/permissions';
import { minutesFromFields, todayIn } from '@/lib/calendar';
import { firstRow } from '@/lib/defined';
import {
  isTimeRounding,
  roundUpMinutes,
  TIME_EARLIEST_DAY,
  TIME_MAX_HOURS,
  TIME_MAX_MINUTES,
} from '@/lib/hours';
import {
  KEEP_TIME_WORKER,
  mayBeAssigned,
  mayChangeTime,
  mayLogTimeForOthers,
  type TimeChange,
  type EntryVia,
} from '@/lib/requests';
import { idSchema, timeDaySchema, timeDescriptionSchema } from '@/lib/validation';

import type { LockedUser } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { forbiddenError, notFoundError, parseId, ServiceError } from '../errors';
import { assertHoursOn, readHoursSettings } from '../hours';
import { readSettings } from '../settings';
import { signedInAsWork } from '../signed-in-as';
import { assertChangeLimit, CHANGE_MOMENT, changeRequest, requestToChange } from './change';
import { tellWebhooks } from './tell-webhooks';

/** The Log time form's fields, as sent. */
export interface LogTimeInput {
  /** The request's number or ID. */
  request: string;
  /** Who worked, by user ID; empty for the actor themselves. */
  worker: string;
  /** The day it was worked, `YYYY-MM-DD`. */
  day: string;
  /** The whole hours, as typed. */
  hours: string;
  /** The minutes, as typed. */
  minutes: string;
  /** What was done. */
  description: string;
  /** Whether it counts; left out for an internal request, where it never does. */
  counts: boolean;
  /**
   * Whether the company sees it although it doesn't count; ignored for time that counts (which it
   * sees anyway) and on an internal request.
   */
  shown: boolean;
}

/** The Change form's fields, as sent: the time as it should be, and which entry and version. */
export interface ChangeTimeInput extends Omit<LogTimeInput, 'worker'> {
  /** The logged time's ID. */
  time: string;
  /** Its version when the form opened: a change made meanwhile refuses this one. */
  version: number;
  /** Who worked, by user ID; empty or {@link KEEP_TIME_WORKER} to keep who it was. */
  worker: string;
}

/** Which logged time to remove, and its version when the page showed it. */
export interface RemoveTimeInput {
  /** The request's number or ID. */
  request: string;
  /** The logged time's ID. */
  time: string;
  /** Its version when the page showed it: a change made meanwhile refuses the removal. */
  version: number;
}

/**
 * Whether someone can be the colleague time is logged for: an active
 * account whose staff role works on requests, as the change locked it.
 *
 * @param person - Their row, as the change's transaction locked it, or `undefined` when gone.
 * @returns Whether time can be logged for them.
 */
function isTimeWorker(person: LockedUser | undefined): boolean {
  return (
    person !== undefined &&
    person.deactivatedAt === null &&
    mayBeAssigned(getStaffPermissionsInCompanies(person))
  );
}

/**
 * Whether time counts, and whether it's shown to the company although it
 * doesn't: an internal request's time never counts and has no company to
 * show it to, and time that counts is shown anyway.
 *
 * @param companyId - The request's company; `null` for an internal request.
 * @param input - The form's fields.
 * @param input.counts - Whether it counts, as ticked.
 * @param input.shown - Whether it's shown to the company, as ticked.
 * @returns What's stored.
 */
function countsAndShown(
  companyId: string | null,
  input: { counts: boolean; shown: boolean },
): { counts: boolean; shown: boolean } {
  const counts = companyId !== null && input.counts;
  return { counts, shown: companyId !== null && !counts && input.shown };
}

/**
 * Reads the time worked from its two fields: at least a minute, at most a
 * day.
 *
 * @param hours - The whole hours, as typed.
 * @param minutes - The minutes, as typed.
 * @returns The time in minutes.
 * @throws {ServiceError} `invalid` with `errors.time.amount` for anything else.
 */
function workedMinutes(hours: string, minutes: string): number {
  const worked = minutesFromFields(hours, minutes, TIME_MAX_HOURS);
  if (worked === null || worked === undefined || worked > TIME_MAX_MINUTES) {
    throw new ServiceError('invalid', 'errors.time.amount');
  }
  return worked;
}

/**
 * Reads the day logged time was worked: today or a day that has passed in
 * Adiutor's default time zone, in 2000 or later.
 *
 * @param day - The day, as the schema read it.
 * @param timeZone - Adiutor's default time zone.
 * @throws {ServiceError} `invalid` with `errors.time.day` for a day to come or too long ago.
 */
function assertWorkedDay(day: string, timeZone: string): void {
  if (day < TIME_EARLIEST_DAY || day > todayIn(timeZone)) {
    throw new ServiceError('invalid', 'errors.time.day');
  }
}

/**
 * Checks, as the actor's row is locked, that their staff role still lets
 * them log time for someone else (`requests:manage-time`).
 *
 * @param self - The actor's row, as the change locked it.
 * @throws {ServiceError} `forbidden` when it doesn't any more.
 */
function assertStillLogsForOthers(self: LockedUser | undefined): void {
  if (!self || !mayLogTimeForOthers(getStaffPermissionsInCompanies(self))) {
    throw forbiddenError();
  }
}

/**
 * Finds logged time on a request, before the change starts: who worked it,
 * so the change can lock them too, and that it's on this request at all.
 *
 * @param ctx - Service context.
 * @param requestId - The request.
 * @param id - The logged time's ID, as given.
 * @returns Its ID and who worked it (`null` once their account is gone).
 * @throws {ServiceError} `not_found` when the request has no such time.
 */
async function findTime(
  ctx: ServiceContext,
  requestId: string,
  id: string,
): Promise<{ id: string; userId: string | null }> {
  const timeId = parseId(id);
  const [found] = await ctx.db
    .select({ userId: requestTime.userId })
    .from(requestTime)
    .where(and(eq(requestTime.id, timeId), eq(requestTime.requestId, requestId)));
  if (!found) {
    throw notFoundError();
  }
  return { id: timeId, userId: found.userId };
}

/**
 * Locks logged time for a change, and refuses the change when it was
 * changed or removed since the page showed it, or since it was found.
 *
 * @param tx - The change's transaction, with the request locked.
 * @param time - The logged time, as it was found.
 * @param time.id - Its ID.
 * @param time.userId - Who worked it when it was found.
 * @param version - Its version when the page showed it.
 * @returns The time as it's stored.
 * @throws {Error} When its rounding is one the database's check refuses (a fault).
 * @throws {ServiceError} `conflict` with `errors.time.changed` when it changed meanwhile.
 */
async function lockTime(
  tx: DatabaseTransaction,
  time: { id: string; userId: string | null },
  version: number,
) {
  const [current] = await tx
    .select({
      userId: requestTime.userId,
      workedOn: requestTime.workedOn,
      minutes: requestTime.minutes,
      rounding: requestTime.rounding,
      roundedMinutes: requestTime.roundedMinutes,
      counts: requestTime.counts,
      shown: requestTime.shown,
      description: requestTime.description,
      version: requestTime.version,
      removedAt: requestTime.removedAt,
    })
    .from(requestTime)
    .where(eq(requestTime.id, time.id))
    .for('update');
  if (
    !current ||
    current.removedAt !== null ||
    current.version !== version ||
    current.userId !== time.userId
  ) {
    throw new ServiceError('conflict', 'errors.time.changed');
  }
  const { rounding } = current;
  // The database's check allows only the known roundings.
  if (!isTimeRounding(rounding)) {
    throw new Error('Logged time has a rounding Adiutor does not know.');
  }
  return { ...current, rounding };
}

/**
 * Adds a `time` entry to a request's history, and the version of the logged
 * time it leaves, and tells the webhooks that chose logged time of it.
 * Nobody is emailed about it.
 *
 * @param tx - The change's transaction.
 * @param change - The change.
 * @param change.request - The request, as the change locked it: its ID and type.
 * @param change.request.id - Its ID.
 * @param change.request.type - Its type's key, for the webhooks that cover it.
 * @param change.actor - Who made it (a staff member signed in as them is recorded too).
 * @param change.kind - What happened to the time.
 * @param change.via - How the change came, when it wasn't made on the request's page (`ENTRY_VIA`).
 * @param version - The time as it is after the change, with its version.
 * @returns The entry's ID.
 */
async function recordTimeChange(
  tx: DatabaseTransaction,
  change: {
    request: { id: string; type: string };
    actor: Actor;
    kind: TimeChange;
    via?: EntryVia | null;
  },
  version: Omit<typeof requestTimeVersion.$inferInsert, 'id' | 'entryId' | 'createdAt'>,
): Promise<string> {
  const entry = firstRow(
    await tx
      .insert(requestEntry)
      .values({
        requestId: change.request.id,
        kind: 'time',
        authorId: change.actor.id,
        authorSide: 'staff',
        ...signedInAsWork(change.actor),
        toValue: change.kind,
        via: change.via ?? null,
        createdAt: CHANGE_MOMENT,
      })
      .returning({ id: requestEntry.id }),
    'the time entry',
  );
  await tx
    .insert(requestTimeVersion)
    .values({ ...version, entryId: entry.id, createdAt: CHANGE_MOMENT });
  // Webhooks are the staff's: those that chose logged time hear of it (decision 0046).
  await tellWebhooks(tx, { requestId: change.request.id, typeKey: change.request.type }, [
    { event: 'time', entryId: entry.id },
  ]);
  return entry.id;
}

/** How a change to logged time came, and what runs with it in its transaction. */
export interface TimeChangeOptions {
  /** How it came, when it wasn't made on the request's page (`ENTRY_VIA`). */
  via?: EntryVia;
  /**
   * Runs in the change's transaction once it's stored, with the logged time's ID: what the
   * change must leave with it (the API's answer to a retried call, decision 0082).
   */
  onStored?: (tx: DatabaseTransaction, stored: { id: string }) => Promise<void>;
}

/**
 * Logs time worked on a request. The day must have passed or be today in
 * Adiutor's default time zone (and be in 2000 or later), the time between a
 * minute and a day, and what was done one line of text. It's rounded up as
 * the `hours.rounding` setting says by then, and keeps the time as typed
 * and the rounding it got. Time on an internal request never counts, and
 * time that doesn't count is shown to the company only when asked.
 *
 * The time is the actor's own, or, for staff Admins and Managers
 * (`requests:manage-time`), a colleague's: someone whose account is active
 * and whose staff role works on requests, locked with the actor
 * (`alsoLock`) and checked as they are by then. The actor's right to log
 * for someone else is checked again as their row is locked too.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:manage` in the request's company.
 * @param input - The form's fields.
 * @param options - How it came, and what runs with it ({@link TimeChangeOptions}).
 * @returns The logged time's ID.
 * @throws {ServiceError} `signed_in_as` when the sign-in as the actor ended meanwhile,
 *   `not_found` when the actor may not see the request, `forbidden` without `requests:manage`
 *   (or without `requests:manage-time` for someone else's time), `invalid` when the company is
 *   deactivated, logging time is turned off (`errors.time.off`), the time isn't one
 *   (`errors.time.amount`), the day is still to come or too long ago (`errors.time.day`) or
 *   the colleague can't have time logged (`errors.time.notWorker`), `rate_limited` when the
 *   actor has changed requests too often (`RATE_LIMITS.requestChangesPerUser`).
 * @throws {ZodError} When the colleague isn't a user ID, the day isn't one, or what was done
 *   isn't one line of 1 to 300 characters.
 */
export async function logTime(
  ctx: ServiceContext,
  actor: Actor,
  input: LogTimeInput,
  options: TimeChangeOptions = {},
): Promise<{ id: string }> {
  const access = await requestToChange(ctx, actor, input.request, 'requests:manage');
  const worker = input.worker === '' ? actor.id : idSchema.parse(input.worker);
  const forSomeoneElse = worker !== actor.id;
  if (forSomeoneElse && !mayLogTimeForOthers(access.permissions)) {
    throw forbiddenError();
  }
  const minutes = workedMinutes(input.hours, input.minutes);
  const day = timeDaySchema.parse(input.day);
  const description = timeDescriptionSchema.parse(input.description);
  await assertChangeLimit(ctx, actor);

  return changeRequest(
    ctx,
    actor,
    access,
    'requests:manage',
    async (tx, locked, users) => {
      // One after the other: the transaction runs one query at a time.
      const hours = await readHoursSettings(tx);
      assertHoursOn(hours);
      const { 'staff.default_time_zone': timeZone } = await readSettings(tx, [
        'staff.default_time_zone',
      ]);
      assertWorkedDay(day, timeZone);
      if (forSomeoneElse) {
        // The right to log for someone else comes from the staff role alone, as locked by now.
        assertStillLogsForOthers(users.get(actor.id));
        if (!isTimeWorker(users.get(worker))) {
          throw new ServiceError('invalid', 'errors.time.notWorker');
        }
      }
      const values = {
        userId: worker,
        workedOn: day,
        minutes,
        rounding: hours.rounding,
        roundedMinutes: roundUpMinutes(minutes, hours.rounding),
        // An internal request's time never counts: it's never taken off a company's hours.
        ...countsAndShown(locked.companyId, input),
        description,
      };
      const logged = firstRow(
        await tx
          .insert(requestTime)
          .values({ requestId: locked.id, ...values, createdAt: CHANGE_MOMENT })
          .returning({ id: requestTime.id, version: requestTime.version }),
        'the logged time',
      );
      await recordTimeChange(
        tx,
        { request: locked, actor, kind: 'logged', via: options.via },
        { timeId: logged.id, version: logged.version, ...values },
      );
      await options.onStored?.(tx, { id: logged.id });
      return { id: logged.id };
    },
    { alsoLock: forSomeoneElse ? [worker] : [] },
  );
}

/**
 * Corrects logged time: who worked it, the day, the time worked, what was
 * done, whether it counts and whether it's shown to the company, with the
 * same rules as logging it (time that comes to count is no longer marked as
 * shown). It keeps
 * the rounding it was logged with (a new rounding is for time logged from
 * then on), and is refused when the time was changed or removed since the
 * form opened. A correction that changes nothing changes nothing, and
 * leaves no entry.
 *
 * Anyone who logs time corrects their own; staff Admins and Managers
 * (`requests:manage-time`) also a colleague's, and may give it to another
 * colleague. A colleague who has left keeps the time they worked, which
 * stays correctable; only a newly chosen colleague must be active and work
 * on requests. The actor and both colleagues are locked with the request
 * (`alsoLock`) and checked as they are by then.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:manage` in the request's company.
 * @param input - The form's fields.
 * @param options - Options.
 * @param options.via - How the correction came, when it wasn't made on the request's page.
 * @returns Whether the time changed.
 * @throws {ServiceError} As {@link logTime}, and `not_found` when the request has no such time,
 *   `forbidden` for someone else's time without `requests:manage-time`, `conflict` when it was
 *   changed or removed meanwhile (`errors.time.changed`).
 * @throws {ZodError} As {@link logTime}.
 */
export async function changeTime(
  ctx: ServiceContext,
  actor: Actor,
  input: ChangeTimeInput,
  options: Pick<TimeChangeOptions, 'via'> = {},
): Promise<{ changed: boolean }> {
  const access = await requestToChange(ctx, actor, input.request, 'requests:manage');
  const found = await findTime(ctx, access.request.id, input.time);
  const worker =
    input.worker === '' || input.worker === KEEP_TIME_WORKER
      ? found.userId
      : idSchema.parse(input.worker);
  const othersTime = found.userId !== actor.id || worker !== actor.id;
  if (!mayChangeTime(access.permissions, !othersTime)) {
    throw forbiddenError();
  }
  const minutes = workedMinutes(input.hours, input.minutes);
  const day = timeDaySchema.parse(input.day);
  const description = timeDescriptionSchema.parse(input.description);
  await assertChangeLimit(ctx, actor);
  const colleagues = [found.userId, worker].filter(
    (id): id is string => id !== null && id !== actor.id,
  );

  return changeRequest(
    ctx,
    actor,
    access,
    'requests:manage',
    async (tx, locked, users) => {
      // One after the other: the transaction runs one query at a time.
      const hours = await readHoursSettings(tx);
      assertHoursOn(hours);
      const { 'staff.default_time_zone': timeZone } = await readSettings(tx, [
        'staff.default_time_zone',
      ]);
      assertWorkedDay(day, timeZone);
      if (othersTime) {
        assertStillLogsForOthers(users.get(actor.id));
      }
      const current = await lockTime(tx, found, input.version);
      // Someone newly given the time must still work on requests; whoever had it keeps it.
      if (worker !== current.userId && (worker === null || !isTimeWorker(users.get(worker)))) {
        throw new ServiceError('invalid', 'errors.time.notWorker');
      }
      const values = {
        userId: worker,
        workedOn: day,
        minutes,
        rounding: current.rounding,
        roundedMinutes: roundUpMinutes(minutes, current.rounding),
        ...countsAndShown(locked.companyId, input),
        description,
      };
      if (
        values.userId === current.userId &&
        values.workedOn === current.workedOn &&
        values.minutes === current.minutes &&
        values.counts === current.counts &&
        values.shown === current.shown &&
        values.description === current.description
      ) {
        return { changed: false };
      }
      const version = current.version + 1;
      await tx
        .update(requestTime)
        .set({ ...values, version })
        .where(eq(requestTime.id, found.id));
      await recordTimeChange(
        tx,
        { request: locked, actor, kind: 'changed', via: options.via },
        { timeId: found.id, version, ...values },
      );
      return { changed: true };
    },
    { alsoLock: [...new Set(colleagues)] },
  );
}

/**
 * Removes logged time: it no longer shows or counts, and its row stays, with
 * a last version that says it was removed. Refused when the time was changed
 * or removed since the page showed it. Anyone who logs time removes their
 * own; staff Admins and Managers (`requests:manage-time`) also a
 * colleague's, checked again as the actor's row is locked.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:manage` in the request's company.
 * @param input - Which time, and its version.
 * @param options - Options.
 * @param options.via - How the removal came, when it wasn't made on the request's page.
 * @throws {ServiceError} `signed_in_as` when the sign-in as the actor ended meanwhile,
 *   `not_found` when the actor may not see the request or it has no such time, `forbidden`
 *   without `requests:manage` (or `requests:manage-time` for someone else's time), `invalid`
 *   when the company is deactivated or logging time is turned off (`errors.time.off`),
 *   `conflict` when it was changed or removed meanwhile (`errors.time.changed`), `rate_limited`
 *   when the actor has changed requests too often.
 */
export async function removeTime(
  ctx: ServiceContext,
  actor: Actor,
  input: RemoveTimeInput,
  options: Pick<TimeChangeOptions, 'via'> = {},
): Promise<void> {
  const access = await requestToChange(ctx, actor, input.request, 'requests:manage');
  const found = await findTime(ctx, access.request.id, input.time);
  const othersTime = found.userId !== actor.id;
  if (!mayChangeTime(access.permissions, !othersTime)) {
    throw forbiddenError();
  }
  await assertChangeLimit(ctx, actor);

  await changeRequest(
    ctx,
    actor,
    access,
    'requests:manage',
    async (tx, locked, users) => {
      assertHoursOn(await readHoursSettings(tx));
      if (othersTime) {
        assertStillLogsForOthers(users.get(actor.id));
      }
      const { version: was, removedAt, ...values } = await lockTime(tx, found, input.version);
      const version = was + 1;
      await tx
        .update(requestTime)
        .set({ removedAt: CHANGE_MOMENT, version })
        .where(eq(requestTime.id, found.id));
      await recordTimeChange(
        tx,
        { request: locked, actor, kind: 'removed', via: options.via },
        { timeId: found.id, version, ...values },
      );
    },
    { alsoLock: found.userId !== null && othersTime ? [found.userId] : [] },
  );
}
