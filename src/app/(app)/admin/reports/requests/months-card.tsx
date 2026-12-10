/**
 * @file The Requests report's card of months: the requests raised, solved,
 * cancelled and reopened in each month, and how many were open at its end,
 * this month first, with the menus that narrow the report to a company and
 * a type. Its text comes from `admin.reports.requests`.
 */
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import Card from '@/components/ui/card';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { formatMonth } from '@/lib/format';
import type { RequestsReport } from '@/server/reports';

import { requestCells, requestHeadCells } from './request-cells';

/**
 * The card of months: the Company and Type menus, and a table with a row per
 * month of the report. Its numbers aren't links, so on a phone its scroll
 * area takes focus itself (`wide`).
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
  return (
    <Card
      id="requests-months"
      title={t('monthsTitle')}
      description={t('monthsDescription', { zone: report.timeZone })}
      actions={filters}
      flush
    >
      <div className="pb-2">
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
