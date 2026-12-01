/**
 * @file SLAs as staff Admins manage them on the Requests tab of Settings
 * (decision 0061): listing them with their times, adding one or editing one
 * (its name and its times per request type, in one dialog and one save), and
 * archiving and restoring it. An SLA is never deleted. Every change but a
 * refused one is in the audit log.
 */
import { and, asc, eq, inArray, isNotNull, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { companySla, requestType, sla, slaTarget } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { SLA_TIMES_MAX_TYPES } from '@/lib/input-rules';
import { SLA_MAX_HOURS, type SlaCounting } from '@/lib/slas';
import { requestTypeSchema, slaCountingSchema, slaNameSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { isUniqueViolation, notFoundError, parseId, ServiceError } from '../errors';
import { queueJob, requestDeadlinesJob } from '../queue';
import { assertManagesSlas, assertReadsSlaSettings } from './access';

/** What an SLA promises for one request type. */
export interface SlaTarget {
  /** The request type's key. */
  type: string;
  /** How its times are counted. */
  counting: SlaCounting;
  /** The time to the staff's first response, in counted minutes, or `null` for none. */
  responseMinutes: number | null;
  /** The time to resolution, in counted minutes, or `null` for none. */
  resolutionMinutes: number | null;
}

/** An SLA as Settings lists and edits it. */
export interface SlaView {
  /** Its ID, which its dialog sends. */
  id: string;
  /** Its name. */
  name: string;
  /** Whether it's archived: it can't be given to another company, and its times stay as they are. */
  archived: boolean;
  /** What it promises, per request type that has a time; a type without one isn't listed. */
  targets: SlaTarget[];
  /** How many companies have it. */
  companies: number;
}

/**
 * What the SLA dialog sends for one request type: how its times are counted
 * and each time's hours and minutes, as typed. Both of a time's fields left
 * empty mean no time.
 */
export interface SlaTimesInput {
  /** The request type's key. */
  type: string;
  /** How its times are counted (`SLA_COUNTINGS`). */
  counting: string;
  /** The response time's whole hours. */
  responseHours: string;
  /** The response time's minutes. */
  responseMinutes: string;
  /** The resolution time's whole hours. */
  resolutionHours: string;
  /** The resolution time's minutes. */
  resolutionMinutes: string;
}

/** What the SLA dialog sends: the name and the times of the types it shows. */
export interface SlaInput {
  /** The SLA's name, unique in any capitals. */
  name: string;
  /**
   * Each type's counting and times, as typed. Types it doesn't send keep what
   * they have (an archived SLA's dialog sends none, its times being read-only).
   */
  times: readonly SlaTimesInput[];
}

/** What an SLA promises for a type, without the type: `null` for nothing. */
type Promised = Omit<SlaTarget, 'type'> | null;

/** A change to what an SLA promises for one type. */
interface TimesChange {
  /** The type's key. */
  type: string;
  /** What it promised. */
  from: Promised;
  /** What it promises now. */
  to: Promised;
}

/**
 * Lists every SLA with its times and how many companies have it: the ones
 * that can be given first, each group by name. SLAs are a short list, so all
 * their times come along, for their dialogs.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @returns The SLAs.
 * @throws {ServiceError} `forbidden`.
 */
export async function listSlas(ctx: ServiceContext, actor: Actor): Promise<SlaView[]> {
  assertReadsSlaSettings(actor);
  const [rows, targets, given] = await Promise.all([
    ctx.db
      .select({ id: sla.id, name: sla.name, archivedAt: sla.archivedAt })
      .from(sla)
      .orderBy(isNotNull(sla.archivedAt), asc(sql`lower(${sla.name})`), asc(sla.id)),
    ctx.db
      .select({
        slaId: slaTarget.slaId,
        type: slaTarget.requestTypeKey,
        counting: slaTarget.counting,
        responseMinutes: slaTarget.responseMinutes,
        resolutionMinutes: slaTarget.resolutionMinutes,
      })
      .from(slaTarget),
    ctx.db
      .select({ slaId: companySla.slaId, companies: sql<number>`count(*)::int` })
      .from(companySla)
      .groupBy(companySla.slaId),
  ]);
  const companiesOf = new Map(given.map(({ slaId, companies }) => [slaId, companies]));
  return rows.map(({ id, name, archivedAt }) => ({
    id,
    name,
    archived: archivedAt !== null,
    targets: targets
      .filter(({ slaId }) => slaId === id)
      .map(({ type, counting, responseMinutes, resolutionMinutes }) => ({
        type,
        counting,
        responseMinutes,
        resolutionMinutes,
      })),
    companies: companiesOf.get(id) ?? 0,
  }));
}

/**
 * Runs a change that stores an SLA's name, telling a name another SLA has
 * already (in any capitals) apart from other failures. The unique index
 * decides it, so two staff Admins choosing one name at once can't both get it.
 *
 * @param change - The change, a whole transaction.
 * @returns What the change returns.
 * @throws {ServiceError} `invalid` when the name is taken (`errors.slas.nameTaken`).
 */
async function refusingTakenName<T>(change: () => Promise<T>): Promise<T> {
  try {
    return await change();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ServiceError('invalid', 'errors.slas.nameTaken');
    }
    throw error;
  }
}

/** Whole hours as a field sends them: one to three digits. */
const HOURS = /^\d{1,3}$/;

/** Minutes as a field sends them: one or two digits. */
const MINUTES = /^\d{1,2}$/;

/**
 * Reads one time from its two fields. Both empty is no time; one empty
 * counts as nothing (2 hours and no minutes is 2 hours).
 *
 * @param hours - The hours as typed.
 * @param minutes - The minutes as typed.
 * @returns The time in minutes, `null` for none, or `undefined` when it isn't a time: hours from 0
 *   to 999 and minutes from 0 to 59, at least a minute in all.
 */
function minutesOf(hours: string, minutes: string): number | null | undefined {
  const [h, m] = [hours.trim(), minutes.trim()];
  if (h === '' && m === '') {
    return null;
  }
  if ((h !== '' && !HOURS.test(h)) || (m !== '' && !MINUTES.test(m))) {
    return undefined;
  }
  const [wholeHours, rest] = [Number(h || '0'), Number(m || '0')];
  if (wholeHours > SLA_MAX_HOURS || rest > 59 || wholeHours * 60 + rest < 1) {
    return undefined;
  }
  return wholeHours * 60 + rest;
}

/**
 * Reads the input before any query: the name, and each type's key and
 * counting, once per type.
 *
 * @param input - What the dialog sent.
 * @returns The name, and each type's fields by its key.
 * @throws {ServiceError} `invalid` for more types than any list has (`validation.checkInput`).
 * @throws {ZodError} When the name, a type's key or a counting isn't valid.
 */
function parseInput(input: SlaInput) {
  // The dialog sends the types there are; a few hundred would be far more than any list of types.
  if (input.times.length > SLA_TIMES_MAX_TYPES) {
    throw new ServiceError('invalid', 'validation.checkInput');
  }
  return {
    name: slaNameSchema.parse(input.name),
    sent: new Map(
      input.times.map((times) => [
        requestTypeSchema.parse(times.type),
        { ...times, counting: slaCountingSchema.parse(times.counting) },
      ]),
    ),
  };
}

/**
 * Loads an SLA's times per request type.
 *
 * @param tx - The change's transaction.
 * @param id - The SLA's ID.
 * @returns Its times, by type key.
 */
async function targetsOf(tx: DatabaseTransaction, id: string): Promise<Map<string, Promised>> {
  const rows = await tx
    .select({
      type: slaTarget.requestTypeKey,
      counting: slaTarget.counting,
      responseMinutes: slaTarget.responseMinutes,
      resolutionMinutes: slaTarget.resolutionMinutes,
    })
    .from(slaTarget)
    .where(eq(slaTarget.slaId, id));
  return new Map(rows.map(({ type, ...promised }) => [type, promised]));
}

/**
 * Whether two promises for a type are the same.
 *
 * @param a - One.
 * @param b - The other.
 * @returns Whether they're equal.
 */
function samePromise(a: Promised, b: Promised): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return (
    a.counting === b.counting &&
    a.responseMinutes === b.responseMinutes &&
    a.resolutionMinutes === b.resolutionMinutes
  );
}

