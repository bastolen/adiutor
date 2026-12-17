/**
 * @file Tests for a task's files under its text: who removed a file shown by
 * name ("Someone" without one), and Remove only for a reader who may remove
 * the text's files, sending the task's reference.
 */
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import type { TaskAttachmentView, TaskPerson } from '@/server/tasks';

import renderInLocale from '../../../../../tests/i18n/render';
import { removeTaskAttachmentAction } from './actions';
import TaskAttachmentList from './task-attachment-list';

vi.mock('./actions', () => ({ removeTaskAttachmentAction: vi.fn() }));

/** The staff member who removed a file. */
const SAM: TaskPerson = {
  userId: null,
  name: 'Sam Support',
  staff: true,
  isViewer: false,
  picture: null,
};

/**
 * A text's files: a screenshot, and a log that was removed.
 *
 * @param mayRemove - Whether the reader may remove them.
 * @param remover - Who removed the log.
 * @returns The files.
 */
function filesOf(mayRemove: boolean, remover: TaskPerson = SAM): TaskAttachmentView[] {
  return [
    {
      id: '0197a3b2-7c41-7e2a-9f10-5b6c7d8e9f3a',
      name: 'error.png',
      size: 240_000,
      preview: true,
      mayRemove,
      removed: null,
    },
    {
      id: '0197a3b2-7c41-7e2a-9f10-5b6c7d8e9f3b',
      name: 'password.txt',
      size: 15,
      preview: false,
      mayRemove: false,
      removed: { by: remover, at: new Date('2026-12-16T10:00:00Z') },
    },
  ];
}

describe('TaskAttachmentList', () => {
  it('says who removed a file, and offers no Remove to a reader who may not', () => {
    const { unmount } = renderInLocale(
      'en-US',
      <TaskAttachmentList task="WR-12" attachments={filesOf(false)} />,
    );
    const list = screen.getByRole('list', { name: '2 attachments' });
    expect(within(list).getByText('Removed by Sam Support')).toBeInTheDocument();
    expect(within(list).queryByRole('button', { name: /^Remove/ })).toBeNull();
    unmount();

    renderInLocale(
      'en-US',
      <TaskAttachmentList task="WR-12" attachments={filesOf(false, { ...SAM, name: null })} />,
    );
    expect(screen.getByText('Removed by Someone')).toBeInTheDocument();
  });

  it('shows nothing for a text without files', () => {
    const { container } = renderInLocale(
      'en-US',
      <TaskAttachmentList task="WR-12" attachments={undefined} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('removes a file with the task’s reference, after asking', async () => {
    vi.mocked(removeTaskAttachmentAction).mockResolvedValue({
      ok: true,
      message: 'error.png removed.',
    });
    const user = userEvent.setup();
    renderInLocale('en-US', <TaskAttachmentList task="WR-12" attachments={filesOf(true)} />);

    await user.click(screen.getByRole('button', { name: 'Remove error.png' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Remove error.png?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove file' }));
    await waitFor(() => expect(removeTaskAttachmentAction).toHaveBeenCalledOnce());
    expect(
      Object.fromEntries(
        defined(vi.mocked(removeTaskAttachmentAction).mock.calls[0], 'the call')[1],
      ),
    ).toEqual({ task: 'WR-12', attachment: '0197a3b2-7c41-7e2a-9f10-5b6c7d8e9f3a' });
  });
});
