/**
 * @file Tests for the actions of a task's page: each sends the form's fields
 * to its service (the dialogs of people only what their user changed, the
 * texts the files uploaded for them), removing a file names it,
 * refreshes the page and confirms in words; a change made
 * from what the page showed refreshes the page also when someone changed
 * the task meanwhile (a refusal worded for a dialog is worded again for the
 * Milestone row's menu, which has none), and nothing else that's refused
 * refreshes it. The services' own rules are in `src/server/tasks`.
 */
import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import {
  changeTaskAssignees,
  changeTaskLabels,
  changeTaskStatus,
  changeTaskSubscribers,
  commentOnTask,
  editTaskComment,
  editTaskDescription,
  removeTaskAttachment,
  setTaskMilestone,
  subscribeToTask,
  unsubscribeFromTask,
  updateTaskDetails,
} from '@/server/tasks';

import form from '../../../../../tests/ui/form';
import {
  changeTaskAssigneesAction,
  changeTaskLabelsAction,
  changeTaskStatusAction,
  changeTaskSubscribersAction,
  changeTaskSubscriptionAction,
  commentOnTaskAction,
  editTaskCommentAction,
  editTaskDescriptionAction,
  removeTaskAttachmentAction,
  removeTaskMilestoneAction,
  setTaskMilestoneAction,
  updateTaskDetailsAction,
} from './actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/tasks', () => ({
  changeTaskAssignees: vi.fn(),
  changeTaskLabels: vi.fn(),
  setTaskMilestone: vi.fn(),
  changeTaskStatus: vi.fn(),
  changeTaskSubscribers: vi.fn(),
  commentOnTask: vi.fn(),
  editTaskComment: vi.fn(),
  editTaskDescription: vi.fn(),
  removeTaskAttachment: vi.fn(),
  subscribeToTask: vi.fn(),
  unsubscribeFromTask: vi.fn(),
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
  vi.mocked(removeTaskAttachment).mockReset();
  vi.mocked(updateTaskDetails).mockReset();
  vi.mocked(changeTaskAssignees).mockReset();
  vi.mocked(changeTaskLabels).mockReset();
  vi.mocked(setTaskMilestone).mockReset();
  vi.mocked(changeTaskSubscribers).mockReset();
  vi.mocked(subscribeToTask).mockReset();
  vi.mocked(unsubscribeFromTask).mockReset();
});

/**
 * Builds a dialog's form, where a checkbox's name comes once per person
 * ticked.
 *
 * @param fields - The fields with one value.
 * @param lists - The fields with a value per person.
 * @returns The form data.
 */
