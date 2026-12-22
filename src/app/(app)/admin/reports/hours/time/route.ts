/**
 * @file The file of time on the hours report, served at
 * `/admin/reports/hours/time` (decision 0066): every entry of time worked in
 * the report's 12 months, or in the month `?month=` names, that isn't
 * removed, as a CSV file in the reader's language (`getTranslations`), its cells separated as their spreadsheet expects (`csvSeparator`), the oldest day first. For
 * the staff who keep reserved hours (`exportTime` checks `hours:manage`);
 * "not found" for anyone else and while logging time is off. Behind the
 * proxy like every page. Text cells a spreadsheet would read as a formula
 * are made safe (`toCsv`).
 */
import type { NextRequest } from 'next/server';
import { getLocale, getTranslations } from 'next-intl/server';

import { csvSeparator, toCsv } from '@/lib/csv';
import { formatRequestNumber } from '@/lib/requests';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { exportTime } from '@/server/hours';

import { csvResponse, refusedResponse } from '../csv-response';

/**
 * The month of the day before a day: the last month a period covers.
 *
 * @param until - The day after the period, `YYYY-MM-DD`, always a month's first day.
 * @returns The month, `YYYY-MM`.
 */
function monthBefore(until: string): string {
  const [year = 0, month = 1] = until.split('-').map(Number);
  return month === 1
    ? `${String(year - 1).padStart(4, '0')}-12`
    : `${String(year).padStart(4, '0')}-${String(month - 1).padStart(2, '0')}`;
}

/**
 * Serves the file of time.
 *
 * @param request - The request, with the month, if any.
 * @returns The file, or `404`.
 */
export async function GET(request: NextRequest): Promise<Response> {
  // Sends someone whose session must be confirmed (or who needs MFA) where a page would.
  const actor = await getActor();
  try {
    const [{ rows, prefix, period }, t, locale] = await Promise.all([
      exportTime(appContext, actor, { month: request.nextUrl.searchParams.get('month') }),
      getTranslations('admin.reports.hours.csv'),
      getLocale(),
    ]);
    /**
     * Yes or no, in the reader's language.
     *
     * @param value - The value.
     * @returns The word.
     */
    const yesNo = (value: boolean) => (value ? t('yes') : t('no'));
    const text = toCsv(
      [
        [
          t('day'),
          t('company'),
          t('companyUrlName'),
          t('request'),
          t('requestTitle'),
          t('type'),
          t('workedBy'),
          t('typedMinutes'),
          t('minutes'),
          t('counts'),
          t('seen'),
          t('description'),
        ],
        ...rows.map((row) => [
          row.day,
          // A company deleted for good left its time, without its name (decision 0104).
          row.company?.name ?? (row.ofDeletedCompany ? t('deletedCompany') : null),
          row.company?.slug ?? null,
          // A request that was deleted for good left its time, without its number or title.
          row.requestNumber === null ? null : formatRequestNumber(prefix, row.requestNumber),
          row.requestTitle ?? t('deletedRequest'),
          row.type,
          row.worker,
          row.typedMinutes,
          row.minutes,
          yesNo(row.counts),
          yesNo(row.seen),
          row.description,
        ]),
      ],
      csvSeparator(locale),
    );
    const months = period.month ?? `${period.from.slice(0, 7)}_${monthBefore(period.until)}`;
    return csvResponse(text, t('timeFile', { period: months }));
  } catch (error) {
    return refusedResponse(error);
  }
}
