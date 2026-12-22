/**
 * @file What the CSV files on the Hours tab of Reports hold (decisions 0066
 * and 0068): every entry of time worked in the report's months or one of
 * them, and every bundle with what's used and left of it today. For the
 * staff who keep reserved hours (`hours:manage`, with `reports:view` and the
 * staff's details of time in every company, `assertReportReader`), while
 * logging time is on. The files hold the staff's details: time as typed,
 * time that doesn't count, whether the company sees each entry, a bundle's
 * note and the removed bundles. Removed time is left out. The route turns these rows into the files
 * (`src/app/(app)/admin/reports/hours/`); nothing here imports the requests'
 * services.
 */
import { and, asc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { company, hoursBundle, request, requestTime, requestType, user } from '@/db/schema';
import {
  type BundleState,
  type BundleTerms,
  type DayUsage,
  hoursBalance,
  type ReportPeriod,
  reportPeriod,
} from '@/lib/hours';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { textOrder } from '../pagination';
import getRequestPrefix from '../people/request-prefix';
import type { BundleValues } from './bundles';
import { companyOfTime, seenByCompany } from './company-time';
import { assertReportReader, reportToday } from './report';

/** A company as a file names it. */
interface ExportCompany {
  /** Its name. */
  name: string;
  /** Its URL name, which tells companies of the same name apart. */
  slug: string;
}

/** One entry of time in the file of time. */
export interface TimeExportRow {
  /** The day it was worked, `YYYY-MM-DD`. */
  day: string;
  /** The request's company, or `null` for an internal request or a company that's gone. */
  company: ExportCompany | null;
  /** Whether it was a company's that was deleted for good (decision 0104). */
  ofDeletedCompany: boolean;
  /** The request's number; `null` once the request was deleted for good (decision 0099). */
  requestNumber: number | null;
  /** The request's title; `null` once it was deleted. */
  requestTitle: string | null;
  /** The request type's name; `null` when its key names no type, or once it was deleted. */
  type: string | null;
  /** Who worked it, or `null` once their account is gone. */
  worker: string | null;
  /** The time as typed, in minutes. */
  typedMinutes: number;
  /** The time as it's rounded, in minutes: what it counts as. */
  minutes: number;
  /** Whether it counts. */
  counts: boolean;
  /**
   * Whether the company sees it, as its own views decide (`seenByCompany`):
   * it counts or is shown to the company, and was worked on or after the
   * company's first bundle's first day. Never for an internal request.
   */
  seen: boolean;
  /** What was done; empty once the request was deleted. */
  description: string;
}

/** One bundle in the file of bundles. */
export interface BundleExportRow extends BundleValues {
  /** Its company. */
  company: ExportCompany;
  /** Whether it's removed: then it counts for nothing. */
  removed: boolean;
  /** Where it is today, or `null` for a removed bundle. */
  state: BundleState | null;
  /** Its minutes used, or `null` for a removed bundle or one that starts later. */
  used: number | null;
  /** Its minutes left, or `null` for a removed bundle or one that starts later. */
  left: number | null;
  /** Its minutes that expired, or `null` for a removed bundle or one that starts later. */
  expired: number | null;
}

/**
 * Reads every entry of time worked in the report's months, or in one of
 * them, that isn't removed: the oldest day first.
 *
 * @param ctx - Service context.
 * @param actor - The reader; needs `reports:view` and `hours:manage`, as the staff.
 * @param options - Which time.
 * @param options.month - One month of the report (`YYYY-MM`); another counts as none.
 * @returns The entries, the request numbers' prefix and the period they cover.
 * @throws {ServiceError} `forbidden`, `not_found` while logging time is off.
 */
export async function exportTime(
  ctx: ServiceContext,
  actor: Actor,
  options: { month?: string | null } = {},
): Promise<{ rows: TimeExportRow[]; prefix: string; period: ReportPeriod }> {
  await assertReportReader(ctx, actor, 'hours:manage');
  const { today } = await reportToday(ctx);
  const period = reportPeriod(today, options.month);
  const worker = alias(user, 'worker');
  const [rows, prefix] = await Promise.all([
    ctx.db
      .select({
        day: requestTime.workedOn,
        companyName: company.name,
        companySlug: company.slug,
        requestNumber: request.number,
        requestTitle: request.title,
        type: requestType.name,
        worker: worker.name,
        typedMinutes: requestTime.minutes,
        minutes: requestTime.roundedMinutes,
        counts: requestTime.counts,
        seen: sql<boolean>`coalesce(${seenByCompany(companyOfTime)}, false)`,
        description: requestTime.description,
        ofDeletedCompany: sql<boolean>`coalesce(${requestTime.deletedFrom} = 'company' and ${requestTime.companyId} is null, false)`,
      })
      .from(requestTime)
      .leftJoin(request, eq(request.id, requestTime.requestId))
      .leftJoin(company, eq(company.id, companyOfTime))
      .leftJoin(requestType, eq(requestType.key, request.type))
      .leftJoin(worker, eq(worker.id, requestTime.userId))
      .where(
        and(
          isNull(requestTime.removedAt),
          gte(requestTime.workedOn, period.from),
          lt(requestTime.workedOn, period.until),
        ),
      )
      .orderBy(asc(requestTime.workedOn), asc(requestTime.id)),
    getRequestPrefix(ctx.db),
  ]);
  return {
    rows: rows.map(({ companyName, companySlug, ...row }) => ({
      ...row,
      company:
        companyName === null || companySlug === null
          ? null
          : { name: companyName, slug: companySlug },
    })),
    prefix,
    period,
  };
}

/**
 * Reads every bundle, the removed ones too, with what's used, left and
 * expired of each today (nothing yet for one that starts later): by
 * company name ignoring case, then the earliest first day.
 *
 * @param ctx - Service context.
 * @param actor - The reader; needs `reports:view` and `hours:manage`, as the staff.
 * @returns The bundles, and today, which their use is for.
 * @throws {ServiceError} `forbidden`, `not_found` while logging time is off.
 */
export async function exportBundles(
  ctx: ServiceContext,
  actor: Actor,
): Promise<{ rows: BundleExportRow[]; today: string }> {
  await assertReportReader(ctx, actor, 'hours:manage');
  const { today } = await reportToday(ctx);
  const [bundles, usage] = await Promise.all([
    ctx.db
      .select({
        id: hoursBundle.id,
        companyId: hoursBundle.companyId,
        companyName: company.name,
        companySlug: company.slug,
        minutes: hoursBundle.minutes,
        startsOn: hoursBundle.startsOn,
        endsOn: hoursBundle.endsOn,
        reference: hoursBundle.reference,
        note: hoursBundle.note,
        removedAt: hoursBundle.removedAt,
      })
      .from(hoursBundle)
      .innerJoin(company, eq(company.id, hoursBundle.companyId))
      .orderBy(
        asc(textOrder(company.name)),
        asc(company.id),
        asc(hoursBundle.startsOn),
        asc(hoursBundle.id),
      ),
    ctx.db
      .select({
        companyId: companyOfTime,
        day: requestTime.workedOn,
        minutes: sql<number>`sum(${requestTime.roundedMinutes})::int`.mapWith(Number),
      })
      .from(requestTime)
      .leftJoin(request, eq(request.id, requestTime.requestId))
      .where(
        and(
          eq(requestTime.counts, true),
          isNull(requestTime.removedAt),
          // Only the companies with a bundle have a balance to work out.
          inArray(
            companyOfTime,
            ctx.db
              .selectDistinct({ id: hoursBundle.companyId })
              .from(hoursBundle)
              .where(isNull(hoursBundle.removedAt)),
          ),
        ),
      )
      .groupBy(companyOfTime, requestTime.workedOn)
      .orderBy(asc(requestTime.workedOn)),
  ]);
  // Each company's balance, from its bundles that aren't removed.
  const usageOf = Map.groupBy(usage, ({ companyId }) => companyId ?? '');
  const uses = new Map(
    [...Map.groupBy(bundles, ({ companyId }) => companyId)].flatMap(([companyId, ofCompany]) => {
      const terms: BundleTerms[] = ofCompany.filter(({ removedAt }) => removedAt === null);
      const days: DayUsage[] = (usageOf.get(companyId) ?? []).map(({ day, minutes }) => ({
        day,
        minutes,
      }));
      return hoursBalance(terms, days, today).bundles.map((use) => [use.id, use] as const);
    }),
  );
  return {
    rows: bundles.map(
      ({ id, companyId: _companyId, companyName, companySlug, removedAt, ...values }) => {
        const use = uses.get(id);
        // A bundle that starts later has nothing used, left or expired yet: its hours are to come.
        const started = use !== undefined && use.state !== 'upcoming';
        return {
          ...values,
          company: { name: companyName, slug: companySlug },
          removed: removedAt !== null,
          state: use?.state ?? null,
          used: started ? use.used : null,
          left: started ? use.left : null,
          expired: started ? use.expired : null,
        };
      },
    ),
    today,
  };
}
