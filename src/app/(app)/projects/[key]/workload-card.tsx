/**
 * @file The Workload card of a project's Overview (decision 0094): each
 * person's open tasks by status, as a graph of bars above the table that
 * holds the numbers, with how many of them are overdue and how many are
 * open in all, and the open tasks assigned to nobody in the table's foot.
 * A task with several people counts for each of them. A person and every
 * number above 0 link to the Tasks list filtered by that person (and the
 * status, or overdue); someone without a name to show isn't linked, since
 * the list's Assignee filter has no name for them either, unless they're
 * the reader (`me`). Its text comes from `projects.overview.workload`, the
 * statuses' names from `tasks.status`.
 */
import { getLocale, getTranslations } from 'next-intl/server';

import Card from '@/components/ui/card';
import BarChart from '@/components/ui/charts/bar-chart';
import ChartLegend from '@/components/ui/charts/chart-legend';
import { axisName } from '@/components/ui/charts/points';
import type { ChartSeries } from '@/components/ui/charts/series';
import { paginationFooter } from '@/components/ui/pagination';
import SortMenu from '@/components/ui/sort-menu';
import { Table, Td, Th, Tr, ownRowCell } from '@/components/ui/table';
import TextLink from '@/components/ui/text-link';
import cn from '@/lib/cn';
import type { TableLinks } from '@/lib/tables/page-url';
import type { WorkloadSort } from '@/lib/tables/tables';
import type { ProjectWorkload, ProjectWorkloadCounts } from '@/server/tasks';

import YouBadge from '../../_people/you-badge';
import type { TasksLink } from './overview-links';

/** The counts a row has, in the order of their columns. */
const COLUMNS = ['todo', 'inProgress', 'inReview', 'overdue', 'open'] as const;

/** One of {@link COLUMNS}. */
type Column = (typeof COLUMNS)[number];

/** What each column asks the Tasks list for, besides the person: the status, or overdue ones. */
const COLUMN_FILTERS: Record<Column, Record<string, string>> = {
  todo: { status: 'todo' },
  inProgress: { status: 'in_progress' },
  inReview: { status: 'in_review' },
  overdue: { due: 'overdue' },
  // The open tasks are what the list starts on.
  open: {},
};

/** The name of each column in the count's label (`countLabel`'s `column` choice). */
const COLUMN_NAMES: Record<Column, string> = {
  todo: 'todo',
  inProgress: 'in_progress',
  inReview: 'in_review',
  overdue: 'overdue',
  open: 'open',
};

/**
 * The cells of a number column: tighter than a table's, so six columns fit a narrow card, with
 * the card's own room after the last one.
 */
const NUMBER_CELL = 'px-2 text-right tabular-nums last:pr-4 sm:px-3 sm:last:pr-6';

/** A person's name on a phone: a table that scrolls sideways there would else squeeze it to letters. */
const PERSON_WIDTH = 'max-sm:min-w-28';

/**
 * The workload card: a graph and a table of people (one page of them) with
 * its Sort menu and pagination, and the unassigned tasks at its foot.
 *
 * @param props - Component props.
 * @param props.workload - The project's workload.
 * @param props.table - The workload table's links.
 * @param props.tasksLink - Builds a link to the Tasks list with filters.
 */