/**
 * Works out what the sent times change: each type's times are read (a time
 * that isn't one is refused, naming the type and the time), the types must
 * exist, and an archived type keeps or loses the times it has but gets none
 * it hasn't (the dialog shows it only while it has some), like a request
 * that can't be given an archived type.
 *
 * @param tx - The change's transaction.
 * @param sent - Each type's fields, by its key.
 * @param current - What the SLA promises now, by type key (nothing for a new SLA).
 * @returns The changes, one per type whose times differ.
 * @throws {ServiceError} `not_found` for a type that isn't there, `invalid` for a time that isn't one
 *   (`errors.slas.time`) or new times for an archived type (`errors.requestTypes.unavailable`).
 */
async function timesChanges(
  tx: DatabaseTransaction,
  sent: ReturnType<typeof parseInput>['sent'],
  current: ReadonlyMap<string, Promised>,
): Promise<TimesChange[]> {
  const keys = [...sent.keys()];
  if (keys.length === 0) {
    return [];
  }
  const types = await tx
    .select({ key: requestType.key, name: requestType.name, archivedAt: requestType.archivedAt })
    .from(requestType)
    .where(inArray(requestType.key, keys));
  const byKey = new Map(types.map((type) => [type.key, type]));
  if (byKey.size !== keys.length) {
    throw notFoundError();
  }
  return [...sent].flatMap(([type, times]) => {
    /**
     * Reads one of the type's times, refusing one that isn't a time.
     *
     * @param kind - Which time.
     * @param hours - Its hours as typed.
     * @param minutes - Its minutes as typed.
     * @returns The time in minutes, or `null` for none.
     */
    const timeOf = (kind: 'response' | 'resolution', hours: string, minutes: string) => {
      const time = minutesOf(hours, minutes);
      if (time === undefined) {
        throw new ServiceError('invalid', 'errors.slas.time', {
          type: byKey.get(type)?.name ?? type,
          time: kind,
        });
      }
      return time;
    };
    const responseMinutes = timeOf('response', times.responseHours, times.responseMinutes);
    const resolutionMinutes = timeOf('resolution', times.resolutionHours, times.resolutionMinutes);
    const to: Promised =
      responseMinutes === null && resolutionMinutes === null
        ? null
        : { counting: times.counting, responseMinutes, resolutionMinutes };
    const from = current.get(type) ?? null;
    if (to !== null && from === null && byKey.get(type)?.archivedAt) {
      throw new ServiceError('invalid', 'errors.requestTypes.unavailable');
    }
    return samePromise(from, to) ? [] : [{ type, from, to }];
  });
}

