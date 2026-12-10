/**
 * @file The hours report's card of months (decisions 0066 and 0068): the
 * hours reserved and the time logged, counted and not counted in each month,
 * this month first, across every company and internal request. Its text
 * comes from `admin.reports.hours`.
 */
import { getLocale, getTranslations } from 'next-intl/server';

import Card from '@/components/ui/card';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { hoursAndMinutes } from '@/lib/calendar';
import { formatMonth } from '@/lib/format';
import type { HoursReport } from '@/server/hours';

import { hoursCells, hoursHeadCells } from './hours-cells';

/**
 * The card of months: a table with a row per month of the report. Its
 * numbers aren't links, so on a phone its scroll area takes focus itself
 * (`wide`).
 *
 * @param props - Component props.
 * @param props.report - The report: its months and the zone their days are in.
 */
export default async function HoursMonthsCard({
  report,
}: {
  report: Pick<HoursReport, 'months' | 'timeZone'>;
}) {
  const [t, tDuration, locale] = await Promise.all([
    getTranslations('admin.reports.hours'),
    getTranslations('common.duration'),
    getLocale(),
  ]);
  /**
   * A time in hours and minutes.
   *
   * @param minutes - The time, in minutes.
   * @returns It as the reader reads it, e.g. "1 h 30 min".
   */
  const duration = (minutes: number) => tDuration('text', hoursAndMinutes(minutes));
  const words = { duration, none: t('none') };
  return (
    <Card
      id="hours-months"
      title={t('monthsTitle')}
      description={t('monthsDescription', { zone: report.timeZone })}
      flush
    >
      <div className="pb-2">
        <Table caption={t('monthsCaption')} wide>
          <thead>
            <tr>
              <Th>{t('month')}</Th>
              {hoursHeadCells({
                reserved: t('reserved'),
                logged: t('logged'),
                counted: t('counted'),
                notCounted: t('notCounted'),
              })}
            </tr>
          </thead>
          <tbody>
            {report.months.map((row) => (
              <Tr key={row.month}>
                <Td className="whitespace-nowrap">{formatMonth(row.month, locale)}</Td>
                {hoursCells(row, words)}
              </Tr>
            ))}
          </tbody>
        </Table>
      </div>
    </Card>
  );
}
