/**
 * @file Logging time on a request (decision 0066): the staff who work on
 * requests log the time they worked on one with Log time, and staff Admins
 * and Managers log it for a colleague too. Each entry is rounded up as
 * Settings says when it's logged, keeps the time as typed, and says whether
 * it counts; an internal request's time never does. Logging is a change to
 * the request like any other (`changeRequest`), so it's refused in a
 * deactivated company, and allowed while a staff member is signed in as the
 * actor, as their own work (decision 0028). It leaves a `time` entry in the
 * history, which only the staff see, emails nobody and doesn't move the
 * request's last activity; the entry as it was logged is its first version.
 */
import type { DatabaseTransaction } from '@/db';
import { requestEntry, requestTime, requestTimeVersion } from '@/db/schema';
import { getStaffPermissionsInCompanies } from '@/lib/authz/permissions';
import { minutesFromFields, todayIn } from '@/lib/calendar';
import { firstRow } from '@/lib/defined';
import { roundUpMinutes, TIME_EARLIEST_DAY, TIME_MAX_HOURS, TIME_MAX_MINUTES } from '@/lib/hours';
import { mayBeAssigned, mayLogTimeForOthers, type TimeChange } from '@/lib/requests';
import { idSchema, timeDaySchema, timeDescriptionSchema } from '@/lib/validation';

import type { LockedUser } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { forbiddenError, ServiceError } from '../errors';
import { assertHoursOn, readHoursSettings } from '../hours';
import { readSettings } from '../settings';
import { signedInAsWork } from '../signed-in-as';
import { assertChangeLimit, CHANGE_MOMENT, changeRequest, requestToChange } from './change';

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
 * Adds a `time` entry to a request's history, and the version of the logged
 * time it leaves.
 *
 * @param tx - The change's transaction.
 * @param change - The change.
 * @param change.requestId - The request.
 * @param change.actor - Who made it (a staff member signed in as them is recorded too).
 * @param change.kind - What happened to the time.
 * @param version - The time as it is after the change, with its version.
 * @returns The entry's ID.
 */
async function recordTimeChange(
  tx: DatabaseTransaction,
  change: { requestId: string; actor: Actor; kind: TimeChange },
  version: Omit<typeof requestTimeVersion.$inferInsert, 'id' | 'entryId' | 'createdAt'>,
): Promise<string> {
  const entry = firstRow(
    await tx
      .insert(requestEntry)
      .values({
        requestId: change.requestId,
        kind: 'time',
        authorId: change.actor.id,
        authorSide: 'staff',
        ...signedInAsWork(change.actor),
        toValue: change.kind,
        createdAt: CHANGE_MOMENT,
      })
      .returning({ id: requestEntry.id }),
    'the time entry',
  );
  await tx
    .insert(requestTimeVersion)
    .values({ ...version, entryId: entry.id, createdAt: CHANGE_MOMENT });
  return entry.id;
}

/**
 * Logs time worked on a request. The day must have passed or be today in
 * Adiutor's default time zone (and be in 2000 or later), the time between a
 * minute and a day, and what was done one line of text. It's rounded up as
 * the `hours.rounding` setting says by then, and keeps the time as typed
 * and the rounding it got. Time on an internal request never counts.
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
      const [hours, { 'staff.default_time_zone': timeZone }] = await Promise.all([
        readHoursSettings(tx),
        readSettings(tx, ['staff.default_time_zone']),
      ]);
      assertHoursOn(hours);
      if (day < TIME_EARLIEST_DAY || day > todayIn(timeZone)) {
        throw new ServiceError('invalid', 'errors.time.day');
      }
      if (forSomeoneElse) {
        // The right to log for someone else comes from the staff role alone, as locked by now.
        const self = users.get(actor.id);
        if (!self || !mayLogTimeForOthers(getStaffPermissionsInCompanies(self))) {
          throw forbiddenError();
        }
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
        // An internal request's time never counts: no company pays for it.
        counts: locked.companyId !== null && input.counts,
        shown: false,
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
        { requestId: locked.id, actor, kind: 'logged' },
        { timeId: logged.id, version: logged.version, ...values },
      );
      return { id: logged.id };
    },
    { alsoLock: forSomeoneElse ? [worker] : [] },
  );
}