/**
 * Stores changes to an SLA's times: a type without times loses its row, the
 * others are added or replaced.
 *
 * @param tx - The change's transaction.
 * @param id - The SLA's ID.
 * @param changes - The changes.
 */
async function writeTimes(
  tx: DatabaseTransaction,
  id: string,
  changes: readonly TimesChange[],
): Promise<void> {
  const removed = changes.filter(({ to }) => to === null).map(({ type }) => type);
  if (removed.length > 0) {
    await tx
      .delete(slaTarget)
      .where(and(eq(slaTarget.slaId, id), inArray(slaTarget.requestTypeKey, removed)));
  }
  const kept = changes.flatMap(({ type, to }) =>
    to === null ? [] : [{ slaId: id, requestTypeKey: type, ...to }],
  );
  if (kept.length > 0) {
    await tx
      .insert(slaTarget)
      .values(kept)
      .onConflictDoUpdate({
        target: [slaTarget.slaId, slaTarget.requestTypeKey],
        set: {
          counting: sql`excluded.counting`,
          responseMinutes: sql`excluded.response_minutes`,
          resolutionMinutes: sql`excluded.resolution_minutes`,
        },
      });
  }
}

/**
 * The changes to times, by type, as the audit log keeps them.
 *
 * @param changes - The changes.
 * @param side - What it was, or what it became.
 * @returns Each type's promise, by its key.
 */
function auditTimes(changes: readonly TimesChange[], side: 'from' | 'to') {
  return Object.fromEntries(changes.map((change) => [change.type, change[side]]));
}

/**
 * Adds an SLA with its name and its times per request type.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - Its name and its times.
 * @returns The new SLA's ID.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` (a type), `invalid` when the name is
 *   taken (`errors.slas.nameTaken`), a time isn't one (`errors.slas.time`), an archived type is
 *   given times (`errors.requestTypes.unavailable`) or too many types are sent.
 * @throws {ZodError} When the name, a type's key or a counting isn't valid.
 */
export async function addSla(
  ctx: ServiceContext,
  actor: Actor,
  input: SlaInput,
): Promise<{ id: string }> {
  assertManagesSlas(actor);
  const { name, sent } = parseInput(input);
  return refusingTakenName(() =>
    ctx.db.transaction(async (tx) => {
      const { id } = firstRow(
        await tx.insert(sla).values({ name }).returning({ id: sla.id }),
        'the new SLA',
      );
      const changes = await timesChanges(tx, sent, new Map());
      await writeTimes(tx, id, changes);
      await recordEvent(
        ctx,
        {
          action: 'sla_added',
          actorUserId: actor.id,
          details: { sla: id, name, times: auditTimes(changes, 'to') },
        },
        tx,
      );
      return { id };
    }),
  );
}

