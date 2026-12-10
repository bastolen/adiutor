/**
 * @file Storing bundles of reserved hours and logged time directly
 * (decisions 0066 and 0068), for tests that are about what's done with
 * them, not about adding or logging them.
 */
import type { Database } from '@/db';
import { hoursBundle, hoursBundleVersion, requestTime } from '@/db/schema';
import { firstRow } from '@/lib/defined';

/** What a stored bundle may be given; everything else gets a default. */
export type BundleRow = Partial<typeof hoursBundle.$inferInsert>;

/** What stored time may be given; everything else gets a default. */
export type TimeRow = Partial<typeof requestTime.$inferInsert>;

/**
 * Stores a bundle of reserved hours as adding it would, with its first version.
 *
 * @param db - Test database.
 * @param companyId - The company it's for.
 * @param values - What to store instead of the defaults (10 hours from 1 November 2026, without a
 *   last day, reference or note).
 * @returns Its ID.
 */
export async function storeBundle(
  db: Database,
  companyId: string,
  values: BundleRow = {},
): Promise<string> {
  const stored = firstRow(
    await db
      .insert(hoursBundle)
      .values({ companyId, minutes: 600, startsOn: '2026-11-01', ...values })
      .returning(),
    'the bundle',
  );
  await db.insert(hoursBundleVersion).values({
    bundleId: stored.id,
    version: 1,
    change: 'added',
    minutes: stored.minutes,
    startsOn: stored.startsOn,
    endsOn: stored.endsOn,
    reference: stored.reference,
    note: stored.note,
  });
  return stored.id;
}

/**
 * Stores logged time as logging it would, without its history.
 *
 * @param db - Test database.
 * @param requestId - The request it's on.
 * @param userId - Who worked it.
 * @param values - What to store instead of the defaults (an hour on 30 November 2026, to the
 *   minute, that counts).
 * @returns Its ID.
 */
export async function storeTime(
  db: Database,
  requestId: string,
  userId: string,
  values: TimeRow = {},
): Promise<string> {
  const minutes = values.minutes ?? 60;
  return firstRow(
    await db
      .insert(requestTime)
      .values({
        requestId,
        userId,
        workedOn: '2026-11-30',
        minutes,
        rounding: 1,
        roundedMinutes: minutes,
        counts: true,
        description: 'Replaced the toner.',
        ...values,
      })
      .returning({ id: requestTime.id }),
    'the logged time',
  ).id;
}