function peopleForm(
  fields: Record<string, string>,
  lists: Record<string, readonly string[]>,
): FormData {
  const data = form(fields);
  Object.entries(lists).forEach(([name, values]) => {
    values.forEach((value) => data.append(name, value));
  });
  return data;
}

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
    estimate_hours: '1',
    estimate_minutes: '30',
    was_estimate: '60',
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
      estimate: { hours: '1', minutes: '30', was: '60' },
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
    expect(commentOnTask).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      text: 'On it.',
      attachments: [],
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('sends the files uploaded for the comment', async () => {
    vi.mocked(commentOnTask).mockResolvedValue({ id: 'comment-1' });

    await commentOnTaskAction(
      null,
      peopleForm({ task: 'WR-12', text: 'Here.' }, { attachment: ['file-1', 'file-2'] }),
    );
    expect(commentOnTask).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      text: 'Here.',
      attachments: ['file-1', 'file-2'],
    });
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
      attachments: [],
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
      attachments: [],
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
      attachments: [],
    });
  });

  it('sends the files uploaded to add to it', async () => {
    vi.mocked(editTaskComment).mockResolvedValue({ changed: true });

    await editTaskCommentAction(null, peopleForm(FIELDS, { attachment: ['file-1'] }));
    expect(editTaskComment).toHaveBeenCalledWith(
      CONTEXT,
      worker,
      expect.objectContaining({ attachments: ['file-1'] }),
    );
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

describe('removeTaskAttachmentAction', () => {
  it('removes the file, refreshes the page and names it', async () => {
    vi.mocked(removeTaskAttachment).mockResolvedValue({ name: 'error.png' });

    expect(
      await removeTaskAttachmentAction(null, form({ task: 'WR-12', attachment: 'file-1' })),
    ).toEqual({ ok: true, message: 'error.png removed.' });
    expect(removeTaskAttachment).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      attachment: 'file-1',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says why a removal was refused, without refreshing', async () => {
    vi.mocked(removeTaskAttachment).mockRejectedValue(
      new ServiceError('forbidden', 'errors.forbidden'),
    );

    expect(
      await removeTaskAttachmentAction(null, form({ task: 'WR-12', attachment: 'file-1' })),
    ).toMatchObject({ ok: false });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('changeTaskAssigneesAction', () => {
  it('adds who was ticked and removes who was unticked, leaving the rest alone', async () => {
    vi.mocked(changeTaskAssignees).mockResolvedValue({ added: 1, removed: 1 });

    expect(
      await changeTaskAssigneesAction(
        null,
        peopleForm(
          { task: 'WR-12' },
          { assignee: ['key-ann', 'key-pat'], was_assignee: ['key-pat', 'key-sam'] },
        ),
      ),
    ).toEqual({ ok: true, message: 'Assignees saved.' });
    expect(changeTaskAssignees).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      add: ['key-ann'],
      remove: ['key-sam'],
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says so when nothing changed', async () => {
    vi.mocked(changeTaskAssignees).mockResolvedValue({ added: 0, removed: 0 });

    expect(
      await changeTaskAssigneesAction(
        null,
        peopleForm({ task: 'WR-12' }, { assignee: ['key-pat'], was_assignee: ['key-pat'] }),
      ),
    ).toEqual({ ok: true, message: 'Nothing changed.' });
    expect(changeTaskAssignees).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      add: [],
      remove: [],
    });
  });

  it('sends each person once, also from the longest lists a task has', async () => {
    vi.mocked(changeTaskAssignees).mockResolvedValue({ added: 1, removed: 1 });
    // 999 people, and each list sends someone twice: 1,000 keys a list, the most it's read with.
    const many = Array.from({ length: 999 }, (_, n) => `key-${n}`);

    await changeTaskAssigneesAction(
      null,
      peopleForm(
        { task: 'WR-12' },
        { assignee: [...many.slice(1), 'key-new', 'key-new'], was_assignee: [...many, 'key-0'] },
      ),
    );
    expect(changeTaskAssignees).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      add: ['key-new'],
      remove: ['key-0'],
    });
  });

  it('refuses a list longer than a task has, before anything is compared or saved', async () => {
    const tooMany = Array.from({ length: 1001 }, (_, n) => `key-${n}`);

    expect(
      await changeTaskAssigneesAction(null, peopleForm({ task: 'WR-12' }, { assignee: tooMany })),
    ).toEqual({ ok: false, message: 'Check your input.' });
    expect(
      await changeTaskSubscribersAction(
        null,
        peopleForm({ task: 'WR-12' }, { was_subscriber: tooMany }),
      ),
    ).toEqual({ ok: false, message: 'Check your input.' });
    expect(changeTaskAssignees).not.toHaveBeenCalled();
    expect(changeTaskSubscribers).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('says why it was refused, without refreshing', async () => {
    vi.mocked(changeTaskAssignees).mockRejectedValue(
      new ServiceError('invalid', 'errors.tasks.notAssignable'),
    );

    expect(
      await changeTaskAssigneesAction(null, peopleForm({ task: 'WR-12' }, { assignee: ['key'] })),
    ).toEqual({ ok: false, message: expect.any(String) });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('changeTaskSubscriptionAction', () => {
  it('subscribes the reader, refreshes the page and confirms', async () => {
    vi.mocked(subscribeToTask).mockResolvedValue({ subscribed: true });

    expect(
      await changeTaskSubscriptionAction(null, form({ task: 'WR-12', subscribe: 'yes' })),
    ).toEqual({ ok: true, message: 'You’re subscribed to this task.' });
    expect(subscribeToTask).toHaveBeenCalledWith(CONTEXT, worker, { task: 'WR-12' });
    expect(unsubscribeFromTask).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('unsubscribes the reader for anything but yes', async () => {
    vi.mocked(unsubscribeFromTask).mockResolvedValue({ unsubscribed: true });

    expect(
      await changeTaskSubscriptionAction(null, form({ task: 'WR-12', subscribe: 'no' })),
    ).toEqual({ ok: true, message: 'You’re no longer subscribed to this task.' });
    expect(unsubscribeFromTask).toHaveBeenCalledWith(CONTEXT, worker, { task: 'WR-12' });
    expect(subscribeToTask).not.toHaveBeenCalled();
  });

  it('says why it was refused, without refreshing', async () => {
    vi.mocked(subscribeToTask).mockRejectedValue(
      new ServiceError('invalid', 'errors.projects.archived'),
    );

    expect(
      await changeTaskSubscriptionAction(null, form({ task: 'WR-12', subscribe: 'yes' })),
    ).toEqual({ ok: false, message: expect.stringContaining('archived') });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('changeTaskSubscribersAction', () => {
  it('subscribes who was ticked and unsubscribes who was unticked', async () => {
    vi.mocked(changeTaskSubscribers).mockResolvedValue({ added: 2, removed: 0 });

    expect(
      await changeTaskSubscribersAction(
        null,
        peopleForm(
          { task: 'WR-12' },
          { subscriber: ['key-ann', 'key-pat', 'key-sam'], was_subscriber: ['key-sam'] },
        ),
      ),
    ).toEqual({ ok: true, message: 'Subscribers saved.' });
    expect(changeTaskSubscribers).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      add: ['key-ann', 'key-pat'],
      remove: [],
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('unsubscribes everyone who was unticked', async () => {
    vi.mocked(changeTaskSubscribers).mockResolvedValue({ added: 0, removed: 2 });

    await changeTaskSubscribersAction(
      null,
      peopleForm({ task: 'WR-12' }, { was_subscriber: ['key-ann', 'key-sam'] }),
    );

    expect(changeTaskSubscribers).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      add: [],
      remove: ['key-ann', 'key-sam'],
    });
  });
});

describe('setTaskMilestoneAction', () => {
  /** Putting a task in a milestone, from the milestone the page showed. */
  const FIELDS = { task: 'WR-12', milestone: 'milestone-2', from: 'milestone-1' };

  it('sends the milestone and the one the page showed, refreshes the page and confirms', async () => {
    vi.mocked(setTaskMilestone).mockResolvedValue({ changed: true });

    expect(await setTaskMilestoneAction(null, form(FIELDS))).toEqual({
      ok: true,
      message: 'Milestone saved.',
    });
    expect(setTaskMilestone).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      milestone: 'milestone-2',
      from: 'milestone-1',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('leaves the task in none with an empty one, and says so', async () => {
    vi.mocked(setTaskMilestone).mockResolvedValue({ changed: false });

    expect(
      await setTaskMilestoneAction(null, form({ ...FIELDS, milestone: '', from: '' })),
    ).toEqual({ ok: true, message: 'Nothing changed.' });
    expect(setTaskMilestone).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      milestone: '',
      from: '',
    });
  });

  it('says so when nothing changed', async () => {
    vi.mocked(setTaskMilestone).mockResolvedValue({ changed: false });

    expect(await setTaskMilestoneAction(null, form(FIELDS))).toEqual({
      ok: true,
      message: 'Nothing changed.',
    });
  });

  it('refreshes the page when someone changed the milestone meanwhile, and says to close the dialog', async () => {
    vi.mocked(setTaskMilestone).mockRejectedValue(
      new ServiceError('conflict', 'errors.tasks.milestones.changed'),
    );

    expect(await setTaskMilestoneAction(null, form(FIELDS))).toEqual({
      ok: false,
      message:
        'This task’s milestone changed in the meantime. Close this dialog to see it, then choose its milestone again.',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says why a milestone was refused, without refreshing', async () => {
    vi.mocked(setTaskMilestone).mockRejectedValue(
      new ServiceError('invalid', 'errors.tasks.milestones.closed', { milestone: 'Beta' }),
    );

    const result = await setTaskMilestoneAction(null, form(FIELDS));

    expect(result.ok).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('removeTaskMilestoneAction', () => {
  /** Taking a task out of the milestone the page showed. */
  const FIELDS = { task: 'WR-12', from: 'milestone-1' };

  it('takes the task out of the milestone the page showed, refreshes the page and says so', async () => {
    vi.mocked(setTaskMilestone).mockResolvedValue({ changed: true });

    expect(await removeTaskMilestoneAction(null, form(FIELDS))).toEqual({
      ok: true,
      message: 'Removed from the milestone.',
    });
    expect(setTaskMilestone).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      milestone: '',
      from: 'milestone-1',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('refreshes the page when someone changed the milestone meanwhile, and says to check the task, with no dialog to close', async () => {
    vi.mocked(setTaskMilestone).mockRejectedValue(
      new ServiceError('conflict', 'errors.tasks.milestones.changed'),
    );

    expect(await removeTaskMilestoneAction(null, form(FIELDS))).toEqual({
      ok: false,
      message: 'This task changed in the meantime. Check it and try again.',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says why anything else was refused, without refreshing', async () => {
    vi.mocked(setTaskMilestone).mockRejectedValue(
      new ServiceError('forbidden', 'errors.forbidden'),
    );

    expect((await removeTaskMilestoneAction(null, form(FIELDS))).ok).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('changeTaskLabelsAction', () => {
  it('adds the labels ticked and removes those unticked, leaving the rest alone', async () => {
    vi.mocked(changeTaskLabels).mockResolvedValue({ added: 1, removed: 1 });

    expect(
      await changeTaskLabelsAction(
        null,
        peopleForm(
          { task: 'WR-12' },
          { label: ['design', 'urgent'], was_label: ['urgent', 'old'] },
        ),
      ),
    ).toEqual({ ok: true, message: 'Labels saved.' });
    expect(changeTaskLabels).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      add: ['design'],
      remove: ['old'],
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says so when nothing changed', async () => {
    vi.mocked(changeTaskLabels).mockResolvedValue({ added: 0, removed: 0 });

    expect(
      await changeTaskLabelsAction(
        null,
        peopleForm({ task: 'WR-12' }, { label: ['urgent'], was_label: ['urgent'] }),
      ),
    ).toEqual({ ok: true, message: 'Nothing changed.' });
  });

  it('says why a change was refused, without refreshing', async () => {
    vi.mocked(changeTaskLabels).mockRejectedValue(
      new ServiceError('invalid', 'errors.tasks.labels.archived', { label: 'Old' }),
    );

    const result = await changeTaskLabelsAction(
      null,
      peopleForm({ task: 'WR-12' }, { label: ['old'], was_label: [] }),
    );

    expect(result.ok).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });
});
