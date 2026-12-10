/**
 * @file Which logged time a company's people see (decision 0069), as the
 * one SQL condition every query for them uses: the time that counts and the
 * time the staff show them (`request_time.shown`), from the first day of the
 * company's reserved hours (the earliest first day of its bundles that aren't
 * removed), removed time left out. Without a bundle they see none. Whether
 * logging time is on is for the callers to check. `src/lib/hours/seen.ts`
 * holds the same rule for the bundle dialog.
 */
import { type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { hoursBundle, requestTime } from '@/db/schema';

/**
 * The first day of a company's reserved hours, as SQL: the earliest first
 * day of its bundles that aren't removed, `null` without one.
 *
 * @param companyId - The company's ID, or the column that holds it in the query.
 * @returns The subquery.
 */
function firstHoursDay(companyId: AnyPgColumn | string): SQL<string | null> {
  return sql<
    string | null
  >`(select min(${hoursBundle.startsOn}) from ${hoursBundle} where ${hoursBundle.companyId} = ${companyId} and ${hoursBundle.removedAt} is null)`;
}

/**
 * Whether the company's people see a row of `request_time`: it isn't
 * removed, it counts or is shown to them, and it was worked on or after the
 * first day of the company's reserved hours.
 *
 * @param companyId - The company's ID, or the column that holds it in the query (the request's
 *   `company_id`).
 * @returns The condition.
 */
export function seenByCompany(companyId: AnyPgColumn | string): SQL {
  return sql`(${requestTime.removedAt} is null and (${requestTime.counts} or ${requestTime.shown}) and ${requestTime.workedOn} >= ${firstHoursDay(companyId)})`;
}
