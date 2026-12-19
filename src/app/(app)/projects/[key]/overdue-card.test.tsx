/**
 * @file Tests for the Overview's Overdue card: the tasks it shows as lines
 * (a link to each), the link to the whole list only when there are more
 * than it shows, and what it says when nothing is overdue.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import translator from '@/lib/i18n/translator';
import type { TaskSubtaskView } from '@/server/tasks';

import OverdueCard from './overdue-card';
import tasksLinkFor from './overview-links';

/** The links of the project "WR". */
const tasksLink = tasksLinkFor('WR', translator('en-US', 'tables'));

/**
 * An overdue task.
 *
 * @param number - Its number in the project.
 * @returns The task.
 */
function overdueTask(number: number): TaskSubtaskView {
  return {
    reference: `WR-${number}`,
    title: `Draw banner ${number}`,
    status: 'in_progress',
    priority: 'high',
    dueOn: '2000-01-03',
    assignees: [],
  };
}

describe('OverdueCard', () => {
  it('lists the tasks without a link to the rest when they are all there', async () => {
    render(
      await OverdueCard({
        overdue: { total: 2, tasks: [overdueTask(1), overdueTask(2)] },
        timeZone: 'UTC',
        tasksLink,
      }),
    );

    const list = screen.getByRole('list', { name: 'Overdue tasks' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByRole('link', { name: 'WR-1' })).toHaveAttribute('href', '/tasks/WR-1');
    expect(list).toHaveTextContent('Draw banner 2');
    expect(screen.queryByRole('link', { name: /See all/ })).not.toBeInTheDocument();
  });

  it('links to every overdue task when the card shows only the first ones', async () => {
    render(
      await OverdueCard({
        overdue: { total: 12, tasks: [1, 2, 3, 4, 5].map(overdueTask) },
        timeZone: 'UTC',
        tasksLink,
      }),
    );

    expect(screen.getByRole('link', { name: 'See all 12 overdue tasks' })).toHaveAttribute(
      'href',
      '/projects/WR/tasks?due=overdue',
    );
  });

  it('says nothing is overdue', async () => {
    render(await OverdueCard({ overdue: { total: 0, tasks: [] }, timeZone: 'UTC', tasksLink }));

    expect(screen.getByText('Nothing is overdue.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});
