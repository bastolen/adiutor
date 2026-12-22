/**
 * @file The hours report's card of companies (decisions 0066 and 0068): the
 * hours reserved for each company and the time logged on its requests, counted
 * and not counted, in the report's 12 months or the one chosen in its Month
 * menu (`?month=`), with the time on internal requests in a row of its own
 * at the foot. Each company links to its Hours tab. For the staff who keep
 * reserved hours, a link downloads the time of the period as a CSV file
 * (`time/route.ts`). Its text comes from `admin.reports.hours`.
 */
import { getLocale, getTranslations } from 'next-intl/server';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import DownloadLink from '@/components/ui/download-link';
import FilterMenu from '@/components/ui/filter-menu';
import { paginationFooter } from '@/components/ui/pagination';
import SortMenu from '@/components/ui/sort-menu';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import TextLink from '@/components/ui/text-link';
import { hoursAndMinutes } from '@/lib/calendar';
import { formatMonth } from '@/lib/format';
import type { TableLinks } from '@/lib/tables/page-url';
import type { HoursCompanySort } from '@/lib/tables/tables';
import type { HoursReport } from '@/server/hours';

import { hoursCells, hoursHeadCells } from './hours-cells';

/**
 * The address of the file of time: of one month, or of every month of the report.
 *
 * @param month - The month, or `null`.
 * @returns The address.
 */
export function timeFilePath(month: string | null): string {
  return month === null
    ? '/admin/reports/hours/time'
    : `/admin/reports/hours/time?${new URLSearchParams({ month }).toString()}`;
}

/**
 * The card of companies: the Month menu and the Sort menu, a table with a
 * row per company (one page of them) and, at its foot, the internal requests
 * and the companies deleted for good,
 * the pagination, and the download for those who keep reserved hours.
 *
 * @param props - Component props.
 * @param props.report - The report.
 * @param props.table - The companies table's links.
 */
export default async function HoursCompaniesCard({
  report,
  table,
}: {
  report: Pick<
    HoursReport,
    'companies' | 'internal' | 'deletedCompanies' | 'months' | 'period' | 'mayExport'
  >;
  table: TableLinks<HoursCompanySort>;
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
  const { companies, internal, deletedCompanies, period } = report;
  const which = {
    period: period.month === null ? 'all' : 'one',
    month: period.month === null ? '' : formatMonth(period.month, locale),
  };
  const hasRows = companies.total > 0 || internal !== null || deletedCompanies !== null;
  return (
    <Card
      id={table.section}
      title={t('companiesTitle')}
      description={t('companiesDescription', which)}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <FilterMenu
            label={t('monthFilter')}
            menuLabel={t('monthMenu')}
            options={[
              {
                value: '',
                label: t('allMonths'),
                href: table.withParams({ month: undefined }),
                current: period.month === null,
              },
              ...report.months.map(({ month }) => ({
                value: month,
                label: formatMonth(month, locale),
                href: table.withParams({ month }),
                current: month === period.month,
              })),
            ]}
          />
          {companies.total > 0 && (
            <SortMenu label={t('companiesRows')} options={table.sortOptions()} />
          )}
        </div>
      }
      flush
      footer={paginationFooter(table, companies, t('companiesRows'))}
    >
      {hasRows ? (
        <Table caption={table.caption(t('companiesCaption'), companies)}>
          <thead>
            <tr>
              <Th aria-sort={table.ariaSort('name')}>{t('company')}</Th>
              {hoursHeadCells({
                reserved: t('reserved'),
                logged: t('logged'),
                counted: t('counted'),
                notCounted: t('notCounted'),
              })}
            </tr>
          </thead>
          <tbody>
            {companies.items.map((row) => (
              <Tr key={row.id}>
                <Td className="wrap-anywhere">
                  <span className="flex flex-wrap items-center gap-2">
                    <TextLink href={`/companies/${encodeURIComponent(row.slug)}/hours`} standalone>
                      {row.name}
                    </TextLink>
                    {row.deactivated && <Badge>{t('deactivated')}</Badge>}
                  </span>
                </Td>
                {hoursCells(row, words)}
              </Tr>
            ))}
          </tbody>
          {(internal !== null || deletedCompanies !== null) && (
            <tfoot>
              {internal !== null && (
                <Tr>
                  <Td className="wrap-anywhere">{t('internal')}</Td>
                  {hoursCells(internal, words)}
                </Tr>
              )}
              {deletedCompanies !== null && (
                <Tr>
                  <Td className="wrap-anywhere">{t('deletedCompanies')}</Td>
                  {hoursCells(deletedCompanies, words)}
                </Tr>
              )}
            </tfoot>
          )}
        </Table>
      ) : (
        <p className="px-4 pb-4 text-sm text-muted-foreground sm:px-6">
          {t('companiesEmpty', which)}
        </p>
      )}
      {report.mayExport && hasRows && (
        <p className="px-4 py-3 sm:px-6">
          <DownloadLink href={timeFilePath(period.month)}>{t('downloadTime', which)}</DownloadLink>
        </p>
      )}
    </Card>
  );
}
