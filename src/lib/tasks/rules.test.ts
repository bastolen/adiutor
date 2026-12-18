/**
 * @file Tests for who may do what with a project's tasks, at each level of
 * the project and in each status, who may assign and subscribe people,
 * remove files, change subtasks, checklists and links, log time and
 * change it, which tasks may
 * become subtasks or be linked, where the board lets someone move a task,
 * and for overdue tasks
 * and the due-date filters' windows.
 */
import { describe, expect, it } from 'vitest';

import type { ProjectPermission } from '../authz/projects';
import { MAX_SUBTASKS, MAX_TASK_LINKS } from '../input-rules';
import {
  dueWindow,
  isOverdue,
  mayAssign,
  mayChangeChecklist,
  mayChangeMilestoneAndLabels,
  mayChangeSubtasks,
  mayChangeTask,
  mayChangeTaskTime,
  mayCommentOnTask,
  mayCreateTask,
  mayEditTaskComment,
  mayEditTaskDescription,
  mayLinkTasks,
  mayLogTaskTime,
  mayLogTaskTimeForOthers,
  mayRemoveTaskFile,
  maySeeTaskVersions,
  maySubscribeOthers,
  maySubscribeToTask,
  subtaskRefusal,
  taskLinkRefusal,
  taskStatusMoves,
} from './rules';
import { TASK_STATUSES } from './values';

/** What each reader of a project may do there. */
const READERS: Record<string, Set<ProjectPermission>> = {
  viewer: new Set(['project:view', 'project:subscribe']),
  follower: new Set(['project:view', 'project:subscribe', 'project:comment']),
  worker: new Set(['project:view', 'project:subscribe', 'project:comment', 'project:work']),
  manager: new Set(['project:view', 'project:manage', 'project:edit']),
  archived: new Set(['project:view', 'project:manage']),
};

describe('what each reader may do', () => {
  it.each([
    ['viewer', false, false],
    ['follower', true, false],
    ['worker', true, true],
    ['manager', false, false],
    ['archived', false, false],
  ] as const)('%s: comment %s, work %s', (reader, comments, works) => {
    const permissions = READERS[reader] ?? new Set();
    expect(mayCommentOnTask(permissions)).toBe(comments);
    expect(mayCreateTask(permissions)).toBe(works);
    expect(mayChangeTask(permissions)).toBe(works);
  });
});

describe('moving a task on the board', () => {
  it.each(TASK_STATUSES)(
    'lets whoever works move a task from %s to every other status',
    (status) => {
      expect(taskStatusMoves(READERS.worker ?? new Set(), status)).toEqual(
        TASK_STATUSES.filter((to) => to !== status),
      );
    },
  );

  it.each(['viewer', 'follower', 'manager', 'archived'] as const)(
    'lets a %s move no task',
    (reader) => {
      expect(taskStatusMoves(READERS[reader] ?? new Set(), 'todo')).toEqual([]);
    },
  );
});

describe('the people on a task', () => {
  it.each([
    ['viewer', false, true],
    ['follower', false, true],
    ['worker', true, true],
    ['manager', false, false],
    ['archived', false, false],
  ] as const)('%s: works with people %s, follows %s', (reader, works, follows) => {
    const permissions = READERS[reader] ?? new Set();
    expect(mayAssign(permissions)).toBe(works);
    expect(maySubscribeOthers(permissions)).toBe(works);
    expect(maySubscribeToTask(permissions)).toBe(follows);
  });

  it('lets nobody subscribe themselves who isn’t in the project, nor anyone who can’t read it', () => {
    // A staff Admin or Manager who only sees the project because they manage every one.
    expect(maySubscribeToTask(READERS.manager ?? new Set())).toBe(false);
    expect(maySubscribeToTask(new Set())).toBe(false);
  });
});

