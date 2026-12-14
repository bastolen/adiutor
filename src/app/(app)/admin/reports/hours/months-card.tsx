/**
 * @file The hours report's card of months (decisions 0066 and 0068): the
 * hours reserved and the time logged, counted and not counted in each month,
 * this month first, across every company and internal request. Its text
 * comes from `admin.reports.hours`.
 */
import { getLocale, getTranslations } from 'next-intl/server';

import Card from '@/components/ui/card';
import BarChart from '@/components/ui/charts/bar-chart';
import ChartLegend from '@/components/ui/charts/chart-legend';
import { monthPoints } from '@/components/ui/charts/points';
import type { ChartSeries } from '@/components/ui/charts/series';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { hoursAndMinutes } from '@/lib/calendar';
import { formatMonth } from '@/lib/format';
import type { HoursReport } from '@/server/hours';

import HowCounted from '../../../_reports/how-counted';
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
  /** The graph's series: the hours reserved, beside the time logged, which counts or doesn't. */
  const series: ChartSeries[] = [
    { key: 'reserved', label: t('reserved'), colour: 'chart-1' },
    { key: 'counted', label: t('counted'), colour: 'chart-2', stack: 'logged' },
    { key: 'notCounted', label: t('notCounted'), colour: 'chart-3', stack: 'logged' },
  ];
  const keys = ['reserved', 'counted', 'notCounted'] as const;
  const anything = report.months.some((row) => row.reserved > 0 || row.logged > 0);
  return (
    <Card
      id="hours-months"
      title={t('monthsTitle')}
      description={t('monthsDescription', { zone: report.timeZone })}
      flush
    >
      <div className="flex flex-col gap-6 pb-2">
        <HowCounted
          rules={[t('monthsRules.reserved'), t('monthsRules.time'), t('monthsRules.removed')]}
        />
        {anything && (
          <div className="flex flex-col gap-4 px-4 sm:px-6">
            <ChartLegend series={series} />
            <BarChart
              name={t('monthsGraphName')}
              series={series}
              points={monthPoints(report.months, locale, (row) => ({
                values: Object.fromEntries(keys.map((key) => [key, row[key] / 60])),
                shown: Object.fromEntries(
                  keys.map((key) => [key, row[key] === 0 ? words.none : duration(row[key])]),
                ),
              }))}
              locale={locale}
              unit="hour"
            />
          </div>
        )}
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
