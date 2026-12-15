/**
 * @file An SLA report as a card (decision 0061): how many response and
 * resolution deadlines were met and missed, per month (this month first) and
 * per request type, with the share met in time. Every number above zero
 * links to the list of the requests it counts. The company's SLA tab and the
 * staff's Reports page show it. Its text comes from `slas.report`.
 */
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import Card from '@/components/ui/card';
import BarChart from '@/components/ui/charts/bar-chart';
import ChartLegend from '@/components/ui/charts/chart-legend';
import { monthPoints } from '@/components/ui/charts/points';
import type { ChartSeries } from '@/components/ui/charts/series';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import TextLink from '@/components/ui/text-link';
import { formatMonth } from '@/lib/format';
import {
  DEADLINE_KINDS,
  type DeadlineKind,
  metShare,
  reportOutcome,
  type ReportResult,
} from '@/lib/slas';
import type { ReportRow, SlaReport } from '@/server/slas';

import HowCounted from '../_reports/how-counted';

/** The results a report counts, in its columns' order. */
const RESULTS: readonly ReportResult[] = ['met', 'missed'];

/**
 * Props for {@link SlaReportCard}.
 */
interface SlaReportCardProps {
  /** The card's ID, for a link back to it (unique across pages). */
  id: string;
  /** The report. */
  report: SlaReport;
  /** The list the numbers link to: `/requests`, or a company's own list. */
  listPath: string;
  /** What the links always carry, e.g. the company the staff chose on the Reports page. */
  listParams?: Record<string, string | undefined>;
  /** The menus that narrow the report down (a type, a company), next to the heading. */
  filters?: ReactNode;
}

/**
 * The address of the list of the requests a number counts: every status, the
 * report's type, the outcome and, for a month's number, the month.
 *
 * @param listPath - The list.
 * @param params - What every link carries.
 * @returns The address.
 */
function listLink(listPath: string, params: Record<string, string | undefined>): string {
  const query = new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  return `${listPath}?${query.toString()}`;
}

/**
 * An SLA report as a card: a table of months and a table of request types,
 * each row with the response's and the resolution's met, missed and share met
 * in time. A number above zero is a link to the requests it counts, named in
 * full for screen readers; a share without any deadline is a dash.
 *
 * @param props - Component props.
 * @param props.id - The card's ID.
 * @param props.report - The report.
 * @param props.listPath - The list the numbers link to.
 * @param props.listParams - What the links always carry.
 * @param props.filters - The menus that narrow the report down.
 */