describe('subtasks, checklists, links, milestones and labels', () => {
  it.each([
    ['viewer', false],
    ['follower', false],
    ['worker', true],
    ['manager', false],
    ['archived', false],
  ] as const)('%s: changes them %s', (reader, works) => {
    const permissions = READERS[reader] ?? new Set();
    expect(mayChangeSubtasks(permissions)).toBe(works);
    expect(mayChangeChecklist(permissions)).toBe(works);
    expect(mayLinkTasks(permissions)).toBe(works);
    expect(mayChangeMilestoneAndLabels(permissions)).toBe(works);
  });

  /** A task of a project, with a few links. */
  const one = { id: 'one', projectId: 'web', links: 2 };
  /** Another task of the project, without links. */
  const other = { id: 'other', projectId: 'web', links: 0 };

  it('links two tasks of a project while both have room', () => {
    expect(taskLinkRefusal(one, other)).toBeNull();
    expect(taskLinkRefusal({ ...one, links: MAX_TASK_LINKS - 1 }, other)).toBeNull();
  });

  it('refuses the task itself, another project’s task and a task past the limit', () => {
    expect(taskLinkRefusal(one, { ...other, id: 'one' })).toBe('self');
    expect(taskLinkRefusal(one, { ...other, projectId: 'app' })).toBe('otherProject');
    expect(taskLinkRefusal({ ...one, links: MAX_TASK_LINKS }, other)).toBe('full');
    expect(taskLinkRefusal(one, { ...other, links: MAX_TASK_LINKS })).toBe('otherFull');
  });

  /** A task of a project that isn't a subtask. */
  const parent = { id: 'parent', projectId: 'web', parentId: null };
  /** Another task of the project, without subtasks or a parent. */
  const free = { id: 'free', projectId: 'web', parentId: null, hasSubtasks: false };

  it('takes a new subtask, and a task of the project of its own', () => {
    expect(subtaskRefusal(parent, 0)).toBeNull();
    expect(subtaskRefusal(parent, MAX_SUBTASKS - 1, free)).toBeNull();
  });

  it('refuses the task itself, another project’s task and a parent past the limit', () => {
    expect(subtaskRefusal(parent, 0, { ...free, id: 'parent' })).toBe('self');
    expect(subtaskRefusal(parent, 0, { ...free, projectId: 'app' })).toBe('otherProject');
    expect(subtaskRefusal(parent, MAX_SUBTASKS)).toBe('full');
    expect(subtaskRefusal(parent, MAX_SUBTASKS, free)).toBe('full');
  });

  it('keeps subtasks one level deep', () => {
    const subtask = { ...parent, parentId: 'other' };
    expect(subtaskRefusal(subtask, 0)).toBe('parentIsSubtask');
    expect(subtaskRefusal(subtask, 0, free)).toBe('parentIsSubtask');
    expect(subtaskRefusal(parent, 0, { ...free, hasSubtasks: true })).toBe('hasSubtasks');
  });

  it('refuses a task that’s a subtask of another task already', () => {
    expect(subtaskRefusal(parent, 0, { ...free, parentId: 'other' })).toBe('alreadySubtask');
  });
});

describe('editing texts', () => {
  it.each(TASK_STATUSES)('lets whoever works edit the description while %s is open', (status) => {
    const open = status !== 'done' && status !== 'cancelled';
    expect(mayEditTaskDescription(READERS.worker ?? new Set(), status)).toBe(open);
    expect(mayEditTaskDescription(READERS.follower ?? new Set(), status)).toBe(false);
  });

  it('lets only the author edit a comment, while they may comment and the task is open', () => {
    const follower = READERS.follower ?? new Set();
    expect(mayEditTaskComment(follower, 'in_progress', true)).toBe(true);
    expect(mayEditTaskComment(follower, 'in_progress', false)).toBe(false);
    expect(mayEditTaskComment(follower, 'done', true)).toBe(false);
    expect(mayEditTaskComment(follower, 'cancelled', true)).toBe(false);
    expect(mayEditTaskComment(READERS.viewer ?? new Set(), 'todo', true)).toBe(false);
    expect(mayEditTaskComment(READERS.archived ?? new Set(), 'todo', true)).toBe(false);
  });

  it('shows earlier versions to the staff who read the project only', () => {
    const viewer = READERS.viewer ?? new Set();
    expect(maySeeTaskVersions('support', viewer)).toBe(true);
    expect(maySeeTaskVersions('finance', viewer)).toBe(true);
    expect(maySeeTaskVersions(null, READERS.worker ?? new Set())).toBe(false);
    expect(maySeeTaskVersions('support', new Set())).toBe(false);
  });
});

