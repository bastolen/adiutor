/**
 * @file The card of months on a company's Hours tab (decisions 0068 and
 * 0069): the hours reserved for the company and the time on its requests in
 * each month, this month and the 11 before, as a graph above a table with a
 * row per month. The staff see the time that counts and the time that
 * doesn't; the company's Admins only the time that counts and the company
 * sees. Its text comes from `companies.hours`.
 */
import { ChartColumn } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';

import Card from '@/components/ui/card';
import BarChart from '@/components/ui/charts/bar-chart';
import ChartLegend from '@/components/ui/charts/chart-legend';
import { monthPoints } from '@/components/ui/charts/points';
import type { ChartSeries } from '@/components/ui/charts/series';
import EmptyState from '@/components/ui/empty-state';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { hoursAndMinutes } from '@/lib/calendar';
import { formatMonth } from '@/lib/format';
import type { CompanyHoursMonth, CompanyHoursView } from '@/server/hours';

import timeOrNone from '../../../_hours/time-or-none';
import HowCounted from '../../../_reports/how-counted';

/** The columns of hours, in their order: the time that doesn't count only for the staff. */
type HoursColumn = 'reserved' | 'counted' | 'notCounted';

/**
 * The card of months. Its numbers aren't links, so on a phone its table's
 * scroll area takes focus itself (`wide`). A company with nothing in the 12
 * months gets a short note instead of a table of dashes.
 *
 * @param props - Component props.
 * @param props.months - The months, this month first.
 * @param props.audience - Who reads them: the staff, or the company's Admins.
 * @param props.company - The company's name.
 */
export default async function CompanyHoursMonthsCard({
  months,
  audience,
  company,
}: {
  months: CompanyHoursMonth[];
  audience: CompanyHoursView['audience'];
  company: string;
}) {
  const [t, tDuration, locale] = await Promise.all([
    getTranslations('companies.hours'),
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
  const columns: HoursColumn[] =
    audience === 'staff' ? ['reserved', 'counted', 'notCounted'] : ['reserved', 'counted'];
  const headings: Record<HoursColumn, string> = {
    reserved: t('reserved'),
    counted: t('counted'),
    notCounted: t('notCounted'),
  };
  /**
   * A month's minutes in a column.
   *
   * @param row - The month.
   * @param column - The column.
   * @returns The minutes; none where the reader doesn't see the column.
   */
  const minutesOf = (row: CompanyHoursMonth, column: HoursColumn) => row[column] ?? 0;
  /** The graph's series: the hours reserved, beside the time, which counts or (for the staff) doesn't. */
  const series: ChartSeries[] = [
    { key: 'reserved', label: headings.reserved, colour: 'chart-1' },
    { key: 'counted', label: headings.counted, colour: 'chart-2', stack: 'time' },
    ...(audience === 'staff'
      ? [
          {
            key: 'notCounted',
            label: headings.notCounted,
            colour: 'chart-3',
            stack: 'time',
          } as const,
        ]
      : []),
  ];
  const anything = months.some((row) => columns.some((column) => minutesOf(row, column) > 0));
  return (
    <Card
      id="company-hours-months"
      title={t('monthsTitle')}
      description={t('monthsDescription', { audience, company })}
      flush={anything}
    >
      {anything ? (
        <div className="flex flex-col gap-6 pb-2">
          <HowCounted
            rules={[
              t('monthsRules.reserved'),
              t('monthsRules.time', { audience }),
              // What was removed is the staff's to know.
              ...(audience === 'staff' ? [t('monthsRules.removed')] : []),
            ]}
          />
          <div className="flex flex-col gap-4 px-4 sm:px-6">
            <ChartLegend series={series} />
            <BarChart
              name={t('monthsGraphName', { audience, company })}
              series={series}
              points={monthPoints(months, locale, (row) => ({
                values: Object.fromEntries(
                  columns.map((column) => [column, minutesOf(row, column) / 60]),
                ),
                shown: Object.fromEntries(
                  columns.map((column) => {
                    const minutes = minutesOf(row, column);
                    return [column, minutes === 0 ? words.none : duration(minutes)];
                  }),
                ),
              }))}
              locale={locale}
              unit="hour"
            />
          </div>
          <Table caption={t('monthsCaption', { company })} wide>
            <thead>
              <tr>
                <Th>{t('month')}</Th>
                {columns.map((column) => (
                  <Th key={column} className="text-right">
                    {headings[column]}
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {months.map((row) => (
                <Tr key={row.month}>
                  <Td className="whitespace-nowrap">{formatMonth(row.month, locale)}</Td>
                  {columns.map((column) => (
                    <Td key={column} className="text-right whitespace-nowrap tabular-nums">
                      {timeOrNone(minutesOf(row, column), words)}
                    </Td>
                  ))}
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      ) : (
        <EmptyState
          icon={ChartColumn}
          title={t('monthsEmptyTitle')}
          description={t('monthsEmpty', { audience, company })}
        />
      )}
    </Card>
  );
}