export default async function SlaReportCard({
  id,
  report,
  listPath,
  listParams = {},
  filters = null,
}: SlaReportCardProps) {
  const [t, locale] = await Promise.all([getTranslations('slas.report'), getLocale()]);
  // In the order the list's own links have them: the status first.
  const base = { status: 'all', ...listParams, type: report.type ?? undefined };
  /** The graphs' series: the deadlines met, with those missed on top. */
  const series: ChartSeries[] = RESULTS.map((result) => ({
    key: result,
    label: t(result),
    colour: result === 'met' ? 'success' : 'danger',
    stack: 'outcome',
  }));
  /** The most deadlines in a month, the top of both graphs' scale, so they compare at a glance. */
  const top = Math.max(
    0,
    ...report.months.flatMap((row) =>
      DEADLINE_KINDS.map((kind) => row[kind].met + row[kind].missed),
    ),
  );

  /**
   * The cells of one row: met, missed and the share met in time, for each deadline.
   *
   * @param row - The row's counts.
   * @param where - What a link narrows to besides the outcome (a month or a type), and how it's
   *   named for screen readers.
   * @param where.params - The link's parameters.
   * @param where.label - Names a count in full.
   * @returns The cells.
   */
  const cells = (
    row: ReportRow,
    where: {
      params: Record<string, string | undefined>;
      label: (count: number, kind: DeadlineKind, result: ReportResult) => string;
    },
  ) =>
    DEADLINE_KINDS.flatMap((kind) => {
      const share = metShare(row[kind].met, row[kind].missed);
      return [
        ...RESULTS.map((result) => {
          const count = row[kind][result];
          return (
            <Td key={`${kind}-${result}`} className="tabular-nums">
              {count > 0 ? (
                <TextLink
                  href={listLink(listPath, {
                    ...base,
                    outcome: reportOutcome(kind, result),
                    ...where.params,
                  })}
                >
                  <span aria-hidden="true">{t('count', { count })}</span>
                  <span className="sr-only">{where.label(count, kind, result)}</span>
                </TextLink>
              ) : (
                t('count', { count })
              )}
            </Td>
          );
        }),
        <Td key={`${kind}-share`} className="tabular-nums">
          {share === null ? (
            <>
              <span aria-hidden="true">—</span>
              <span className="sr-only">{t('noShare')}</span>
            </>
          ) : (
            t('share', { share })
          )}
        </Td>,
      ];
    });

  /**
   * The column groups and the two header rows: the deadlines over their three columns, then met,
   * missed and the share.
   *
   * @param first - The first column's heading: the month or the type.
   * @returns The header.
   */
  const head = (first: string) => (
    <>
      {/* The column groups the deadlines' headings span. */}
      <colgroup />
      {DEADLINE_KINDS.map((kind) => (
        <colgroup key={kind} span={3} />
      ))}
      <thead>
        <tr>
          <Th rowSpan={2}>{first}</Th>
          {DEADLINE_KINDS.map((kind) => (
            <Th key={kind} colSpan={3} scope="colgroup">
              {t('kind', { kind })}
            </Th>
          ))}
        </tr>
        <tr>
          {DEADLINE_KINDS.flatMap((kind) => [
            <Th key={`${kind}-met`}>{t('met')}</Th>,
            <Th key={`${kind}-missed`}>{t('missed')}</Th>,
            <Th key={`${kind}-share`}>{t('shareHeading')}</Th>,
          ])}
        </tr>
      </thead>
    </>
  );

  return (
    <Card
      id={id}
      title={t('title')}
      description={t('description', { zone: report.timeZone })}
      actions={filters}
      flush
    >
      <div className="flex flex-col gap-6 pb-2">
        <HowCounted
          rules={[t('rules.met'), t('rules.missed'), t('rules.ended'), t('rules.share')]}
        />
        {top > 0 ? (
          <div className="flex flex-col gap-4 px-4 sm:px-6">
            <ChartLegend series={series} />
            <div className="grid gap-6 md:grid-cols-2">
              {DEADLINE_KINDS.map((kind) => (
                <div key={kind} className="flex flex-col gap-2">
                  <h3 className="text-sm font-medium text-foreground">{t('kind', { kind })}</h3>
                  <BarChart
                    name={t('graphName', { kind })}
                    series={series}
                    points={monthPoints(report.months, locale, (row) => ({
                      values: { met: row[kind].met, missed: row[kind].missed },
                      shown: {
                        met: t('count', { count: row[kind].met }),
                        missed: t('count', { count: row[kind].missed }),
                      },
                    }))}
                    locale={locale}
                    max={top}
                  />
                </div>
              ))}
            </div>
          </div>
        ) : null}
        <Table caption={t('monthsCaption')} wide>
          {head(t('month'))}
          <tbody>
            {report.months.map((row) => {
              const month = formatMonth(row.month, locale);
              return (
                <Tr key={row.month}>
                  <Td className="whitespace-nowrap">{month}</Td>
                  {cells(row, {
                    params: { month: row.month },
                    /**
                     * Names a month's count in full.
                     *
                     * @param count - The count.
                     * @param kind - Which deadline.
                     * @param result - Met or missed.
                     * @returns The name.
                     */
                    label: (count, kind, result) =>
                      t('countInMonth', { count, kind, result, month }),
                  })}
                </Tr>
              );
            })}
          </tbody>
        </Table>
        <div className="flex flex-col gap-2">
          <h3 className="px-4 text-sm font-medium text-foreground sm:px-6">{t('typesTitle')}</h3>
          {report.types.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted-foreground sm:px-6">{t('noTypes')}</p>
          ) : (
            <Table caption={t('typesTitle')} wide>
              {head(t('type'))}
              <tbody>
                {report.types.map((row) => (
                  <Tr key={row.key}>
                    <Td className="wrap-anywhere">{row.name}</Td>
                    {cells(row, {
                      params: { type: row.key },
                      /**
                       * Names a type's count in full.
                       *
                       * @param count - The count.
                       * @param kind - Which deadline.
                       * @param result - Met or missed.
                       * @returns The name.
                       */
                      label: (count, kind, result) =>
                        t('countForType', { count, kind, result, type: row.name }),
                    })}
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
      </div>
    </Card>
  );
}
