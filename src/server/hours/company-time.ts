/**
 * @file Which logged time is a company's, and which of it its people see, as
 * the SQL every query of time uses. A company's time is what's logged on its
 * requests, and what was logged on ones deleted for good since (decision
 * 0099), whose rows name the company themselves.
 *
 * What the company's people see (decision 0069) is one condition: the time that counts and the
 * time the staff show them (`request_time.shown`), from the first day of the
 * company's reserved hours (the earliest first day of its bundles that aren't
 * removed), removed time left out. Without a bundle they see none. Whether
 * logging time is on is for the callers to check. `src/lib/hours/seen.ts`
 * holds the same rule for the bundle dialog.
 */
import { type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { hoursBundle, request, requestTime } from '@/db/schema';

/**
 * The company a row of `request_time` is for, in a query left-joined with
 * its request: the request's, or the one a deleted request had. `null` for
 * time on an internal request, deleted or not.
 */
export const companyOfTime = sql<
  string | null
>`coalesce(${request.companyId}, ${requestTime.companyId})`;

/**
 * Whether a row of `request_time` is a company's: logged on one of its
 * requests, or on one that was deleted for good. Needs no join, and reads
 * both through their indexes.
 *
 * @param companyId - The company's ID.
 * @returns The condition.
 */
export function timeOfCompany(companyId: string): SQL {
  return sql`${requestTime.id} in (
    select kept.id from ${requestTime} as kept
    inner join ${request} as its on its.id = kept.request_id
    where its.company_id = ${companyId}
    union all
    select kept.id from ${requestTime} as kept where kept.company_id = ${companyId}
  )`;
}

/**
 * The first day of a company's reserved hours, as SQL: the earliest first
 * day of its bundles that aren't removed, `null` without one.
 *
 * @param companyId - The company's ID, or what holds it in the query.
 * @returns The subquery.
 */
function firstHoursDay(companyId: AnyPgColumn | SQL | string): SQL<string | null> {
  return sql<
    string | null
  >`(select min(${hoursBundle.startsOn}) from ${hoursBundle} where ${hoursBundle.companyId} = ${companyId} and ${hoursBundle.removedAt} is null)`;
}

/**
 * Whether the company's people see a row of `request_time`: it isn't
 * removed, it counts or is shown to them, and it was worked on or after the
 * first day of the company's reserved hours.
 *
 * @param companyId - The company's ID, or what holds it in the query (`companyOfTime`).
 * @returns The condition.
 */
export function seenByCompany(companyId: AnyPgColumn | SQL | string): SQL {
  return sql`(${requestTime.removedAt} is null and (${requestTime.counts} or ${requestTime.shown}) and ${requestTime.workedOn} >= ${firstHoursDay(companyId)})`;
}
