/**
 * @file Tests for the Files card of a task's page: nothing without files, a
 * row per file with its size and a link to the text it was sent with (the
 * description, the reader's own comment, someone else's, one further back
 * with the earlier chunks it needs, and someone without a name), five rows
 * until "Show all", and no Remove.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { TaskFileView, TaskPerson, TaskView } from '@/server/tasks';

import TaskFiles from './task-files';

/** The people who wrote comments: the reader, and a staff member. */
const CASEY: TaskPerson = {
  userId: null,
  name: 'Casey Client',
  staff: false,
  isViewer: true,
  picture: null,
};
const SAM: TaskPerson = { ...CASEY, name: 'Sam Support', staff: true, isViewer: false };

/** Two comments' IDs. */
const MINE = '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a01';
const OLDER = '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a02';

/**
 * A file on the task.
 *
 * @param n - Which one, for its ID and name.
 * @param comment - The comment it was sent with; the description's by default.
 * @returns The file.
 */
function fileOf(n: number, comment: TaskFileView['comment'] = null): TaskFileView {
  return {
    id: `019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6b${String(n).padStart(2, '0')}`,
    name: `file-${n}.log`,
    size: 2_000,
    preview: false,
    comment,
  };
}

/**
 * Renders the card, which is an async server component.
 *
 * @param files - The task's files.
 * @returns What rendering gave.
 */
async function renderCard(files: TaskFileView[]) {
  return render(await TaskFiles({ task: { reference: 'WR-12', files } as TaskView }));
}

describe('TaskFiles', () => {
  it('shows nothing for a task without files', async () => {
    const { container } = await renderCard([]);
    expect(container).toBeEmptyDOMElement();
  });

  it('lists each file with its size and a link to the text it was sent with', async () => {
    const at = new Date('2026-12-03T10:00:00Z');
    await renderCard([
      fileOf(1),
      fileOf(2, { id: MINE, author: CASEY, at, earlier: 0 }),
      fileOf(3, { id: OLDER, author: SAM, at, earlier: 2 }),
      fileOf(4, { id: OLDER, author: { ...SAM, name: null }, at, earlier: 2 }),
    ]);

    expect(screen.getByRole('heading', { name: 'Files (4)' })).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Files on this task' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent('2 kB');
    expect(within(list).getByRole('link', { name: 'Description' })).toHaveAttribute(
      'href',
      '/tasks/WR-12#task-description',
    );
    expect(within(list).getByRole('link', { name: 'Your comment, Dec 3, 2026' })).toHaveAttribute(
      'href',
      `/tasks/WR-12#comment-${MINE}`,
    );
    // A comment further back than the page shows: the address asks for the chunks it's in.
    expect(
      within(list).getByRole('link', { name: 'Comment by Sam Support, Dec 3, 2026' }),
    ).toHaveAttribute('href', `/tasks/WR-12?earlier=2#comment-${OLDER}`);
    expect(
      within(list).getByRole('link', { name: 'Comment by Someone, Dec 3, 2026' }),
    ).toBeVisible();
    // Without a viewer around it, a row downloads its file; nothing removes one from here.
    expect(within(list).getByRole('link', { name: 'Download file-1.log, 2 kB' })).toHaveAttribute(
      'href',
      `/attachments/${fileOf(1).id}`,
    );
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
  });

  it('shows five files, then the rest when asked', async () => {
    await renderCard([1, 2, 3, 4, 5, 6, 7].map((n) => fileOf(n)));

    expect(screen.getByRole('heading', { name: 'Files (7)' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Files on this task' })).getAllByRole('listitem'),
    ).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Show all 7 files' })).toBeInTheDocument();
  });
});
