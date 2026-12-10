/**
 * @file The file of bundles on the hours report, served at
 * `/admin/reports/hours/bundles` (decision 0068): every bundle of every
 * company, the removed ones too, with what's used, left and expired of each
 * today, as a CSV file in the reader's language, its cells separated as
 * their spreadsheet expects (`csvSeparator`). For the staff who keep
 * reserved hours (`exportBundles` checks `hours:manage`); "not found" for
 * anyone else and while logging time is off. Behind the proxy like every
 * page. Text cells a spreadsheet would read as a formula are made safe
 * (`toCsv`).
 */
import { getLocale, getTranslations } from 'next-intl/server';

import { csvSeparator, toCsv } from '@/lib/csv';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { exportBundles } from '@/server/hours';

import { csvResponse, refusedResponse } from '../csv-response';

/**
 * Serves the file of bundles.
 *
 * @returns The file, or `404`.
 */
export async function GET(): Promise<Response> {
  // Sends someone whose session must be confirmed (or who needs MFA) where a page would.
  const actor = await getActor();
  try {
    const [{ rows, today }, t, tHours, locale] = await Promise.all([
      exportBundles(appContext, actor),
      getTranslations('admin.reports.hours.csv'),
      getTranslations('companies.hours'),
      getLocale(),
    ]);
    const text = toCsv(
      [
        [
          t('company'),
          t('companyUrlName'),
          t('reservedMinutes'),
          t('firstDay'),
          t('lastDay'),
          t('reference'),
          t('note'),
          t('state'),
          t('usedMinutes'),
          t('leftMinutes'),
          t('expiredMinutes'),
          t('removed'),
        ],
        ...rows.map((row) => [
          row.company.name,
          row.company.slug,
          row.minutes,
          row.startsOn,
          row.endsOn,
          row.reference,
          row.note,
          row.state === null ? null : tHours('state', { state: row.state }),
          row.used,
          row.left,
          row.expired,
          row.removed ? t('yes') : t('no'),
        ]),
      ],
      csvSeparator(locale),
    );
    return csvResponse(text, t('bundlesFile', { day: today }));
  } catch (error) {
    return refusedResponse(error);
  }
}