export default async function WorkloadCard({
  workload,
  table,
  tasksLink,
}: {
  workload: ProjectWorkload;
  table: TableLinks<WorkloadSort>;
  tasksLink: TasksLink;
}) {
  const [t, tTasks, tSomeone, locale] = await Promise.all([
    getTranslations('projects.overview.workload'),
    getTranslations('tasks'),
    getTranslations('tasks.person'),
    getLocale(),
  ]);
  const numbers = new Intl.NumberFormat(locale);
  const { people, unassigned } = workload;
  const someone = tSomeone('someone');
  /**
   * One number of a row, a link to those tasks when it's above 0 and there's
   * a way to name the person to the list.
   *
   * @param counts - The row's counts.
   * @param column - The column.
   * @param person - Who the row is about: the list's Assignee value (`null` when the list can't
   *   name them), and the name the link's label gives.
   * @param person.assignee - The Assignee filter's value for the row.
   * @param person.name - The name for a screen reader, or `null` for those assigned to nobody.
   * @returns The cell's content.
   */
  const number = (
    counts: ProjectWorkloadCounts,
    column: Column,
    person: { assignee: string | null; name: string | null },
  ) => {
    const count = counts[column];
    const shown = numbers.format(count);
    if (count === 0) {
      return <span className="text-muted-foreground">{shown}</span>;
    }
    if (person.assignee === null) {
      return shown;
    }
    return (
      <TextLink
        href={tasksLink({ assignee: person.assignee, ...COLUMN_FILTERS[column] })}
        standalone
        aria-label={t('countLabel', {
          who: person.name === null ? 'nobody' : 'person',
          name: person.name ?? '',
          column: COLUMN_NAMES[column],
          count,
        })}
      >
        {shown}
      </TextLink>
    );
  };
  /** The graph's series: the open statuses, stacked into one bar per person. */
  const series: ChartSeries[] = [
    {
      key: 'todo',
      label: tTasks('status.label', { status: 'todo' }),
      colour: 'chart-1',
      stack: 'open',
    },
    {
      key: 'inProgress',
      label: tTasks('status.label', { status: 'in_progress' }),
      colour: 'chart-2',
      stack: 'open',
    },
    {
      key: 'inReview',
      label: tTasks('status.label', { status: 'in_review' }),
      colour: 'chart-3',
      stack: 'open',
    },
  ];
  /** The graph's points: the people on this page, in the table's order. */
  const points = people.items.map((row) => {
    const name = row.name ?? someone;
    return {
      key: row.key,
      label: axisName(name),
      title: name,
      values: { todo: row.todo, inProgress: row.inProgress, inReview: row.inReview },
      shown: {
        todo: numbers.format(row.todo),
        inProgress: numbers.format(row.inProgress),
        inReview: numbers.format(row.inReview),
      },
    };
  });
  return (
    <Card
      id={table.section}
      title={t('title')}
      description={t('description')}
      actions={people.total > 0 && <SortMenu label={t('rows')} options={table.sortOptions()} />}
      flush
      footer={paginationFooter(table, people, t('rows'))}
    >
      {people.total > 0 && (
        <div className="flex flex-col gap-4 px-4 pb-6 sm:px-6">
          <ChartLegend series={series} />
          <BarChart name={t('graphName')} series={series} points={points} locale={locale} lying />
        </div>
      )}
      <Table caption={table.caption(t('caption'), people)}>
        <thead>
          <tr>
            <Th aria-sort={table.ariaSort('name')}>{t('person')}</Th>
            <Th className={NUMBER_CELL}>{tTasks('status.label', { status: 'todo' })}</Th>
            <Th className={NUMBER_CELL}>{tTasks('status.label', { status: 'in_progress' })}</Th>
            <Th className={NUMBER_CELL}>{tTasks('status.label', { status: 'in_review' })}</Th>
            <Th aria-sort={table.ariaSort('overdue')} className={NUMBER_CELL}>
              {t('overdue')}
            </Th>
            <Th aria-sort={table.ariaSort('open')} className={NUMBER_CELL}>
              {t('open')}
            </Th>
          </tr>
        </thead>
        <tbody>
          {people.items.map((row) => {
            // The Assignee filter takes `me` for the reader, and a key only for someone with a name.
            let assignee: string | null = row.name === null ? null : row.key;
            if (row.you) {
              assignee = 'me';
            }
            const person = { assignee, name: row.name ?? someone };
            return (
              <Tr key={row.key}>
                <Td className={row.you ? ownRowCell : undefined}>
                  <span
                    className={cn('flex flex-wrap items-center gap-2 wrap-anywhere', PERSON_WIDTH)}
                  >
                    {assignee === null ? (
                      <span>{someone}</span>
                    ) : (
                      <TextLink href={tasksLink({ assignee })} standalone>
                        {row.name ?? someone}
                      </TextLink>
                    )}
                    {row.you && <YouBadge />}
                  </span>
                </Td>
                {COLUMNS.map((column) => (
                  <Td key={column} className={NUMBER_CELL}>
                    {number(row, column, person)}
                  </Td>
                ))}
              </Tr>
            );
          })}
        </tbody>
        <tfoot className="border-t border-border">
          <Tr>
            <Td className="wrap-anywhere">{t('unassigned')}</Td>
            {COLUMNS.map((column) => (
              <Td key={column} className={NUMBER_CELL}>
                {number(unassigned, column, { assignee: 'none', name: null })}
              </Td>
            ))}
          </Tr>
        </tfoot>
      </Table>
    </Card>
  );
}
