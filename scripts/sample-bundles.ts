/**
 * @file Sample bundles of reserved hours for local development (decision
 * 0068), so a company's Hours tab and a request's Time card have a balance
 * to show: Alpha has a bundle that expired unused, a current one without a
 * last day that was corrected after it was added, and one that starts
 * later; Beta has one hour, which its sample time leaves low; Gamma and
 * Delta have none. Used by `scripts/seed-dev.ts`, after the sample time
 * (`scripts/sample-time.ts`). Each bundle is stored as `addBundle`
 * (`src/server/hours/bundles.ts`) would have, with its first version; the
 * corrected one also as `changeBundle` would have, with a second.
 */
import type { DatabaseTransaction } from '../src/db';
import * as schema from '../src/db/schema';
import { todayIn } from '../src/lib/calendar';
import { firstRow } from '../src/lib/defined';

/** A day in milliseconds. */
const DAY = 24 * 60 * 60 * 1000;

/** The seeded companies that get sample bundles. */
export interface SampleBundleCompanies {
  /** Alpha. */
  alpha: string;
  /** Beta. */
  beta: string;
}

/** One sample bundle. */
interface SampleBundle {
  /** Whose it is. */
  company: keyof SampleBundleCompanies;
  /** The hours reserved, in minutes. */
  minutes: number;
  /** How many days ago it starts (below zero for a bundle that starts later). */
  startsDaysAgo: number;
  /** How many days ago it ended, or `null` when it doesn't. */
  endsDaysAgo: number | null;
  /** Its reference, or `null`. */
  reference: string | null;
  /** The staff's note, or `null`. */
  note: string | null;
  /** How many days ago it was added. */
  addedDaysAgo: number;
  /** The hours it was added with, when it was corrected to these a day later. */
  correctedFrom?: number;
}

/** The sample bundles, in the order they were added. */
const SAMPLE_BUNDLES: readonly SampleBundle[] = [
  {
    company: 'alpha',
    minutes: 240,
    startsDaysAgo: 120,
    endsDaysAgo: 30,
    reference: 'ORD-0031',
    note: null,
    addedDaysAgo: 120,
  },
  {
    company: 'alpha',
    minutes: 600,
    startsDaysAgo: 30,
    endsDaysAgo: null,
    reference: 'ORD-0042',
    note: 'Bought with the move of the intranet.',
    addedDaysAgo: 30,
    correctedFrom: 480,
  },
  {
    company: 'alpha',
    minutes: 600,
    startsDaysAgo: -20,
    endsDaysAgo: null,
    reference: 'ORD-0047',
    note: null,
    addedDaysAgo: 2,
  },
  {
    company: 'beta',
    minutes: 60,
    startsDaysAgo: 30,
    endsDaysAgo: null,
    reference: null,
    note: 'Trial hours.',
    addedDaysAgo: 30,
  },
];

/**
 * Stores the sample bundles, as a staff member would have added them.
 *
 * @param tx - The seed's transaction.
 * @param companies - The companies that get them.
 * @param addedBy - The staff member who added them.
 * @param timeZone - Adiutor's default time zone, which decides each bundle's days.
 */
export default async function storeSampleBundles(
  tx: DatabaseTransaction,
  companies: SampleBundleCompanies,
  addedBy: string,
  timeZone: string,
): Promise<void> {
  /**
   * The day some days ago.
   *
   * @param days - How many days ago; below zero for a day to come.
   * @returns The day, `YYYY-MM-DD`.
   */
  const dayAgo = (days: number) => todayIn(timeZone, new Date(Date.now() - days * DAY));
  for (const sample of SAMPLE_BUNDLES) {
    const values = {
      minutes: sample.minutes,
      startsOn: dayAgo(sample.startsDaysAgo),
      endsOn: sample.endsDaysAgo === null ? null : dayAgo(sample.endsDaysAgo),
      reference: sample.reference,
      note: sample.note,
    };
    const added = new Date(Date.now() - sample.addedDaysAgo * DAY);
    const versions = [
      {
        change: 'added' as const,
        at: added,
        values: { ...values, minutes: sample.correctedFrom ?? sample.minutes },
      },
      ...(sample.correctedFrom === undefined
        ? []
        : [{ change: 'changed' as const, at: new Date(added.getTime() + DAY), values }]),
    ];
    const bundle = firstRow(
      // eslint-disable-next-line no-await-in-loop -- One transaction: each bundle after the other.
      await tx
        .insert(schema.hoursBundle)
        .values({
          ...values,
          companyId: companies[sample.company],
          version: versions.length,
          createdAt: added,
        })
        .returning({ id: schema.hoursBundle.id }),
      'the sample bundle',
    );
    // eslint-disable-next-line no-await-in-loop -- Same.
    await tx.insert(schema.hoursBundleVersion).values(
      versions.map((version, index) => ({
        ...version.values,
        bundleId: bundle.id,
        version: index + 1,
        change: version.change,
        userId: addedBy,
        createdAt: version.at,
      })),
    );
  }
}
