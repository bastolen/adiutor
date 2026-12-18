/**
 * @file Tests for the Details card of a task's page: its status (a label or
 * the control it's given), who it's assigned to and who's subscribed (with
 * the buttons it's given), priority, due date, project and who created it.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TaskPerson, TaskView } from '@/server/tasks';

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
    estimateMinutes: null,
    time: { entries: [], totalMinutes: 0, mayLog: false, mayLogForOthers: false },
    milestone: null,
    labels: [],
    choices: null,
    description: { text: '', format: 'markdown', editedAt: null },
    createdBy: { userId: null, name: 'Sam Support', staff: true, isViewer: false, picture: null },
    assignees: [],
    subscribers: [],
    subscribed: false,
    parent: null,
    subtasks: [],
    checklist: [],
    links: [],
    createdAt: new Date('2026-12-15T09:00:00Z'),
    project: { key: 'WR', name: 'Website relaunch', archived: false },
    permissions: ['project:view'],
    files: [],
    history: { entries: [], total: 0, earlierChunks: 0 },
    ...task,
  };
}

/**
 * Someone on the task, as someone at a company reads them.
 *
 * @param name - Their name, or `null` for none.
 * @param is - What differs from someone at a company who isn't the reader.
 * @returns The person.
 */
const person = (name: string | null, is: Partial<TaskPerson> = {}): TaskPerson => ({
  userId: null,
  name,
  staff: false,
  isViewer: false,
  picture: null,
  ...is,
});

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

  it.each<[string, Partial<TaskView>, string]>([
    ['nothing logged and no estimate', {}, 'No estimate'],
    ['an estimate and nothing logged', { estimateMinutes: 300 }, '5 h estimated'],
    [
      'time logged and no estimate',
      { time: { entries: [], totalMinutes: 200, mayLog: false, mayLogForOthers: false } },
      '3 h 20 min logged',
    ],
    [
      'time logged against an estimate',
      {
        estimateMinutes: 300,
        time: { entries: [], totalMinutes: 200, mayLog: false, mayLogForOthers: false },
      },
      '3 h 20 min of 5 h estimated',
    ],
    [
      'more time logged than estimated',
      {
        estimateMinutes: 60,
        time: { entries: [], totalMinutes: 120, mayLog: false, mayLogForOthers: false },
      },
      '2 h of 1 h estimated, 1 h over',
    ],
  ])('says how much time there is with %s', async (_, task, text) => {
    await renderDetails({ task: taskOf(task) });

    expect(valueOf('Time')).toHaveTextContent(text);
  });

  it('names a subtask’s parent first, with a link to its page', async () => {
    await renderDetails({ task: taskOf({ parent: { reference: 'WR-3', title: 'Relaunch' } }) });

    expect(screen.getAllByRole('term')[0]).toHaveTextContent('Parent task');
    expect(valueOf('Parent task')).toHaveTextContent('WR-3 Relaunch');
    expect(screen.getByRole('link', { name: 'WR-3' })).toHaveAttribute('href', '/tasks/WR-3');
  });

  it('has no parent task row for a task of its own', async () => {
    await renderDetails({ task: taskOf() });

    expect(screen.queryByText('Parent task')).not.toBeInTheDocument();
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

  it('says when nobody is assigned or subscribed yet', async () => {
    await renderDetails({ task: taskOf() });

    expect(valueOf('Assigned to')).toHaveTextContent('Not assigned yet');
    expect(valueOf('Subscribers')).toHaveTextContent('Nobody yet');
  });

  it('lists who it’s assigned to by name, “You” for the reader, linked for the staff', async () => {
    await renderDetails({
      task: taskOf({
        assignees: [
          person('Casey Client', { isViewer: true }),
          person('Sam Support', { staff: true, userId: 'user-1' }),
          person(null),
        ],
      }),
    });

    const items = within(valueOf('Assigned to')).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Casey Client'),
      expect.stringContaining('Sam Support'),
      expect.stringContaining('Someone'),
    ]);
    expect(items[0]).toHaveTextContent('You');
    expect(
      within(valueOf('Assigned to')).getByRole('link', { name: 'Sam Support' }),
    ).toHaveAttribute('href', '/admin/users/user-1');
  });

  it('shows the first subscribers as avatars, and every name behind its button', async () => {
    const user = userEvent.setup();
    const names = ['Ann', 'Ben', 'Cas', 'Dee', 'Eve', 'Fay'];
    await renderDetails({ task: taskOf({ subscribers: names.map((name) => person(name)) }) });

    const button = within(valueOf('Subscribers')).getByRole('button', {
      name: 'Show the 6 subscribers',
    });
    // Four avatars and how many more there are, for the eye only.
    expect(within(button).getAllByTitle(/^[A-F]/)).toHaveLength(4);
    expect(button).toHaveTextContent('+2');

    await user.click(button);

    const panel = screen.getByRole('dialog', { name: 'Subscribers' });
    expect(
      within(panel)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(names.map((name) => expect.stringContaining(name)));
  });

  it('puts the buttons it’s given with the people they change', async () => {
    await renderDetails({
      task: taskOf(),
      changeAssignees: <button type="button">Change assignees</button>,
      subscription: <button type="button">Subscribe</button>,
      changeSubscribers: <button type="button">Change subscribers</button>,
    });

    expect(within(valueOf('Assigned to')).getByRole('button')).toHaveAccessibleName(
      'Change assignees',
    );
    expect(
      within(valueOf('Subscribers'))
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Change subscribers', 'Subscribe']);
  });

  it('shows the milestone and the labels only once the task has them', async () => {
    await renderDetails({ task: taskOf() });

    expect(screen.queryByText('Milestone')).not.toBeInTheDocument();
    expect(screen.queryByText('Labels')).not.toBeInTheDocument();
  });

  it('shows the milestone with when it’s due and that it’s closed', async () => {
    await renderDetails({
      task: taskOf({
        milestone: { id: 'm-1', name: 'Beta release', dueOn: '2027-03-15', closed: true },
      }),
      milestoneMenu: <button type="button">Actions for the milestone</button>,
    });

    expect(valueOf('Milestone')).toHaveTextContent('Beta release');
    expect(valueOf('Milestone')).toHaveTextContent('Due Mon, Mar 15, 2027');
    expect(valueOf('Milestone')).toHaveTextContent('Closed');
    expect(within(valueOf('Milestone')).getByRole('button')).toHaveAccessibleName(
      'Actions for the milestone',
    );
  });

  it('shows an open milestone without a due date as its name alone', async () => {
    await renderDetails({
      task: taskOf({ milestone: { id: 'm-1', name: 'Beta release', dueOn: null, closed: false } }),
    });

    expect(valueOf('Milestone')).toHaveTextContent(/^Beta release$/);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the labels as badges, with the menu it’s given', async () => {
    await renderDetails({
      task: taskOf({
        labels: [
          { key: 'design', name: 'Design', tone: 'blue', archived: false },
          { key: 'old', name: 'Old', tone: 'grey', archived: true },
        ],
      }),
      labelsMenu: <button type="button">Actions for the labels</button>,
    });

    expect(
      within(valueOf('Labels'))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Design', 'Old']);
    expect(within(valueOf('Labels')).getByRole('button')).toHaveAccessibleName(
      'Actions for the labels',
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