/**
 * Edits an SLA: its name and its times for the types the dialog sends. An
 * archived SLA can still be renamed, since the companies that have it read
 * its name, but its times can't change: those companies keep them as they
 * were, until it's restored.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The SLA, its name and its times.
 * @param input.sla - Its ID.
 * @returns Whether anything changed, and its name as it is now.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` (the SLA or a type), `invalid` when
 *   the name is taken (`errors.slas.nameTaken`), an archived SLA's times would change
 *   (`errors.slas.archived`), a time isn't one (`errors.slas.time`), an archived type is given
 *   times (`errors.requestTypes.unavailable`) or too many types are sent.
 * @throws {ZodError} When the name, a type's key or a counting isn't valid.
 */
export async function updateSla(
  ctx: ServiceContext,
  actor: Actor,
  input: SlaInput & { sla: string },
): Promise<{ changed: boolean; name: string }> {
  assertManagesSlas(actor);
  const id = parseId(input.sla);
  const { name, sent } = parseInput(input);
  return refusingTakenName(() =>
    ctx.db.transaction(async (tx) => {
      const [found] = await tx
        .select({ name: sla.name, archivedAt: sla.archivedAt })
        .from(sla)
        .where(eq(sla.id, id))
        .for('update');
      if (!found) {
        throw notFoundError();
      }
      const changes = await timesChanges(tx, sent, await targetsOf(tx, id));
      if (changes.length > 0 && found.archivedAt !== null) {
        throw new ServiceError('invalid', 'errors.slas.archived');
      }
      const renamed = found.name !== name;
      if (!renamed && changes.length === 0) {
        return { changed: false, name };
      }
      await tx
        .update(sla)
        .set({ name, updatedAt: sql`now()` })
        .where(eq(sla.id, id));
      await writeTimes(tx, id, changes);
      // The open requests of the companies that have it follow new times.
      if (changes.length > 0) {
        await queueJob(tx, requestDeadlinesJob, { companyId: null, slaId: id, after: null });
      }
      await recordEvent(
        ctx,
        {
          action: 'sla_changed',
          actorUserId: actor.id,
          details: {
            sla: id,
            name,
            from: {
              ...(renamed ? { name: found.name } : {}),
              ...(changes.length > 0 ? { times: auditTimes(changes, 'from') } : {}),
            },
            to: {
              ...(renamed ? { name } : {}),
              ...(changes.length > 0 ? { times: auditTimes(changes, 'to') } : {}),
            },
          },
        },
        tx,
      );
      return { changed: true, name };
    }),
  );
}

/**
 * Sets whether an SLA is archived.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param ref - The SLA's ID, as the form sent it.
 * @param archived - Whether it's to be archived.
 * @returns Whether it changed, and its name, for the confirmation.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`.
 */
async function setArchived(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  archived: boolean,
): Promise<{ changed: boolean; name: string }> {
  assertManagesSlas(actor);
  const id = parseId(ref);
  return ctx.db.transaction(async (tx) => {
    const [found] = await tx
      .select({ name: sla.name, archivedAt: sla.archivedAt })
      .from(sla)
      .where(eq(sla.id, id))
      .for('update');
    if (!found) {
      throw notFoundError();
    }
    if ((found.archivedAt !== null) === archived) {
      return { changed: false, name: found.name };
    }
    await tx
      .update(sla)
      .set({ archivedAt: archived ? sql`now()` : null, updatedAt: sql`now()` })
      .where(eq(sla.id, id));
    await recordEvent(
      ctx,
      {
        action: archived ? 'sla_archived' : 'sla_restored',
        actorUserId: actor.id,
        details: { sla: id, name: found.name },
      },
      tx,
    );
    return { changed: true, name: found.name };
  });
}

/**
 * Archives an SLA: it can't be given to another company any more, and its
 * times stay as they are. The companies that have it keep it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The SLA.
 * @param input.sla - Its ID.
 * @returns Whether it changed (it may have been archived already), and its name, for the
 *   confirmation.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`.
 */
export async function archiveSla(
  ctx: ServiceContext,
  actor: Actor,
  input: { sla: string },
): Promise<{ changed: boolean; name: string }> {
  return setArchived(ctx, actor, input.sla, true);
}

/**
 * Restores an archived SLA, so it can be given to companies and its times
 * changed again.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - The SLA.
 * @param input.sla - Its ID.
 * @returns Whether it changed (it may not have been archived), and its name, for the
 *   confirmation.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`.
 */
export async function restoreSla(
  ctx: ServiceContext,
  actor: Actor,
  input: { sla: string },
): Promise<{ changed: boolean; name: string }> {
  return setArchived(ctx, actor, input.sla, false);
}
