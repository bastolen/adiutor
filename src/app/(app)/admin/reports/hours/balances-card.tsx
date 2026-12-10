/**
 * @file The hours report's card of what each company with a bundle has
 * left today (decision 0068): what's left (or over), marked Low or Used up
 * as the company's Hours tab marks it, and the hours of bundles that start
 * later. Each company links to its Hours tab. For the staff who keep
 * reserved hours, a link downloads every bundle as a CSV file
 * (`bundles/route.ts`). Its text comes from `admin.reports.hours` and
 * `companies.hours`.
 */
import { getTranslations } from 'next-intl/server';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import DownloadLink from '@/components/ui/download-link';
import { paginationFooter } from '@/components/ui/pagination';
import SortMenu from '@/components/ui/sort-menu';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import TextLink from '@/components/ui/text-link';
import { hoursAndMinutes } from '@/lib/calendar';
import type { TableLinks } from '@/lib/tables/page-url';
import type { HoursBalanceSort } from '@/lib/tables/tables';
import type { HoursBalanceRow, HoursReport } from '@/server/hours';

import { timeOrNone } from './hours-cells';

/** The address of the file of bundles. */
export const BUNDLES_FILE_PATH = '/admin/reports/hours/bundles';

/**
 * The card of balances: the Sort menu, a table with a row per company with
 * a bundle (one page of them), the pagination, and the download for those
 * who keep reserved hours.
 *
 * @param props - Component props.
 * @param props.report - The report.
 * @param props.table - The balances table's links.
 */
export default async function HoursBalancesCard({
  report,
  table,
}: {
  report: Pick<HoursReport, 'balances' | 'lowMinutes' | 'mayExport'>;
  table: TableLinks<HoursBalanceSort>;
}) {
  const [t, tHours, tDuration] = await Promise.all([
    getTranslations('admin.reports.hours'),
    getTranslations('companies.hours'),
    getTranslations('common.duration'),
  ]);
  /**
   * A time in hours and minutes.
   *
   * @param minutes - The time, in minutes.
   * @returns It as the reader reads it, e.g. "1 h 30 min".
   */
  const duration = (minutes: number) => tDuration('text', hoursAndMinutes(minutes));
  /**
   * What a company has left, in words: nothing before its first bundle
   * starts, else what's left or over with its mark.
   *
   * @param row - The company's balance.
   * @returns The cell's content.
   */
  const left = (row: HoursBalanceRow) =>
    row.started ? (
      <span className="flex flex-col items-end gap-0.5">
        <span className="whitespace-nowrap tabular-nums">
          {row.left < 0 ? t('over', { time: duration(-row.left) }) : duration(row.left)}
        </span>
        {row.level === 'low' && <Badge tone="warning">{tHours('low')}</Badge>}
        {row.level === 'usedUp' && <Badge tone="danger">{tHours('usedUp')}</Badge>}
      </span>
    ) : (
      <span className="text-muted-foreground">{t('notStarted')}</span>
    );
  const { balances } = report;
  return (
    <Card
      id={table.section}
      title={t('balancesTitle')}
      description={t('balancesDescription', { time: duration(report.lowMinutes) })}
      actions={
        balances.total > 0 && <SortMenu label={t('balancesRows')} options={table.sortOptions()} />
      }
      flush
      footer={paginationFooter(table, balances, t('balancesRows'))}
    >
      {balances.total > 0 ? (
        <Table caption={table.caption(t('balancesCaption'), balances)}>
          <thead>
            <tr>
              <Th aria-sort={table.ariaSort('name')}>{t('company')}</Th>
              <Th aria-sort={table.ariaSort('left')} className="text-right">
                {t('left')}
              </Th>
              <Th className="text-right">{t('upcoming')}</Th>
            </tr>
          </thead>
          <tbody>
            {balances.items.map((row) => (
              <Tr key={row.id}>
                <Td className="wrap-anywhere">
                  <span className="flex flex-wrap items-center gap-2">
                    <TextLink href={`/companies/${encodeURIComponent(row.slug)}/hours`} standalone>
                      {row.name}
                    </TextLink>
                    {row.deactivated && <Badge>{t('deactivated')}</Badge>}
                  </span>
                </Td>
                <Td className="text-right">{left(row)}</Td>
                <Td className="text-right whitespace-nowrap tabular-nums">
                  {timeOrNone(row.upcoming, { duration, none: t('none') })}
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      ) : (
        <p className="px-4 pb-4 text-sm text-muted-foreground sm:px-6">{t('balancesEmpty')}</p>
      )}
      {report.mayExport && (
        <p className="px-4 py-3 sm:px-6">
          <DownloadLink href={BUNDLES_FILE_PATH}>{t('downloadBundles')}</DownloadLink>
        </p>
      )}
    </Card>
  );
}
