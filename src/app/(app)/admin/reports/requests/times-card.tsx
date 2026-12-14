/**
 * @file The Requests report's Response and solution times card: per month,
 * the median time from raising a request to the staff's first reply, for
 * requests the company's side raised, and to its first change to Done, in
 * clock time. A line graph of both, in hours, sits above the table that
 * holds the same times in hours and minutes (`docs/reports.md`). A month
 * without a reply or a request done is a gap in its line and a dash in the
 * table.
 */
import { getLocale, getTranslations } from 'next-intl/server';

import Card from '@/components/ui/card';
import ChartLegend from '@/components/ui/charts/chart-legend';
import LineChart from '@/components/ui/charts/line-chart';
import { monthPoints } from '@/components/ui/charts/points';
import type { ChartSeries } from '@/components/ui/charts/series';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { hoursAndMinutes } from '@/lib/calendar';
import { formatMonth } from '@/lib/format';
import { timesAnything } from '@/lib/reports';
import type { RequestsReport } from '@/server/reports';

import HowCounted from '../../../_reports/how-counted';
import { timeCells, timeHeadCells } from './request-cells';

/** The times, in the order of their columns and lines. */
const KEYS = ['firstResponse', 'solution'] as const;

/**
 * The Response and solution times card.
 *
 * @param props - The card's props.
 * @param props.report - The report's months, each with its times, and its time zone.
 * @returns The card.
 */
export default async function RequestsTimesCard({
  report,
}: {
  report: Pick<RequestsReport, 'months' | 'timeZone'>;
}) {
  const [t, tDuration, locale] = await Promise.all([
    getTranslations('admin.reports.requests'),
    getTranslations('common.duration'),
    getLocale(),
  ]);
  const words = {
    /**
     * A time in hours and minutes.
     *
     * @param minutes - The time, in minutes.
     * @returns It as the reader reads it, e.g. "1 h 30 min".
     */
    duration: (minutes: number) => tDuration('text', hoursAndMinutes(minutes)),
    none: t('none'),
  };
  /** The lines: the first response, beside the solution. */
  const series: ChartSeries[] = [
    { key: 'firstResponse', label: t('firstResponse'), colour: 'chart-1' },
    { key: 'solution', label: t('solution'), colour: 'chart-2' },
  ];
  return (
    <Card
      id="requests-times"
      title={t('timesTitle')}
      description={t('timesDescription', { zone: report.timeZone })}
      flush
    >
      <div className="flex flex-col gap-6 pb-2">
        <HowCounted
          rules={[t('timesRules.clock'), t('timesRules.firstResponse'), t('timesRules.solution')]}
        />
        {report.months.some(timesAnything) && (
          <div className="flex flex-col gap-4 px-4 sm:px-6">
            <ChartLegend series={series} />
            <LineChart
              name={t('timesGraphName')}
              series={series}
              points={monthPoints(report.months, locale, (row) => ({
                // In hours, along the axis; a month without a time has no value, so its line breaks.
                values: Object.fromEntries(
                  KEYS.flatMap((key) => {
                    const minutes = row[key];
                    return minutes === null ? [] : [[key, minutes / 60]];
                  }),
                ),
                shown: Object.fromEntries(
                  KEYS.map((key) => {
                    const minutes = row[key];
                    return [key, minutes === null ? words.none : words.duration(minutes)];
                  }),
                ),
              }))}
              locale={locale}
              unit="hour"
            />
          </div>
        )}
        <Table caption={t('timesCaption')} wide>
          <thead>
            <tr>
              <Th>{t('month')}</Th>
              {timeHeadCells({ firstResponse: t('firstResponse'), solution: t('solution') })}
            </tr>
          </thead>
          <tbody>
            {report.months.map((row) => (
              <Tr key={row.month}>
                <Td className="whitespace-nowrap">{formatMonth(row.month, locale)}</Td>
                {timeCells(row, words)}
              </Tr>
            ))}
          </tbody>
        </Table>
      </div>
    </Card>
  );
}
