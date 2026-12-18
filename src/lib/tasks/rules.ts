/**
 * @file Who may do what with a project's tasks (decision 0088), from what
 * they may do in the project (`getProjectPermissions`, which an archived
 * project already narrows to reading), and when a task is overdue. Pure
 * functions: the services decide with them, and the pages only show what
 * the services allow.
 *
 * - `project:view` reads every task of the project and sees who's on it;
 * - `project:subscribe`, the people in the project (its staff members and
 *   its companies' people), also subscribe to its tasks and unsubscribe;
 * - `project:comment` also comments, and edits the comments they wrote and
 *   removes their files;
 * - `project:work` also creates tasks, changes their status, priority, due
 *   date and title, edits their descriptions, assigns them (to whoever works
 *   on the project), changes who else is subscribed (the people in it),
 *   breaks them down into subtasks, changes their checklists, links them to
 *   each other, puts them in the project's milestones and labels them,
 *   removes any file on them (decision 0089), and logs the time they worked
 *   on them and corrects or removes it (decision 0093);
 * - `project:work` with `project:edit` (the lead, and the staff Admins and
 *   Managers who are among its staff members) also logs time for whoever
 *   works on the project, and corrects or removes anyone's.
 *
 * Whoever writes a text attaches files to it.
 *
 * Subtasks are one level deep and stay in their parent's project
 * ({@link subtaskRefusal}), and links join tasks of one project
 * ({@link taskLinkRefusal}).
 *
 * A task that's done or cancelled still takes comments, but neither its
 * description nor a comment is edited until it's opened again. Earlier
 * versions of an edited text are for the staff who read the project; the
 * rest of a task is for every reader.
 */
import type { ProjectPermission } from '../authz/projects';
import type { PlatformRole } from '../authz/roles';
import { MAX_SUBTASKS, MAX_TASK_LINKS } from '../input-rules';
import { isClosedTaskStatus, TASK_STATUSES, type TaskDueFilter, type TaskStatus } from './values';

/** What a reader may do in a task's project. */
type Permissions = ReadonlySet<ProjectPermission>;

/**
 * Whether someone may create a task in the project.
 *
 * @param permissions - What they may do in the project.
 * @returns Whether they may.
 */
export function mayCreateTask(permissions: Permissions): boolean {
  return permissions.has('project:work');
}

/**
 * Whether someone may change a task's status, priority, due date or title.
 *
 * @param permissions - What they may do in the project.
 * @returns Whether they may.
 */
export function mayChangeTask(permissions: Permissions): boolean {
  return permissions.has('project:work');
}

/**
 * The statuses someone may move a task to from the one it has, on its
 * project's board: every other status for whoever may change it (any status
 * may follow any other, a task that's done can be opened again), none for
 * everyone else.
 *
 * @param permissions - What they may do in the project.
 * @param status - The task's status.
 * @returns The statuses, in the board's order.
 */
export function taskStatusMoves(permissions: Permissions, status: TaskStatus): TaskStatus[] {
  return mayChangeTask(permissions) ? TASK_STATUSES.filter((to) => to !== status) : [];
}

/**
 * Whether someone may comment on a task, in any status.
 *
 * @param permissions - What they may do in the project.
 * @returns Whether they may.
 */
export function mayCommentOnTask(permissions: Permissions): boolean {
  return permissions.has('project:comment');
}

/**
 * Whether someone may edit a task's description: whoever works on the
 * project, while the task is open.
 *
 * @param permissions - What they may do in the project.
 * @param status - The task's status.
 * @returns Whether they may.
 */
export function mayEditTaskDescription(permissions: Permissions, status: TaskStatus): boolean {
  return permissions.has('project:work') && !isClosedTaskStatus(status);
}

/**
 * Whether someone may edit a comment on a task: only its author, while they
 * may still comment and the task is open.
 *
 * @param permissions - What they may do in the project.
 * @param status - The task's status.
 * @param own - Whether they wrote the comment.
 * @returns Whether they may.
 */
export function mayEditTaskComment(
  permissions: Permissions,
  status: TaskStatus,
  own: boolean,
): boolean {
  return own && permissions.has('project:comment') && !isClosedTaskStatus(status);
}

/**
 * Whether someone may remove a file from a task's text (decision 0089):
 * whoever works on the project removes any, and a comment's author the
 * files of their own comment while they may comment. In any status of the
 * task, as files tidy what's there.
 *
 * @param permissions - What they may do in the project.
 * @param ownComment - Whether the file is on a comment they wrote.
 * @returns Whether they may remove it.
 */
export function mayRemoveTaskFile(permissions: Permissions, ownComment: boolean): boolean {
  return permissions.has('project:work') || (ownComment && permissions.has('project:comment'));
}

