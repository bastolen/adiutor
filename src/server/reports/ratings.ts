/**
 * @file The ratings in the Requests report (decision 0079): per month, the
 * average stars and how many ratings were given, by when each request's
 * rating was last given or changed, in the default time zone; the same per
 * request type over the report's months; and the latest ratings with their
 * comments. Read only while ratings are on, within what the report is
 * narrowed to. An internal request is never rated, so it adds nothing.
 */
import { and, avg, count, desc, eq, gte, type SQL, sql } from 'drizzle-orm';

import { company, request, requestRating, user } from '@/db/schema';
import { visibleName } from '@/lib/display-name';
import { formatRequestNumber, parseRatingStars, type RatingStars } from '@/lib/requests';

import type { ServiceContext } from '../context';
import getRequestPrefix from '../people/request-prefix';

/** How many of the latest ratings the report lists. */
export const LATEST_RATINGS = 10;

/** The ratings of a month or a type: their average, and how many there are. */
export interface RatingTotals {
  /** The average stars, or `null` without any rating. */
  average: number | null;
  /** How many ratings. */
  count: number;
}

/** A rating among the latest, as the report lists it. */
export interface LatestRating {
  /** The request's number, for its link. */
  number: number;
  /** The request's number as people see it, e.g. "AD-142". */
  reference: string;
  /** The request's title. */
  title: string;
  /** Its company's name. */
  companyName: string;
  /** The stars. */
  stars: RatingStars;
  /** Its comment, or `null`. */
  comment: string | null;
  /** Who rated it last: their name, or their company's when they have none or are gone. */
  by: string;
  /** When it was rated last. */
  ratedAt: Date;
}

/** The ratings in the Requests report. */
export interface RequestsRatings {
  /** Each of the report's months (`YYYY-MM`), this month first. */
  months: ({ month: string } & RatingTotals)[];
  /** Each request type with a rating in the report's months, in their order. */
  types: ({ key: string; name: string } & RatingTotals)[];
  /** The latest ratings in the report's months, the newest first. */
  latest: LatestRating[];
}

/** No ratings. */
const NONE: RatingTotals = { average: null, count: 0 };

/**
 * Reads the ratings in the report's months.
 *
 * @param ctx - Service context.
 * @param scope - What the report reads.
 * @param scope.narrowed - The condition on `request` that narrows the report, if any.
 * @param scope.start - The first moment the report counts.
 * @param scope.timeZone - The zone its months are in.
 * @param scope.months - Its months (`YYYY-MM`), this month first.
 * @param scope.types - The request types, in their order.
 * @returns The ratings.
 */
export async function readRequestRatings(
  ctx: ServiceContext,
  {
    narrowed,
    start,
    timeZone,
    months,
    types,
  }: {
    narrowed: SQL | undefined;
    start: SQL;
    timeZone: string;
    months: readonly string[];
    types: readonly { key: string; name: string }[];
  },
): Promise<RequestsRatings> {
  const within = and(gte(requestRating.ratedAt, start), narrowed);
  const month = sql<string>`to_char(${requestRating.ratedAt} at time zone ${timeZone}, 'YYYY-MM')`;
  const average = avg(requestRating.stars).mapWith(Number);
  const [byMonth, byType, latest, prefix] = await Promise.all([
    ctx.db
      .select({ month, average, count: count() })
      .from(requestRating)
      .innerJoin(request, eq(request.id, requestRating.requestId))
      .where(within)
      // By position: the month's expression holds the zone as a parameter of its own.
      .groupBy(sql`1`),
    ctx.db
      .select({ type: request.type, average, count: count() })
      .from(requestRating)
      .innerJoin(request, eq(request.id, requestRating.requestId))
      .where(within)
      .groupBy(request.type),
    ctx.db
      .select({
        number: request.number,
        title: request.title,
        companyName: company.name,
        stars: requestRating.stars,
        comment: requestRating.comment,
        name: user.name,
        ratedAt: requestRating.ratedAt,
      })
      .from(requestRating)
      .innerJoin(request, eq(request.id, requestRating.requestId))
      .innerJoin(company, eq(company.id, request.companyId))
      .leftJoin(user, eq(user.id, requestRating.ratedById))
      .where(within)
      .orderBy(desc(requestRating.ratedAt), desc(requestRating.id))
      .limit(LATEST_RATINGS),
    getRequestPrefix(ctx.db),
  ]);
  const monthTotals = new Map(byMonth.map((row) => [row.month, row]));
  const typeTotals = new Map(byType.map((row) => [row.type, row]));
  return {
    months: months.map((key) => {
      const found = monthTotals.get(key);
      return { month: key, ...(found ? { average: found.average, count: found.count } : NONE) };
    }),
    types: types.flatMap(({ key, name }) => {
      const found = typeTotals.get(key);
      return found ? [{ key, name, average: found.average, count: found.count }] : [];
    }),
    latest: latest.flatMap((row) => {
      const stars = parseRatingStars(String(row.stars));
      return stars === null
        ? []
        : [
            {
              number: row.number,
              reference: formatRequestNumber(prefix, row.number),
              title: row.title,
              companyName: row.companyName,
              stars,
              comment: row.comment,
              by: visibleName(row.name) ?? row.companyName,
              ratedAt: row.ratedAt,
            },
          ];
    }),
  };
}
