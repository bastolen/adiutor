/**
 * @file A company's bundles of reserved hours (decision 0068): adding,
 * changing and removing one, by the staff who keep reserved hours
 * (`hours:manage`: staff Admins, Managers and Finance), also for a
 * deactivated company. Every change leaves the bundle as it then is in
 * `hours_bundle_version`, with who made it, and an audit event; a removed
 * bundle keeps its row and counts for nothing. A change sends the version it
 * started from and is refused when the bundle changed meanwhile. The
 * company's row is never locked: only the bundle's, after the rights check.
 * Staff signed in as a user can't change bundles.
 */
import { and, count, eq, isNull, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { hoursBundle, hoursBundleVersion } from '@/db/schema';
import { minutesFromFields } from '@/lib/calendar';
import { BUNDLE_MAX_HOURS, BUNDLE_MAX_MINUTES, type BundleChange, BUNDLES_MAX } from '@/lib/hours';
import { bundleDaySchema, bundleNoteSchema, bundleReferenceSchema } from '@/lib/validation';

import { assertNotSignedInAs, assertPermission, getCompanyAccess } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { notFoundError, parseId, ServiceError } from '../errors';
import { assertHoursOn, readHoursSettings } from './settings';

/** What a bundle holds, as it's stored and recorded. */
export interface BundleValues {
  /** The time reserved, in minutes. */
  minutes: number;
  /** Its first day, `YYYY-MM-DD`. */
  startsOn: string;
  /** Its last day, or `null` when it doesn't end. */
  endsOn: string | null;
  /** Its reference, such as an order number, or `null`. */
  reference: string | null;
  /** The staff's note, or `null`. */
  note: string | null;
}

/** The bundle form's fields, as sent. */
export interface BundleInput {
  /** The company's ID or URL name. */
  company: string;
  /** The hours reserved, as typed. */
  hours: string;
  /** The minutes reserved besides, as typed. */
  minutes: string;
  /** Its first day, as the date field sends it. */
  startsOn: string;
  /** Its last day, or empty for a bundle that doesn't end. */
  endsOn: string;
  /** Its reference, or empty. */
  reference: string;
  /** The staff's note, or empty. */
  note: string;
}

/** The fields of a change to a bundle: the bundle, the version it started from, and its values. */
export interface ChangeBundleInput extends BundleInput {
  /** The bundle's ID. */
  bundle: string;
  /** The version the form showed. */
  version: number;
}

/** What removing a bundle sends: the company, the bundle and the version it started from. */
export interface RemoveBundleInput {
  /** The company's ID or URL name. */
  company: string;
  /** The bundle's ID. */
  bundle: string;
  /** The version the page showed. */
  version: number;
}

/**
 * Reads a bundle's values from its form: the hours and minutes reserved, its
 * days (the last on or after the first), and the reference and note, which
 * empty are none.
 *
 * @param input - The form's fields.
 * @returns The values.
 * @throws {ServiceError} `invalid` for the time reserved (`errors.hours.bundleTime`) or a last day
 *   before the first (`errors.hours.bundleEnds`).
 * @throws {ZodError} For a day that doesn't exist or is out of range, or a line that's too long or
 *   holds characters it may not.
 */
function bundleValuesFrom(input: BundleInput): BundleValues {
  const minutes = minutesFromFields(input.hours, input.minutes, BUNDLE_MAX_HOURS);
  if (minutes === null || minutes === undefined || minutes > BUNDLE_MAX_MINUTES) {
    throw new ServiceError('invalid', 'errors.hours.bundleTime');
  }
  const startsOn = bundleDaySchema.parse(input.startsOn);
  const endsOn = input.endsOn.trim() === '' ? null : bundleDaySchema.parse(input.endsOn);
  if (endsOn !== null && endsOn < startsOn) {
    throw new ServiceError('invalid', 'errors.hours.bundleEnds');
  }
  const reference = bundleReferenceSchema.parse(input.reference);
  const note = bundleNoteSchema.parse(input.note);
  return {
    minutes,
    startsOn,
    endsOn,
    reference: reference === '' ? null : reference,
    note: note === '' ? null : note,
  };
}

/**
 * Checks that the actor keeps the company's reserved hours, and not while
 * signed in as someone.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param company - The company's ID or URL name.
 * @returns The company's ID.
 * @throws {ServiceError} `signed_in_as`, `not_found` (a company they can't see), `forbidden`.
 */
async function companyToKeep(ctx: ServiceContext, actor: Actor, company: string): Promise<string> {
  assertNotSignedInAs(actor);
  const access = await getCompanyAccess(ctx.db, actor, company);
  assertPermission(access.permissions, 'hours:manage');
  return access.company.id;
}

/**
 * Leaves a bundle as it now is in its history.
 *
 * @param tx - The change's transaction.
 * @param change - What changed it.
 * @param bundle - The bundle's ID and its new version.
 * @param bundle.id - The bundle's ID.
 * @param bundle.version - Its version after the change.
 * @param values - What it holds now (for a removal, what it held).
 * @param actor - Who made the change.
 */
async function recordVersion(
  tx: DatabaseTransaction,
  change: BundleChange,
  bundle: { id: string; version: number },
  values: BundleValues,
  actor: Actor,
): Promise<void> {
  await tx.insert(hoursBundleVersion).values({
    ...values,
    bundleId: bundle.id,
    version: bundle.version,
    change,
    userId: actor.id,
  });
}

/**
 * Locks a bundle of the company to change it, as long as it's still at the
 * version the form showed and not removed.
 *
 * @param tx - The change's transaction.
 * @param companyId - The company's ID.
 * @param bundleId - The bundle's ID.
 * @param version - The version the form showed.
 * @returns What it holds now.
 * @throws {ServiceError} `conflict` with `errors.hours.bundleChanged` when it changed, was removed
 *   or went meanwhile.
 */
async function lockBundle(
  tx: DatabaseTransaction,
  companyId: string,
  bundleId: string,
  version: number,
): Promise<BundleValues> {
  const [locked] = await tx
    .select({
      minutes: hoursBundle.minutes,
      startsOn: hoursBundle.startsOn,
      endsOn: hoursBundle.endsOn,
      reference: hoursBundle.reference,
      note: hoursBundle.note,
      version: hoursBundle.version,
      removedAt: hoursBundle.removedAt,
    })
    .from(hoursBundle)
    .where(and(eq(hoursBundle.id, bundleId), eq(hoursBundle.companyId, companyId)))
    .for('update');
  if (!locked || locked.removedAt !== null || locked.version !== version) {
    throw new ServiceError('conflict', 'errors.hours.bundleChanged');
  }
  return {
    minutes: locked.minutes,
    startsOn: locked.startsOn,
    endsOn: locked.endsOn,
    reference: locked.reference,
    note: locked.note,
  };
}

/**
 * Finds a bundle of the company, removed or not.
 *
 * @param ctx - Service context.
 * @param companyId - The company's ID.
 * @param bundle - The bundle's ID, as sent.
 * @returns Its ID.
 * @throws {ServiceError} `not_found` when the company has no such bundle.
 */
async function findBundle(ctx: ServiceContext, companyId: string, bundle: string): Promise<string> {
  const id = parseId(bundle);
  const [found] = await ctx.db
    .select({ id: hoursBundle.id })
    .from(hoursBundle)
    .where(and(eq(hoursBundle.id, id), eq(hoursBundle.companyId, companyId)));
  if (!found) {
    throw notFoundError();
  }
  return found.id;
}

/**
 * Adds a bundle of reserved hours to a company. One that starts in the past
 * takes off the counted time since its first day.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `hours:manage` in the company.
 * @param input - The form's fields.
 * @returns The new bundle's ID.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` (the form,
 *   `errors.hours.tooMany` once the company keeps `BUNDLES_MAX`, or `errors.time.off` while logging
 *   time is off).
 * @throws {ZodError} For a day or line the form may not send.
 */
export async function addBundle(
  ctx: ServiceContext,
  actor: Actor,
  input: BundleInput,
): Promise<{ id: string }> {
  const companyId = await companyToKeep(ctx, actor, input.company);
  const values = bundleValuesFrom(input);
  return ctx.db.transaction(async (tx) => {
    assertHoursOn(await readHoursSettings(tx));
    // Counted without a lock, so two adds at the same moment can pass the cap by one: it bounds the
    // work a balance does, and the company's row is never locked (decision 0068).
    const [kept] = await tx
      .select({ bundles: count() })
      .from(hoursBundle)
      .where(and(eq(hoursBundle.companyId, companyId), isNull(hoursBundle.removedAt)));
    if ((kept?.bundles ?? 0) >= BUNDLES_MAX) {
      throw new ServiceError('invalid', 'errors.hours.tooMany', { maximum: BUNDLES_MAX });
    }
    const [added] = await tx
      .insert(hoursBundle)
      .values({ ...values, companyId })
      .returning({ id: hoursBundle.id });
    if (!added) {
      throw new Error('The bundle was not stored.');
    }
    await recordVersion(tx, 'added', { id: added.id, version: 1 }, values, actor);
    await recordEvent(
      ctx,
      {
        action: 'hours_bundle_added',
        actorUserId: actor.id,
        companyId,
        details: { bundle: added.id, to: values },
      },
      tx,
    );
    return { id: added.id };
  });
}

/**
 * Changes a bundle of reserved hours: the time reserved, its days, its
 * reference or note. A change that changes nothing leaves nothing behind.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `hours:manage` in the company.
 * @param input - The bundle, the version the form showed, and the form's fields.
 * @returns Whether it changed.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` (the form, or
 *   `errors.time.off`), `conflict` (`errors.hours.bundleChanged`).
 * @throws {ZodError} For a day or line the form may not send.
 */
export async function changeBundle(
  ctx: ServiceContext,
  actor: Actor,
  input: ChangeBundleInput,
): Promise<{ changed: boolean }> {
  const companyId = await companyToKeep(ctx, actor, input.company);
  const bundleId = await findBundle(ctx, companyId, input.bundle);
  const values = bundleValuesFrom(input);
  return ctx.db.transaction(async (tx) => {
    assertHoursOn(await readHoursSettings(tx));
    const current = await lockBundle(tx, companyId, bundleId, input.version);
    const keys = Object.keys(values) as (keyof BundleValues)[];
    if (keys.every((key) => values[key] === current[key])) {
      return { changed: false };
    }
    const version = input.version + 1;
    await tx
      .update(hoursBundle)
      .set({ ...values, version })
      .where(eq(hoursBundle.id, bundleId));
    await recordVersion(tx, 'changed', { id: bundleId, version }, values, actor);
    await recordEvent(
      ctx,
      {
        action: 'hours_bundle_changed',
        actorUserId: actor.id,
        companyId,
        details: { bundle: bundleId, from: current, to: values },
      },
      tx,
    );
    return { changed: true };
  });
}

/**
 * Removes a bundle of reserved hours: it stays in the staff's list, marked,
 * and counts for nothing from then on.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `hours:manage` in the company.
 * @param input - The company, the bundle and the version the page showed.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` (`errors.time.off`),
 *   `conflict` (`errors.hours.bundleChanged`).
 */
export async function removeBundle(
  ctx: ServiceContext,
  actor: Actor,
  input: RemoveBundleInput,
): Promise<void> {
  const companyId = await companyToKeep(ctx, actor, input.company);
  const bundleId = await findBundle(ctx, companyId, input.bundle);
  await ctx.db.transaction(async (tx) => {
    assertHoursOn(await readHoursSettings(tx));
    const current = await lockBundle(tx, companyId, bundleId, input.version);
    const version = input.version + 1;
    await tx
      .update(hoursBundle)
      .set({ version, removedAt: sql`now()` })
      .where(eq(hoursBundle.id, bundleId));
    await recordVersion(tx, 'removed', { id: bundleId, version }, current, actor);
    await recordEvent(
      ctx,
      {
        action: 'hours_bundle_removed',
        actorUserId: actor.id,
        companyId,
        details: { bundle: bundleId, from: current },
      },
      tx,
    );
  });
}