/**
 * Whether someone may assign people to a task and remove its assignees:
 * whoever works on the project. Assigning someone subscribes them too.
 *
 * @param permissions - What they may do in the project.
 * @returns Whether they may.
 */
export function mayAssign(permissions: Permissions): boolean {
  return permissions.has('project:work');
}

/**
 * Whether someone may subscribe to a task themselves, and unsubscribe:
 * the people in the project (its staff members and its companies' people),
 * while it isn't archived (`project:subscribe`, which an archived project
 * allows nobody). The staff who only see it because they manage every
 * project join it first.
 *
 * @param permissions - What they may do in the project.
 * @returns Whether they may.
 */
export function maySubscribeToTask(permissions: Permissions): boolean {
  return permissions.has('project:subscribe');
}

/**
 * Whether someone may subscribe others to a task and unsubscribe them:
 * whoever works on the project.
 *
 * @param permissions - What they may do in the project.
 * @returns Whether they may.
 */
export function maySubscribeOthers(permissions: Permissions): boolean {
  return permissions.has('project:work');
}

/**
 * Whether someone may add subtasks to a task (new ones, or tasks of the
 * project that aren't subtasks yet) and remove them: whoever works on the
 * project.
 *
 * @param permissions - What they may do in the project.
 * @returns Whether they may.
 */
export function mayChangeSubtasks(permissions: Permissions): boolean {
  return permissions.has('project:work');
}

/**
 * Whether someone may change a task's checklist: add, tick, untick, edit,
 * move and remove its items, in any status of the task. Whoever works on
 * the project.
 *
 * @param permissions - What they may do in the project.
 * @returns Whether they may.
 */
export function mayChangeChecklist(permissions: Permissions): boolean {
  return permissions.has('project:work');
}

/**
 * Whether someone may put a task in one of its project's milestones, move it
 * to another or take it out, and put the project's labels on it and take
 * them off: whoever works on the project.
 *
 * @param permissions - What they may do in the project.
 * @returns Whether they may.
 */
export function mayChangeMilestoneAndLabels(permissions: Permissions): boolean {
  return permissions.has('project:work');
}

/**
 * Whether someone may log the time they worked on a task, and correct or
 * remove their own: whoever works on the project, in any status of the task
 * (time worked before it was closed is still logged).
 *
 * @param permissions - What they may do in the project.
 * @returns Whether they may.
 */
export function mayLogTaskTime(permissions: Permissions): boolean {
  return permissions.has('project:work');
}

/**
 * Whether someone may log time on a task for someone else who works on the
 * project, and correct or remove anyone's: the project's lead while they
 * work on it, and the staff Admins and Managers who are among its staff
 * members (who manage it and work on it).
 *
 * @param permissions - What they may do in the project.
 * @returns Whether they may.
 */
export function mayLogTaskTimeForOthers(permissions: Permissions): boolean {
  return permissions.has('project:work') && permissions.has('project:edit');
}

/**
 * Whether someone may correct or remove an entry of time on a task: their
 * own as whoever logs time ({@link mayLogTaskTime}), anyone else's as whoever
 * logs it for others ({@link mayLogTaskTimeForOthers}).
 *
 * @param permissions - What they may do in the project.
 * @param own - Whether they worked it.
 * @returns Whether they may.
 */
export function mayChangeTaskTime(permissions: Permissions, own: boolean): boolean {
  return own ? mayLogTaskTime(permissions) : mayLogTaskTimeForOthers(permissions);
}

/**
 * Whether someone may link a task to other tasks of its project, and unlink
 * them: whoever works on the project.
 *
 * @param permissions - What they may do in the project.
 * @returns Whether they may.
 */
export function mayLinkTasks(permissions: Permissions): boolean {
  return permissions.has('project:work');
}

/** A task as {@link taskLinkRefusal} weighs it. */
export interface LinkCandidate {
  /** Its ID. */
  id: string;
  /** Its project. */
  projectId: string;
  /** How many tasks it's linked to now. */
  links: number;
}

/**
 * Why two tasks can't be linked:
 *
 * - `self`: it's the same task;
 * - `otherProject`: they're in different projects;
 * - `full`: the task holds {@link MAX_TASK_LINKS} links already;
 * - `otherFull`: the other task does.
 */
export type TaskLinkRefusal = 'self' | 'otherProject' | 'full' | 'otherFull';

/**
 * Why a task can't be linked to another, or `null` when it can. A pair
 * that's linked already isn't weighed here: the service says so, or
 * changes nothing when the link is the same.
 *
 * @param one - The task the link is made from.
 * @param other - The task it's linked to.
 * @returns The refusal, or `null`.
 */
