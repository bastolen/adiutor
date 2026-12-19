/**
 * @file Tests for the Overview's Workload card: the graph's name and legend,
 * a row per person with the counts, the reader's own row (You, linked with
 * `assignee=me`), someone without a name who isn't linked, numbers above 0
 * linked with their person and status (a 0 is plain text), the Not assigned
 * row, and no graph or Sort menu without people.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import translator from '@/lib/i18n/translator';
import { createPageUrl } from '@/lib/tables/page-url';
import { PROJECT_WORKLOAD_TABLE } from '@/lib/tables/tables';
import type { ProjectWorkload, ProjectWorkloadRow } from '@/server/tasks';

import tasksLinkFor from './overview-links';
import WorkloadCard from './workload-card';

/** The workload table's links in its default state. */
const TABLE = createPageUrl('/projects/WR', {}, translator('en-US', 'tables')).table(
  PROJECT_WORKLOAD_TABLE,
  { sort: 'open', dir: 'desc', page: 1, size: 25 },
);

/** The links of the project "WR". */
const tasksLink = tasksLinkFor('WR', translator('en-US', 'tables'));

/**
 * A person on the workload.
 *
 * @param values - What differs from someone with one task to do.
 * @returns The row.
 */
function personOf(values: Partial<ProjectWorkloadRow>): ProjectWorkloadRow {
  return {
    key: 'ann-key',
    name: 'Ann Support',
    you: false,
    todo: 1,
    inProgress: 0,
    inReview: 0,
    overdue: 0,
    open: 1,
    ...values,
  };
}

/**
 * Renders the card.
 *
 * @param items - The people on the page.
 * @param unassigned - What differs from nothing unassigned.
 */
async function renderCard(
  items: ProjectWorkloadRow[],
  unassigned: Partial<ProjectWorkload['unassigned']> = {},
) {
  render(
    await WorkloadCard({
      workload: {
        people: { items, total: items.length, page: 1, size: 25 },
        unassigned: { todo: 0, inProgress: 0, inReview: 0, overdue: 0, open: 0, ...unassigned },
      },
      table: TABLE,
      tasksLink,
    }),
  );
}

describe('WorkloadCard', () => {
  it('draws the open tasks per person by status and names the table that has the numbers', async () => {
    await renderCard([personOf({})]);

    expect(
      screen.getByRole('application', {
        name: 'Open tasks per person, by status. The table below has the numbers.',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('list')).toHaveTextContent('To doIn progressIn review');
    expect(screen.getByText('Workload')).toBeInTheDocument();
    expect(
      screen.getByText(/A task with several people counts for each of them/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sort/ })).toBeInTheDocument();
  });

  it('lists each person with their counts, linked to their tasks by status', async () => {
    await renderCard([
      personOf({ todo: 2, inProgress: 1, overdue: 1, open: 3 }),
      personOf({
        key: 'you-key',
        name: 'Adiutor Tests Owner',
        you: true,
        todo: 0,
        inProgress: 4,
        open: 4,
      }),
    ]);

    const table = screen.getByRole('table', { name: /^Open tasks per person/ });
    const [, ann, you] = within(table).getAllByRole('row');
    expect(within(ann ?? document.body).getByRole('link', { name: 'Ann Support' })).toHaveAttribute(
      'href',
      '/projects/WR/tasks?assignee=ann-key',
    );
    expect(
      within(ann ?? document.body).getByRole('link', { name: 'Ann Support: 2 tasks to do' }),
    ).toHaveAttribute('href', '/projects/WR/tasks?assignee=ann-key&status=todo');
    expect(
      within(ann ?? document.body).getByRole('link', { name: 'Ann Support: 1 task in progress' }),
    ).toHaveAttribute('href', '/projects/WR/tasks?assignee=ann-key&status=in_progress');
    expect(
      within(ann ?? document.body).getByRole('link', { name: 'Ann Support: 1 overdue task' }),
    ).toHaveAttribute('href', '/projects/WR/tasks?assignee=ann-key&due=overdue');
    expect(
      within(ann ?? document.body).getByRole('link', { name: 'Ann Support: 3 open tasks' }),
    ).toHaveAttribute('href', '/projects/WR/tasks?assignee=ann-key');
    // Nothing in review: a 0 is text, not a link.
    expect(within(ann ?? document.body).getAllByRole('link')).toHaveLength(5);
    expect(ann).not.toHaveTextContent('You');

    // The reader's own row is marked and linked with `me`.
    expect(you).toHaveTextContent('You');
    expect(
      within(you ?? document.body).getByRole('link', { name: 'Adiutor Tests Owner' }),
    ).toHaveAttribute('href', '/projects/WR/tasks?assignee=me');
    expect(
      within(you ?? document.body).getByRole('link', { name: /4 tasks in progress/ }),
    ).toHaveAttribute('href', '/projects/WR/tasks?assignee=me&status=in_progress');
  });

  it('names someone without a name as Someone and links nothing on their row', async () => {
    await renderCard([personOf({ key: 'x-key', name: null, todo: 2, open: 2 })]);

    const table = screen.getByRole('table', { name: /^Open tasks per person/ });
    const [, row] = within(table).getAllByRole('row');
    expect(row).toHaveTextContent('Someone');
    expect(row).toHaveTextContent('Someone20002');
    expect(within(row ?? document.body).queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows the Not assigned row, linked the same way', async () => {
    await renderCard([personOf({})], { todo: 3, overdue: 1, open: 3 });

    const table = screen.getByRole('table', { name: /^Open tasks per person/ });
    const rows = within(table).getAllByRole('row');
    const last = rows[rows.length - 1] ?? document.body;
    expect(last).toHaveTextContent('Not assigned');
    expect(within(last).getByRole('link', { name: 'Not assigned: 3 tasks to do' })).toHaveAttribute(
      'href',
      '/projects/WR/tasks?assignee=none&status=todo',
    );
    expect(
      within(last).getByRole('link', { name: 'Not assigned: 1 overdue task' }),
    ).toHaveAttribute('href', '/projects/WR/tasks?assignee=none&due=overdue');
    expect(within(last).getAllByRole('link')).toHaveLength(3);
  });

  it('has no graph and no Sort menu when nobody has an open task', async () => {
    await renderCard([], { todo: 2, open: 2 });

    expect(screen.queryByRole('application')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sort/ })).not.toBeInTheDocument();
    expect(screen.getByText('Not assigned')).toBeInTheDocument();
  });
});
