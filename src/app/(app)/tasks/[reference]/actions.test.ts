/**
 * @file Tests for the actions of a task's page: each sends the form's fields
 * to its service, refreshes the page and confirms in words; a change made
 * from what the page showed refreshes the page also when someone changed
 * the task meanwhile, and nothing else that's refused refreshes it. The
 * services' own rules are in `src/server/tasks`.
 */
import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import {
  changeTaskStatus,
  commentOnTask,
  editTaskComment,
  editTaskDescription,
  updateTaskDetails,
} from '@/server/tasks';

import form from '../../../../../tests/ui/form';
import {
  changeTaskStatusAction,
  commentOnTaskAction,
  editTaskCommentAction,
  editTaskDescriptionAction,
  updateTaskDetailsAction,
} from './actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/tasks', () => ({
  changeTaskStatus: vi.fn(),
  commentOnTask: vi.fn(),
  editTaskComment: vi.fn(),
  editTaskDescription: vi.fn(),
  updateTaskDetails: vi.fn(),
}));

/** Someone who works on the project. */
const worker = { id: 'user-1' } as Awaited<ReturnType<typeof getActor>>;

/** The app context the actions pass on. */
const CONTEXT = { name: 'app context' };

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(getActor).mockResolvedValue(worker);
  vi.mocked(changeTaskStatus).mockReset();
  vi.mocked(commentOnTask).mockReset();
  vi.mocked(editTaskComment).mockReset();
  vi.mocked(editTaskDescription).mockReset();
  vi.mocked(updateTaskDetails).mockReset();
});

describe('changeTaskStatusAction', () => {
  /** A status change: done, from what the page showed. */
  const FIELDS = { task: 'WR-12', status: 'done', from: 'in_progress' };

  it('sends the status the page showed, refreshes the page and confirms', async () => {
    vi.mocked(changeTaskStatus).mockResolvedValue({ changed: true });

    expect(await changeTaskStatusAction(null, form(FIELDS))).toEqual({
      ok: true,
      message: 'Status saved.',
    });
    expect(changeTaskStatus).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      from: 'in_progress',
      to: 'done',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('refreshes the page and says why when someone changed the status first', async () => {
    vi.mocked(changeTaskStatus).mockRejectedValue(
      new ServiceError('conflict', 'errors.tasks.changed'),
    );

    expect(await changeTaskStatusAction(null, form(FIELDS))).toEqual({
      ok: false,
      message: 'This task changed in the meantime. Check it and try again.',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('refreshes nothing when the service refuses for another reason', async () => {
    vi.mocked(changeTaskStatus).mockRejectedValue(
      new ServiceError('invalid', 'errors.projects.archived'),
    );

    expect(await changeTaskStatusAction(null, form(FIELDS))).toEqual({
      ok: false,
      message: expect.stringContaining('archived'),
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('updateTaskDetailsAction', () => {
  /** The dialog's fields: a new title, the same priority, the due date removed. */
  const FIELDS = {
    task: 'WR-12',
    title: 'Draw the new banner',
    priority: 'high',
    due: '',
    was_title: 'Draw the banner',
    was_priority: 'high',
    was_due: '2026-12-18',
  };

  it('sends the details with what the dialog started from, and confirms', async () => {
    vi.mocked(updateTaskDetails).mockResolvedValue({ changed: true });

    expect(await updateTaskDetailsAction(null, form(FIELDS))).toEqual({
      ok: true,
      message: 'Details saved.',
    });
    expect(updateTaskDetails).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      title: 'Draw the new banner',
      priority: 'high',
      due: '',
      was: { title: 'Draw the banner', priority: 'high', due: '2026-12-18' },
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says so when nothing changed', async () => {
    vi.mocked(updateTaskDetails).mockResolvedValue({ changed: false });

    expect(await updateTaskDetailsAction(null, form(FIELDS))).toEqual({
      ok: true,
      message: 'Nothing changed.',
    });
  });

  it('refreshes the page when someone changed a detail meanwhile, and says to close the dialog', async () => {
    vi.mocked(updateTaskDetails).mockRejectedValue(
      new ServiceError('conflict', 'errors.tasks.changed'),
    );

    // The dialog keeps the values it started from, so trying again would be refused again.
    expect(await updateTaskDetailsAction(null, form(FIELDS))).toEqual({
      ok: false,
      message:
        'This task changed in the meantime. Close this dialog to see it, then edit its details again.',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });
});

describe('commentOnTaskAction', () => {
  it('adds the comment, refreshes the page and confirms', async () => {
    vi.mocked(commentOnTask).mockResolvedValue({ id: 'comment-1' });

    expect(await commentOnTaskAction(null, form({ task: 'WR-12', text: 'On it.' }))).toEqual({
      ok: true,
      message: 'Comment added.',
    });
    expect(commentOnTask).toHaveBeenCalledWith(CONTEXT, worker, { task: 'WR-12', text: 'On it.' });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says why a comment was refused, without refreshing', async () => {
    vi.mocked(commentOnTask).mockRejectedValue(
      new ServiceError('signed_in_as', 'errors.impersonation.changesOff'),
    );

    expect(await commentOnTaskAction(null, form({ task: 'WR-12', text: 'On it.' }))).toMatchObject({
      ok: false,
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('editTaskDescriptionAction', () => {
  it('sends the text with how many edits it started from, and confirms', async () => {
    vi.mocked(editTaskDescription).mockResolvedValue({ changed: true });

    expect(
      await editTaskDescriptionAction(null, form({ task: 'WR-12', text: 'Wider.', edits: '2' })),
    ).toEqual({ ok: true, message: 'Changes saved.' });
    expect(editTaskDescription).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      text: 'Wider.',
      edits: 2,
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('sends a count that is not one as one that cannot match', async () => {
    vi.mocked(editTaskDescription).mockResolvedValue({ changed: false });

    expect(
      await editTaskDescriptionAction(null, form({ task: 'WR-12', text: '', edits: 'two' })),
    ).toEqual({ ok: true, message: 'Nothing changed.' });
    expect(editTaskDescription).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      text: '',
      edits: -1,
    });
  });

  it('refreshes the page when someone edited the text meanwhile', async () => {
    vi.mocked(editTaskDescription).mockRejectedValue(
      new ServiceError('conflict', 'errors.tasks.textChanged'),
    );

    expect(
      await editTaskDescriptionAction(null, form({ task: 'WR-12', text: 'Wider.', edits: '2' })),
    ).toEqual({
      ok: false,
      message:
        'Someone edited this text in the meantime. Copy what you wrote if you want to keep it, then close the editor to see their version and edit it again.',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });
});

describe('editTaskCommentAction', () => {
  /** An edit of a comment. */
  const FIELDS = { task: 'WR-12', comment: 'comment-1', text: 'On it, today.', edits: '0' };

  it('sends the comment and its text, and confirms', async () => {
    vi.mocked(editTaskComment).mockResolvedValue({ changed: true });

    expect(await editTaskCommentAction(null, form(FIELDS))).toEqual({
      ok: true,
      message: 'Changes saved.',
    });
    expect(editTaskComment).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      comment: 'comment-1',
      text: 'On it, today.',
      edits: 0,
    });
  });

  it('says why an edit of a closed task is refused, and refreshes the page to show it closed', async () => {
    vi.mocked(editTaskComment).mockRejectedValue(
      new ServiceError('invalid', 'errors.tasks.closedNoEdit'),
    );

    expect(await editTaskCommentAction(null, form(FIELDS))).toEqual({
      ok: false,
      message:
        'This task is done or cancelled, so its texts can’t be edited until it’s opened again.',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });
});
