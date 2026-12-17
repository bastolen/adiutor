/**
 * @file Tests for the Details card of a task's page: its status (a label or
 * the control it's given), priority, due date, project and who created it.
 */
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TaskView } from '@/server/tasks';

import { testLocale } from '../../../../../tests/i18n/next-intl-mocks';
import TaskDetails from './task-details';

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-16T12:00:00Z'), toFake: ['Date'] });
  return () => vi.useRealTimers();
});

afterEach(() => {
  testLocale.current = 'en-US';
});

/**
 * A task as its page loads it.
 *
 * @param task - What differs from a task in progress without a due date.
 * @returns The task.
 */
function taskOf(task: Partial<TaskView> = {}): TaskView {
  return {
    reference: 'WR-12',
    title: 'Draw the banner',
    status: 'in_progress',
    priority: 'high',
    dueOn: null,
    description: { text: '', format: 'markdown', editedAt: null },
    createdBy: { userId: null, name: 'Sam Support', staff: true, isViewer: false, picture: null },
    assignees: [],
    subscribers: [],
    subscribed: false,
    createdAt: new Date('2026-12-15T09:00:00Z'),
    project: { key: 'WR', name: 'Website relaunch', archived: false },
    permissions: ['project:view'],
    history: { entries: [], total: 0, earlierChunks: 0 },
    ...task,
  };
}

/**
 * The value of one of the card's rows.
 *
 * @param term - The row's name.
 * @returns The value.
 */
function valueOf(term: string): HTMLElement {
  const value = screen.getByText(term, { selector: 'dt' }).nextElementSibling;
  if (!(value instanceof HTMLElement)) {
    throw new Error(`"${term}" has no value`);
  }
  return value;
}

/**
 * Renders the card, which is an async server component.
 *
 * @param props - Its props.
 */
async function renderDetails(props: Parameters<typeof TaskDetails>[0]) {
  render(await TaskDetails(props));
}

describe('TaskDetails', () => {
  it('shows the task’s details, without any control', async () => {
    await renderDetails({ task: taskOf() });

    expect(screen.getByRole('heading', { level: 2, name: 'Details' })).toBeInTheDocument();
    expect(valueOf('Status')).toHaveTextContent('In progress');
    expect(valueOf('Priority')).toHaveTextContent('High');
    expect(valueOf('Due date')).toHaveTextContent('No due date');
    expect(valueOf('Created')).toHaveTextContent('Sam Support');
    expect(valueOf('Created')).toHaveTextContent('Dec 15, 2026, 9:00 AM');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('links the project to its page', async () => {
    await renderDetails({ task: taskOf() });

    expect(screen.getByRole('link', { name: 'Website relaunch' })).toHaveAttribute(
      'href',
      '/projects/WR',
    );
  });

  it('shows the control it is given instead of the status', async () => {
    await renderDetails({ task: taskOf(), statusControl: <button type="button">Status</button> });

    expect(valueOf('Status')).toContainElement(screen.getByRole('button', { name: 'Status' }));
    expect(valueOf('Status')).not.toHaveTextContent('In progress');
  });

  it('shows the status when the page has no control for it', async () => {
    // A page that may not change the task passes `false` (`changes && …`) as readily as nothing.
    await renderDetails({ task: taskOf(), statusControl: false });

    expect(valueOf('Status')).toHaveTextContent('In progress');
  });

  it('says in words that a task still worked on is overdue', async () => {
    await renderDetails({ task: taskOf({ dueOn: '2026-12-14' }) });

    expect(valueOf('Due date')).toHaveTextContent('Overdue');
  });

  it('says nothing is overdue about a task that is done', async () => {
    await renderDetails({ task: taskOf({ dueOn: '2026-12-14', status: 'done' }) });

    expect(valueOf('Due date')).not.toHaveTextContent('Overdue');
  });

  it('links who created it for a reader who got their ID', async () => {
    await renderDetails({
      task: taskOf({
        createdBy: {
          userId: 'user-1',
          name: 'Sam Support',
          staff: true,
          isViewer: false,
          picture: null,
        },
      }),
    });

    expect(screen.getByRole('link', { name: 'Sam Support' })).toHaveAttribute(
      'href',
      '/admin/users/user-1',
    );
  });

  it.each([
    ['nl-NL', 'Gegevens', 'Deadline', 'Geen deadline'],
    ['es-ES', 'Datos', 'Fecha límite', 'Sin fecha límite'],
  ] as const)('speaks the reader’s language: %s', async (locale, title, due, none) => {
    testLocale.current = locale;
    await renderDetails({ task: taskOf() });

    expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    expect(valueOf(due)).toHaveTextContent(none);
  });
});