describe('time on a task', () => {
  /** The lead, or a staff Admin or Manager who's one of the project's staff members. */
  const lead = new Set<ProjectPermission>([
    'project:view',
    'project:subscribe',
    'project:comment',
    'project:work',
    'project:edit',
  ]);

  it.each([
    ['viewer', false, false],
    ['follower', false, false],
    ['worker', true, false],
    ['manager', false, false],
    ['archived', false, false],
  ] as const)('%s: logs their own %s, anyone’s %s', (reader, own, others) => {
    const permissions = READERS[reader] ?? new Set();
    expect(mayLogTaskTime(permissions)).toBe(own);
    expect(mayChangeTaskTime(permissions, true)).toBe(own);
    expect(mayLogTaskTimeForOthers(permissions)).toBe(others);
    expect(mayChangeTaskTime(permissions, false)).toBe(others);
  });

  it('lets the lead and the managers who work on it handle anyone’s time', () => {
    expect(mayLogTaskTime(lead)).toBe(true);
    expect(mayLogTaskTimeForOthers(lead)).toBe(true);
    expect(mayChangeTaskTime(lead, false)).toBe(true);
    expect(mayChangeTaskTime(lead, true)).toBe(true);
  });
});

describe('removing files', () => {
  it.each([
    ['viewer', false, false],
    ['follower', false, true],
    ['worker', true, true],
    ['manager', false, false],
    ['archived', false, false],
  ] as const)('%s: any file %s, their own comment’s %s', (reader, any, own) => {
    const permissions = READERS[reader] ?? new Set();
    expect(mayRemoveTaskFile(permissions, false)).toBe(any);
    expect(mayRemoveTaskFile(permissions, true)).toBe(own);
  });
});

describe('isOverdue', () => {
  it('counts an open task due before today', () => {
    expect(isOverdue('2026-12-15', 'todo', '2026-12-16')).toBe(true);
    expect(isOverdue('2026-12-16', 'todo', '2026-12-16')).toBe(false);
    expect(isOverdue('2026-12-17', 'in_review', '2026-12-16')).toBe(false);
    expect(isOverdue(null, 'todo', '2026-12-16')).toBe(false);
  });

  it('never counts a closed task', () => {
    expect(isOverdue('2026-01-01', 'done', '2026-12-16')).toBe(false);
    expect(isOverdue('2026-01-01', 'cancelled', '2026-12-16')).toBe(false);
  });
});

describe('dueWindow', () => {
  it('keeps the open tasks due before today for overdue', () => {
    expect(dueWindow('overdue', '2026-12-16')).toEqual({
      kind: 'open',
      from: null,
      before: '2026-12-16',
    });
  });

  it('keeps today and the next seven days for week, across months and years', () => {
    expect(dueWindow('week', '2026-12-16')).toEqual({
      kind: 'open',
      from: '2026-12-16',
      before: '2026-12-24',
    });
    expect(dueWindow('week', '2026-12-28')).toEqual({
      kind: 'open',
      from: '2026-12-28',
      before: '2027-01-05',
    });
    expect(dueWindow('week', '2028-02-25')).toEqual({
      kind: 'open',
      from: '2028-02-25',
      before: '2028-03-04',
    });
  });

  it('keeps the tasks without a due date for none', () => {
    expect(dueWindow('none', '2026-12-16')).toEqual({ kind: 'none' });
  });
});
