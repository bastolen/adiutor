/**
 * @file The Requests report's card of months: the requests raised, solved,
 * cancelled and reopened in each month, and how many were open at its end,
 * this month first, with the menus that narrow the report to a company and
 * a type. Above the table, two graphs side by side draw the same numbers:
 * the requests raised beside those closed (solved and cancelled together)
 * as bars, and those open at each month's end as a line. Its text comes from
 * `admin.reports.requests`.
 */
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import Card from '@/components/ui/card';
import BarChart from '@/components/ui/charts/bar-chart';
import ChartLegend from '@/components/ui/charts/chart-legend';
import LineChart from '@/components/ui/charts/line-chart';
import { monthPoints } from '@/components/ui/charts/points';
import type { ChartSeries } from '@/components/ui/charts/series';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { formatMonth } from '@/lib/format';
import { countsNothing } from '@/lib/reports';
import type { RequestsReport } from '@/server/reports';

import HowCounted from '../../../_reports/how-counted';
import { requestCells, requestHeadCells } from './request-cells';

/**
 * The card of months: the Company and Type menus, the two graphs while the
 * months hold anything, and a table with a row per month of the report. Its
 * numbers aren't links, so on a phone its scroll area takes focus itself
 * (`wide`).
 *
 * @param props - Component props.
 * @param props.report - The report: its months and the zone they're in.
 * @param props.filters - The menus that narrow the report down, next to the heading.
 */
export default async function RequestsMonthsCard({
  report,
  filters = null,
}: {
  report: Pick<RequestsReport, 'months' | 'timeZone'>;
  filters?: ReactNode;
}) {
  const [t, locale] = await Promise.all([getTranslations('admin.reports.requests'), getLocale()]);
  const words = {
    /**
     * A number as the reader reads it.
     *
     * @param count - The number.
     * @returns It, e.g. "1,200".
     */
    count: (count: number) => t('count', { count }),
    none: t('none'),
  };
  /**
   * A number as a graph's tooltip shows it: a dash's word for none.
   *
   * @param count - The number.
   * @returns It as the reader reads it.
   */
  const shown = (count: number) => (count === 0 ? words.none : words.count(count));
  /** The bars' series: the requests raised, beside those closed. */
  const flow: ChartSeries[] = [
    { key: 'raised', label: t('raised'), colour: 'chart-1' },
    { key: 'closed', label: t('closed'), colour: 'chart-2' },
  ];
  /** The line's series: the requests open at each month's end. */
  const open: ChartSeries[] = [{ key: 'open', label: t('openAtEnd'), colour: 'chart-3' }];
  const anything = report.months.some((row) => !countsNothing(row) || row.openAtEnd > 0);
  return (
    <Card
      id="requests-months"
      title={t('monthsTitle')}
      description={t('monthsDescription', { zone: report.timeZone })}
      actions={filters}
      flush
    >
      <div className="flex flex-col gap-6 pb-2">
        <HowCounted
          rules={[
            t('monthsRules.closed'),
            t('monthsRules.between'),
            t('monthsRules.reopened'),
            t('monthsRules.merged'),
            t('monthsRules.type'),
            t('monthsRules.open'),
          ]}
        />
        {anything && (
          <div className="grid gap-6 px-4 sm:px-6 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium text-foreground">{t('flowTitle')}</h3>
              <ChartLegend series={flow} />
              <BarChart
                name={t('flowGraphName')}
                series={flow}
                points={monthPoints(report.months, locale, (row) => {
                  const closed = row.solved + row.cancelled;
                  return {
                    values: { raised: row.raised, closed },
                    shown: { raised: shown(row.raised), closed: shown(closed) },
                  };
                })}
                locale={locale}
              />
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium text-foreground">{t('openTitle')}</h3>
              {/* A line as tall as the bars' legend, so both graphs start at the same height. */}
              <div aria-hidden="true" className="hidden h-5 md:block" />
              <LineChart
                name={t('openGraphName')}
                series={open}
                points={monthPoints(report.months, locale, (row) => ({
                  values: { open: row.openAtEnd },
                  shown: { open: shown(row.openAtEnd) },
                }))}
                locale={locale}
              />
            </div>
          </div>
        )}
        <Table caption={t('monthsCaption')} wide>
          <thead>
            <tr>
              <Th>{t('month')}</Th>
              {requestHeadCells({
                raised: t('raised'),
                solved: t('solved'),
                cancelled: t('cancelled'),
                reopened: t('reopened'),
                openAtEnd: t('openAtEnd'),
              })}
            </tr>
          </thead>
          <tbody>
            {report.months.map((row) => (
              <Tr key={row.month}>
                <Td className="whitespace-nowrap">{formatMonth(row.month, locale)}</Td>
                {requestCells(row, words)}
              </Tr>
            ))}
          </tbody>
        </Table>
      </div>
    </Card>
  );
}
