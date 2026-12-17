/**
 * @file Tests for the Tasks card of a request's page: each linked task by
 * its number (a link to its page), title, project and status, with Remove
 * where the service allows it; nothing for a reader who can't link and sees
 * no task; Link a task and Turn into a task, a menu of the reader's projects
 * that open their new-task form with the request, until the service says
 * the request is full.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { RequestTaskLinkView, RequestTasksView } from '@/server/request-tasks';

import RequestTasks from './request-tasks';

vi.mock('./task-actions', () => ({
  linkTaskToRequestAction: vi.fn(),
  unlinkTaskFromRequestAction: vi.fn(),
}));

/** Two linked tasks: one the reader may unlink, one of a project they only see. */
const TASKS: RequestTaskLinkView[] = [
  {
    reference: 'WR-12',
    title: 'Fix the banner',
    status: 'in_progress',
    project: 'Website relaunch',
    mayRemove: true,
  },
  {
    reference: 'OPS-3',
    title: 'Check the mail server',
    status: 'done',
    project: 'Operations',
    mayRemove: false,
  },
];

/** The projects the staff member works on. */
const PROJECTS = [
  { key: 'WR', name: 'Website relaunch' },
  { key: 'OPS', name: 'Operations' },
];

/**
 * Renders the card.
 *
 * @param view - What the reader sees of the request's tasks.
 * @returns The card, or nothing.
 */
async function renderCard(view: Partial<RequestTasksView> = {}) {
  const card = await RequestTasks({
    request: 142,
    prefix: 'AD',
    view: { tasks: TASKS, projects: PROJECTS, full: false, ...view },
  });
  if (card) {
    render(card);
  }
  return card;
}

describe('RequestTasks', () => {
  it('lists each linked task by its number, title, project and status', async () => {
    await renderCard();

    expect(screen.getByRole('heading', { level: 2, name: 'Tasks' })).toBeInTheDocument();
    const items = within(screen.getByRole('list', { name: 'Linked tasks' })).getAllByRole(
      'listitem',
    );
    expect(items[0]).toHaveTextContent('WR-12 Fix the banner');
    expect(items[0]).toHaveTextContent('Website relaunch');
    expect(items[0]).toHaveTextContent('In progress');
    expect(items[1]).toHaveTextContent('Done');
    expect(screen.getByRole('link', { name: 'WR-12' })).toHaveAttribute('href', '/tasks/WR-12');
    expect(screen.getAllByRole('button', { name: /^Remove/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Remove the link to WR-12' })).toBeInTheDocument();
  });

  it('shows a reader who can’t link only the tasks they see, without controls', async () => {
    expect(await renderCard({ tasks: [], projects: [] })).toBeNull();

    await renderCard({ tasks: [{ ...TASKS[1] } as RequestTaskLinkView], projects: [] });
    expect(screen.getByRole('listitem')).toHaveTextContent('OPS-3');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('turns the request into a task in a project the reader picks', async () => {
    await renderCard({ tasks: [] });

    expect(screen.getByText('No tasks linked yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Turn into a task' }));
    expect(screen.getByRole('menuitem', { name: 'Operations' })).toHaveAttribute(
      'href',
      '/projects/OPS/tasks/new?request=AD-142',
    );
    expect(screen.getAllByRole('menuitem')).toHaveLength(2);
  });

  it('links a task by its number, the hint naming a project of the reader’s', async () => {
    await renderCard();

    await userEvent.click(screen.getByRole('button', { name: 'Link a task' }));
    const dialog = screen.getByRole('dialog', { name: 'Link a task' });
    expect(within(dialog).getByRole('textbox', { name: 'Task number' })).toBeRequired();
    expect(within(dialog).getByText('For example WR-12.')).toBeInTheDocument();
  });

  it('says a request is full, without a number, instead of offering another task', async () => {
    // Full counts the tasks the reader doesn't see too: two shown here.
    await renderCard({ full: true });

    expect(
      screen.getByText(
        'No more tasks can be linked to this request: it has as many as a request may have.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Link a task' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn into a task' })).not.toBeInTheDocument();
  });
});