export function taskLinkRefusal(one: LinkCandidate, other: LinkCandidate): TaskLinkRefusal | null {
  if (one.id === other.id) {
    return 'self';
  }
  if (one.projectId !== other.projectId) {
    return 'otherProject';
  }
  if (one.links >= MAX_TASK_LINKS) {
    return 'full';
  }
  return other.links >= MAX_TASK_LINKS ? 'otherFull' : null;
}

/** A task as {@link subtaskRefusal} weighs it. */
export interface SubtaskCandidate {
  /** Its ID. */
  id: string;
  /** Its project. */
  projectId: string;
  /** Its parent, or `null` when it isn't a subtask. */
  parentId: string | null;
}

/**
 * Why a task can't become a subtask of another:
 *
 * - `self`: it's the same task;
 * - `otherProject`: they're in different projects;
 * - `parentIsSubtask`: the parent is a subtask itself (one level deep);
 * - `alreadySubtask`: it's a subtask of another task already, which it's
 *   taken off first, so nothing moves without being seen;
 * - `hasSubtasks`: it has subtasks of its own;
 * - `full`: the parent holds {@link MAX_SUBTASKS} subtasks already.
 */
export type SubtaskRefusal =
  'self' | 'otherProject' | 'parentIsSubtask' | 'alreadySubtask' | 'hasSubtasks' | 'full';

/**
 * Why a task can't take a subtask: a new one or one of the project's tasks,
 * or `null` when it can. A subtask of a subtask is refused, and so is a
 * parent with {@link MAX_SUBTASKS} subtasks.
 *
 * @param parent - The task that would take the subtask.
 * @param subtaskCount - How many subtasks it has now.
 * @param candidate - The task that would become its subtask, with whether it has subtasks of its
 *   own; left out for a new task. One that's a subtask of this parent already isn't weighed here:
 *   nothing changes for it.
 * @returns The refusal, or `null`.
 */
export function subtaskRefusal(
  parent: SubtaskCandidate,
  subtaskCount: number,
  candidate?: SubtaskCandidate & { hasSubtasks: boolean },
): SubtaskRefusal | null {
  if (candidate?.id === parent.id) {
    return 'self';
  }
  if (candidate && candidate.projectId !== parent.projectId) {
    return 'otherProject';
  }
  if (parent.parentId !== null) {
    return 'parentIsSubtask';
  }
  if (candidate && candidate.parentId !== null) {
    return 'alreadySubtask';
  }
  if (candidate?.hasSubtasks) {
    return 'hasSubtasks';
  }
  return subtaskCount >= MAX_SUBTASKS ? 'full' : null;
}

/**
 * Whether someone may read what an edited text of a task said before: the
 * staff who read the project, as with requests. Everyone else sees only
 * that it was edited, and when.
 *
 * @param platformRole - Their staff role, or `null`.
 * @param permissions - What they may do in the project.
 * @returns Whether they may.
 */
export function maySeeTaskVersions(
  platformRole: PlatformRole | null,
  permissions: Permissions,
): boolean {
  return platformRole !== null && permissions.has('project:view');
}

/**
 * Whether a task is overdue: it has a due date before today and is still
 * worked on. Days written `YYYY-MM-DD` compare as texts.
 *
 * @param due - Its due date, or `null`.
 * @param status - Its status.
 * @param today - Today in the reader's time zone (`todayIn`).
 * @returns Whether it's overdue.
 */
export function isOverdue(due: string | null, status: TaskStatus, today: string): boolean {
  return due !== null && due < today && !isClosedTaskStatus(status);
}

/** How many days after today the `week` filter reaches: today and the next seven days. */
export const DUE_SOON_DAYS = 7;

/**
 * Adds days to a calendar day.
 *
 * @param day - The day, `YYYY-MM-DD`.
 * @param days - How many days to add.
 * @returns The day that many days later.
 */
function addDays(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (date ?? 1) + days))
    .toISOString()
    .slice(0, 10);
}

/** The due dates a due-date filter keeps. */
export type DueWindow =
  /** Tasks without a due date. */
  | { kind: 'none' }
  /** Open tasks due on or after `from` (when set) and before `before`. */
  | { kind: 'open'; from: string | null; before: string };

/**
 * The due dates a due-date filter of the Tasks table keeps: `overdue` the
 * open tasks due before today, `week` the open tasks due today or in the
 * next {@link DUE_SOON_DAYS} days, `none` the tasks without a due date.
 *
 * @param filter - The filter.
 * @param today - Today in the reader's time zone (`todayIn`).
 * @returns The window.
 */
export function dueWindow(filter: TaskDueFilter, today: string): DueWindow {
  switch (filter) {
    case 'overdue':
      return { kind: 'open', from: null, before: today };
    case 'week':
      return { kind: 'open', from: today, before: addDays(today, DUE_SOON_DAYS + 1) };
    default:
      return { kind: 'none' };
  }
}
