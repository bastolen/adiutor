/**
 * @file Tests for the Overview's Tasks card: a count per status in the
 * order of the statuses, linked to the Tasks list in that status while it's
 * above 0, and for a project without tasks a note with "New task" only for
 * whoever may create one now.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ProjectPermission } from '@/lib/authz/projects';
import translator from '@/lib/i18n/translator';
import type { Actor } from '@/server/actor';

import tasksLinkFor from './overview-links';
import OverviewTasksCard from './overview-tasks-card';

/** The links of the project "WR". */
const tasksLink = tasksLinkFor('WR', translator('en-US', 'tables'));

/** Someone at a company. */
const worker = { id: 'user-1', signedInAs: null } as Actor;

/** What someone who works on the project may do there. */
const WORKS: ProjectPermission[] = ['project:view', 'project:comment', 'project:work'];

/** The counts of a project with tasks. */
const COUNTS = {
  statuses: { todo: 1200, in_progress: 3, in_review: 0, done: 5, cancelled: 0 },
  total: 1208,
};

/** The counts of a project without tasks. */
const NONE = {
  statuses: { todo: 0, in_progress: 0, in_review: 0, done: 0, cancelled: 0 },
  total: 0,
};

/**
 * Renders the card.
 *
 * @param options - What differs from a reader who works on an active project with tasks.
 * @param options.overview - The counts.
 * @param options.permissions - What the reader may do there.
 * @param options.archived - Whether the project is archived.
 * @param options.actor - The reader.
 */
async function renderCard({
  overview = COUNTS,
  permissions = WORKS,
  archived = false,
  actor = worker,
}: {
  overview?: typeof COUNTS;
  permissions?: ProjectPermission[];
  archived?: boolean;
  actor?: Actor;
} = {}) {
  render(
    await OverviewTasksCard({
      projectKey: 'WR',
      archived,
      permissions: new Set(permissions),
      actor,
      overview,
      tasksLink,
    }),
  );
}

describe('OverviewTasksCard', () => {
  it('counts each status in order, linking the ones above 0 to the list in that status', async () => {
    await renderCard();

    const list = screen.getByRole('list', { name: 'Tasks per status' });
    expect(list).toHaveTextContent('1,200 To do3 In progress0 In review5 Done0 Cancelled');
    expect(screen.getByRole('link', { name: '1,200 To do' })).toHaveAttribute(
      'href',
      '/projects/WR/tasks?status=todo',
    );
    expect(screen.getByRole('link', { name: '5 Done' })).toHaveAttribute(
      'href',
      '/projects/WR/tasks?status=done',
    );
    // A 0 is text, not a link.
    expect(screen.getAllByRole('link')).toHaveLength(3);
    expect(screen.queryByRole('link', { name: /In review/ })).not.toBeInTheDocument();
    expect(screen.queryByText('No tasks yet.')).not.toBeInTheDocument();
  });

  it('says there are no tasks and offers New task to whoever may create one', async () => {
    await renderCard({ overview: NONE });

    expect(screen.getByText('No tasks yet.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New task' })).toHaveAttribute(
      'href',
      '/projects/WR/tasks/new',
    );
  });

  it('offers no New task to someone who only reads the project', async () => {
    await renderCard({ overview: NONE, permissions: ['project:view'] });
    expect(screen.getByText('No tasks yet.')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('offers no New task in an archived project', async () => {
    await renderCard({ overview: NONE, archived: true });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('offers no New task while signed in as someone', async () => {
    await renderCard({
      overview: NONE,
      actor: { id: 'user-1', signedInAs: { id: 'staff-1' } } as unknown as Actor,
    });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
