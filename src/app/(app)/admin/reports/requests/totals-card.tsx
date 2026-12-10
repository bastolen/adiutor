/**
 * @file The Requests report's card of totals: the requests of each request
 * type and of each company in the report's 12 months or the one chosen in
 * its Month menu (`?month=`), and how many were open at the end, with the
 * internal requests in a row of their own at the companies' foot. The
 * companies' table shows while the report covers every company; each
 * company links to its requests. Its text comes from
 * `admin.reports.requests`.
 */
import { getLocale, getTranslations } from 'next-intl/server';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import FilterMenu from '@/components/ui/filter-menu';
import { paginationFooter } from '@/components/ui/pagination';
import SortMenu from '@/components/ui/sort-menu';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import TextLink from '@/components/ui/text-link';
import { hoursAndMinutes } from '@/lib/calendar';
import { formatMonth } from '@/lib/format';
import type { TableLinks } from '@/lib/tables/page-url';
import type { RequestsCompanySort } from '@/lib/tables/tables';
import type { RequestsReport } from '@/server/reports';

import { requestCells, requestHeadCells, timeCells, timeHeadCells } from './request-cells';

/**
 * The card of totals: the Month menu and, with the companies, the Sort
 * menu; a table with a row per request type, a table with a row per company
 * (one page of them) and the internal requests at its foot, and the
 * companies' pagination.
 *
 * @param props - Component props.
 * @param props.report - The report.
 * @param props.table - The companies table's links, which the Month menu's links keep.
 */
export default async function RequestsTotalsCard({
  report,
  table,
}: {
  report: Pick<RequestsReport, 'companies' | 'internal' | 'months' | 'period' | 'types'>;
  table: TableLinks<RequestsCompanySort>;
}) {
  const [t, tDuration, locale] = await Promise.all([
    getTranslations('admin.reports.requests'),
    getTranslations('common.duration'),
    getLocale(),
  ]);
  const words = {
    /**
     * A number as the reader reads it.
     *
     * @param count - The number.
     * @returns It, e.g. "1,200".
     */
    count: (count: number) => t('count', { count }),
    /**
     * A time in hours and minutes.
     *
     * @param minutes - The time, in minutes.
     * @returns It as the reader reads it, e.g. "1 h 30 min".
     */
    duration: (minutes: number) => tDuration('text', hoursAndMinutes(minutes)),
    none: t('none'),
  };
  const { companies, internal, period, types } = report;
  const which = {
    period: period.month === null ? 'all' : 'one',
    month: period.month === null ? '' : formatMonth(period.month, locale),
  };
  const headings = [
    ...requestHeadCells({
      raised: t('raised'),
      solved: t('solved'),
      cancelled: t('cancelled'),
      reopened: t('reopened'),
      openAtEnd: t('openAtEnd'),
    }),
    ...timeHeadCells({ firstResponse: t('firstResponse'), solution: t('solution') }),
  ];
  // The companies' table, while the report covers every company and has a row for it.
  const companyRows =
    companies !== null && (companies.total > 0 || internal !== null) ? companies : null;
  return (
    <Card
      id={table.section}
      title={t('totalsTitle')}
      description={
        companies === null ? t('totalsDescriptionTypes', which) : t('totalsDescription', which)
      }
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
          {companies !== null && companies.total > 0 && (
            <SortMenu label={t('companiesRows')} options={table.sortOptions()} />
          )}
        </div>
      }
      flush
      footer={
        companies === null ? undefined : paginationFooter(table, companies, t('companiesRows'))
      }
    >
      {types.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted-foreground sm:px-6">{t('totalsEmpty', which)}</p>
      ) : (
        <div className="flex flex-col gap-6 pb-2">
          <Table caption={t('typesCaption')} wide>
            <thead>
              <tr>
                <Th>{t('type')}</Th>
                {headings}
              </tr>
            </thead>
            <tbody>
              {types.map((row) => (
                <Tr key={row.key}>
                  <Td className="wrap-anywhere">{row.name}</Td>
                  {requestCells(row, words)}
                  {timeCells(row, words)}
                </Tr>
              ))}
            </tbody>
          </Table>
          {companyRows && (
            <Table caption={table.caption(t('companiesCaption'), companyRows)}>
              <thead>
                <tr>
                  <Th aria-sort={table.ariaSort('name')}>{t('company')}</Th>
                  {headings}
                </tr>
              </thead>
              <tbody>
                {companyRows.items.map((row) => (
                  <Tr key={row.id}>
                    <Td className="wrap-anywhere">
                      <span className="flex flex-wrap items-center gap-2">
                        <TextLink href={`/companies/${encodeURIComponent(row.slug)}`} standalone>
                          {row.name}
                        </TextLink>
                        {row.deactivated && <Badge>{t('deactivated')}</Badge>}
                      </span>
                    </Td>
                    {requestCells(row, words)}
                    {timeCells(row, words)}
                  </Tr>
                ))}
              </tbody>
              {internal !== null && (
                <tfoot>
                  <Tr>
                    <Td className="wrap-anywhere">{t('internal')}</Td>
                    {requestCells(internal, words)}
                    {timeCells(internal, words)}
                  </Tr>
                </tfoot>
              )}
            </Table>
          )}
        </div>
      )}
    </Card>
  );
}
