/**
 * @file The values a project's task can have (decision 0088): its statuses,
 * its priorities, the kinds of entry in its history, the roles of the people
 * on it, and the filters of a project's Tasks table. Free of zod and server
 * code, so the database schema, the services and client components can all
 * import them.
 */

/**
 * Whether a value is one of a list's values.
 *
 * @param values - The list.
 * @param value - The value to check.
 * @returns Whether the list has it.
 */
function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return (values as readonly unknown[]).includes(value);
}

/**
 * A task's statuses, in the order a task moves through them: not started
 * (`todo`), being worked on (`in_progress`), waiting for someone to look at
 * it (`in_review`), and finished: `done`, or `cancelled` when it isn't
 * needed anymore. They're fixed: a project can't add its own.
 */
export const TASK_STATUSES = ['todo', 'in_progress', 'in_review', 'done', 'cancelled'] as const;

/** One status of a task. */
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** The status a new task starts with. */
export const DEFAULT_TASK_STATUS: TaskStatus = 'todo';

/** The statuses of a task nobody works on anymore: done or cancelled. */
export const CLOSED_TASK_STATUSES = ['done', 'cancelled'] as const satisfies readonly TaskStatus[];

/**
 * Whether a status is one of a task nobody works on anymore. A closed task
 * still takes comments, but its texts aren't edited until it's opened again.
 *
 * @param status - The status.
 * @returns Whether it's done or cancelled.
 */
export function isClosedTaskStatus(status: TaskStatus): boolean {
  return isOneOf(CLOSED_TASK_STATUSES, status);
}

/** The statuses of a task that's still worked on: every status that isn't closed. */
export const OPEN_TASK_STATUSES: readonly TaskStatus[] = TASK_STATUSES.filter(
  (status) => !isClosedTaskStatus(status),
);

/** How far a task's subtasks are: how many are done, of those that count. */
export interface SubtaskProgress {
  /** How many are done. */
  done: number;
  /** How many count: every subtask but the cancelled ones. */
  total: number;
}

/**
 * How far a task's subtasks are, as its Subtasks card says it ("2 of 4
 * done"): a cancelled subtask isn't work left, nor work done, so it doesn't
 * count.
 *
 * @param statuses - The subtasks' statuses.
 * @returns How many are done, of how many that count.
 */
export function subtaskProgress(statuses: readonly TaskStatus[]): SubtaskProgress {
  const counted = statuses.filter((status) => status !== 'cancelled');
  return { done: counted.filter((status) => status === 'done').length, total: counted.length };
}

/**
 * Whether a value is a task status.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link TASK_STATUSES}.
 */
export function isTaskStatus(value: unknown): value is TaskStatus {
  return isOneOf(TASK_STATUSES, value);
}

/** A task's priorities, from least to most urgent. */
export const TASK_PRIORITIES = ['low', 'normal', 'high'] as const;

/** One priority of a task. */
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

/** The priority a new task starts with, unless its creator picks another. */
export const DEFAULT_TASK_PRIORITY: TaskPriority = 'normal';

/**
 * Whether a value is a task priority.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link TASK_PRIORITIES}.
 */
export function isTaskPriority(value: unknown): value is TaskPriority {
  return isOneOf(TASK_PRIORITIES, value);
}

/** The earliest due date a task may have. */
export const TASK_EARLIEST_DUE = '2000-01-01';

/** The latest due date a task may have. */
export const TASK_LATEST_DUE = '2099-12-31';

/**
 * Whether a calendar day may be a task's due date: from
 * {@link TASK_EARLIEST_DUE} to {@link TASK_LATEST_DUE}. Days written
 * `YYYY-MM-DD` compare as texts.
 *
 * @param day - The day, `YYYY-MM-DD`.
 * @returns Whether it may.
 */
export function isTaskDueDay(day: string): boolean {
  return day >= TASK_EARLIEST_DUE && day <= TASK_LATEST_DUE;
}

/** The longest estimate a task may have, in whole hours. */
export const TASK_ESTIMATE_MAX_HOURS = 999;

/** The longest estimate a task may have, in minutes: {@link TASK_ESTIMATE_MAX_HOURS} hours. */
export const TASK_ESTIMATE_MAX_MINUTES = TASK_ESTIMATE_MAX_HOURS * 60;

/**
 * Whether a number of minutes may be a task's estimate: whole minutes, from
 * one to {@link TASK_ESTIMATE_MAX_MINUTES}.
 *
 * @param minutes - The minutes.
 * @returns Whether they may.
 */
export function isTaskEstimate(minutes: number): boolean {
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= TASK_ESTIMATE_MAX_MINUTES;
}

/**
 * The kinds of entry in a task's history: a comment, a change of its
 * status, priority, due date or title, someone assigned to it or removed
 * from it (`assignees`, one entry per person), a subtask added to it or
 * removed from it (`subtasks`, on the parent, one entry per subtask), the
 * task put under a parent or taken off one (`parent`, on the subtask),
 * another task of the project linked to it or unlinked (`link`, on both),
 * the task put in one of the project's milestones, moved to another or taken
 * out (`milestone`, naming the milestones rather than holding a value), one
 * of the project's labels put on it or taken off (`labels`, one entry per
 * label), time logged on it, corrected or removed (`time`, with the entry as
 * the change left it in `task_time_version`), and its estimate set, changed
 * or taken off (`estimate`, in minutes). Linking a request leaves no entry:
 * the link shows only to readers of both.
 * Creating a task leaves no entry (its page says who created it and when,
 * and a new subtask names its parent), and neither does editing a text (the
 * text shows it was edited, and the staff can read what it said before),
 * subscribing (a preference, not work on the task) or changing its
 * checklist (a ticked item says who ticked it).
 */
export const TASK_ENTRY_KINDS = [
  'comment',
  'status',
  'priority',
  'due',
  'title',
  'assignees',
  'subtasks',
  'parent',
  'link',
  'milestone',
  'labels',
  'time',
  'estimate',
] as const;

/** One kind of task entry. */
export type TaskEntryKind = (typeof TASK_ENTRY_KINDS)[number];

/**
 * The kinds of entry that record a change of one of the task's own values,
 * from one value to another: every kind but a comment, an assignment, a
 * change of subtasks, parent or links, a change of its milestone or labels
 * (which name a milestone or a label of the project instead), and logged
 * time. An estimate is stored in minutes.
 */
export const TASK_CHANGE_KINDS = [
  'status',
  'priority',
  'due',
  'title',
  'estimate',
] as const satisfies readonly TaskEntryKind[];

/** One kind of change a task's history records. */
export type TaskChangeKind = (typeof TASK_CHANGE_KINDS)[number];

/**
 * Whether a value is a kind of task entry.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link TASK_ENTRY_KINDS}.
 */
export function isTaskEntryKind(value: unknown): value is TaskEntryKind {
  return isOneOf(TASK_ENTRY_KINDS, value);
}

/**
 * Whether a kind of task entry records a change of one of the task's own
 * values ({@link TASK_CHANGE_KINDS}).
 *
 * @param kind - The kind.
 * @returns Whether it's one of {@link TASK_CHANGE_KINDS}.
 */
export function isTaskChangeKind(kind: TaskEntryKind): kind is TaskChangeKind {
  return isOneOf(TASK_CHANGE_KINDS, kind);
}

/**
 * What an `assignees` entry says happened to the person it's about: they
 * were assigned to the task, or removed from it.
 */
export const TASK_ASSIGNMENT_CHANGES = ['assigned', 'unassigned'] as const;

/** One change an `assignees` entry records. */
export type TaskAssignmentChange = (typeof TASK_ASSIGNMENT_CHANGES)[number];

/**
 * The kinds of entry about another task of the project: a subtask added to
 * this task or removed from it (`subtasks`), this task put under a parent or
 * taken off it (`parent`), and another task linked to it or unlinked
 * (`link`, with the kind of link as seen from this task). The entry names
 * the other task.
 */
export const TASK_RELATION_KINDS = [
  'subtasks',
  'parent',
  'link',
] as const satisfies readonly TaskEntryKind[];

/** One kind of entry about another task. */
export type TaskRelationKind = (typeof TASK_RELATION_KINDS)[number];

/**
 * Whether a kind of task entry is about another task of the project
 * ({@link TASK_RELATION_KINDS}).
 *
 * @param kind - The kind.
 * @returns Whether it's one of {@link TASK_RELATION_KINDS}.
 */
export function isTaskRelationKind(kind: TaskEntryKind): kind is TaskRelationKind {
  return isOneOf(TASK_RELATION_KINDS, kind);
}

/**
 * What a `subtasks`, `parent` or `link` entry says happened: the other task
 * was added (as a subtask, as the parent, or as a linked task), or removed.
 */
export const TASK_RELATION_CHANGES = ['added', 'removed'] as const;

/** One change a `subtasks`, `parent` or `link` entry records. */
export type TaskRelationChange = (typeof TASK_RELATION_CHANGES)[number];

/**
 * What a `labels` entry says happened to the label it names: it was put on
 * the task, or taken off.
 */
export const TASK_LABEL_CHANGES = ['added', 'removed'] as const;

/** One change a `labels` entry records. */
export type TaskLabelChange = (typeof TASK_LABEL_CHANGES)[number];

/**
 * Whether a value is a change a `labels` entry records.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link TASK_LABEL_CHANGES}.
 */
export function isTaskLabelChange(value: unknown): value is TaskLabelChange {
  return isOneOf(TASK_LABEL_CHANGES, value);
}

/**
 * What a `time` entry says happened to the time it's about: it was logged,
 * corrected or removed. The entry's `task_time_version` row holds the time as
 * the change left it.
 */
export const TASK_TIME_CHANGES = ['logged', 'changed', 'removed'] as const;

/** One change a `time` entry records. */
export type TaskTimeChange = (typeof TASK_TIME_CHANGES)[number];

/**
 * Whether a value is a change a `time` entry records.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link TASK_TIME_CHANGES}.
 */
export function isTaskTimeChange(value: unknown): value is TaskTimeChange {
  return isOneOf(TASK_TIME_CHANGES, value);
}

/**
 * How a task is linked to another task of its project, as seen from it: the
 * two belong together (`related`, the same from both sides), it holds the
 * other up (`blocks`), or the other holds it up (`blocked_by`). Nothing
 * follows from a link by itself: a blocked task can still be started.
 */
export const TASK_LINK_KINDS = ['related', 'blocks', 'blocked_by'] as const;

/** One kind of link between two tasks, as seen from one of them. */
export type TaskLinkKind = (typeof TASK_LINK_KINDS)[number];

/**
 * Whether a value is a kind of link between tasks.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link TASK_LINK_KINDS}.
 */
export function isTaskLinkKind(value: unknown): value is TaskLinkKind {
  return isOneOf(TASK_LINK_KINDS, value);
}

/**
 * The same link as seen from the other task: a task that blocks another is
 * blocked by it, and related tasks are related both ways.
 *
 * @param kind - The link as seen from one task.
 * @returns The link as seen from the other.
 */
export function otherSideOfLink(kind: TaskLinkKind): TaskLinkKind {
  if (kind === 'blocks') {
    return 'blocked_by';
  }
  return kind === 'blocked_by' ? 'blocks' : 'related';
}

/**
 * What someone on a task is there as (`task_participant`): assigned to it,
 * doing the work, or subscribed to it, following it. Someone can be both,
 * with a row for each.
 */
export const TASK_PARTICIPANT_ROLES = ['assignee', 'subscriber'] as const;

/** One role of someone on a task. */
export type TaskParticipantRole = (typeof TASK_PARTICIPANT_ROLES)[number];

/**
 * The reminders about a task's due date the `task-reminders` job sends to
 * the people on it: the day before it's due, and the day after it passed
 * while the task is still open. Each is sent once per person and due date
 * (`task_reminder`).
 */
export const TASK_REMINDER_KINDS = ['due_soon', 'overdue'] as const;

/** One kind of reminder about a task's due date. */
export type TaskReminderKind = (typeof TASK_REMINDER_KINDS)[number];

/**
 * The status filters of a project's Tasks table: the tasks still worked on
 * (`open`), those done, those cancelled, and every task (`all`).
 */
export const TASK_STATUS_FILTERS = ['open', 'done', 'cancelled', 'all'] as const;

/** One status filter of the Tasks table. */
export type TaskStatusFilter = (typeof TASK_STATUS_FILTERS)[number];

/** The filter the Tasks table opens with. */
export const DEFAULT_TASK_STATUS_FILTER: TaskStatusFilter = 'open';

/**
 * Whether a value is a status filter of the Tasks table.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link TASK_STATUS_FILTERS}.
 */
export function isTaskStatusFilter(value: unknown): value is TaskStatusFilter {
  return isOneOf(TASK_STATUS_FILTERS, value);
}

/** The statuses each filter shows; `null` shows every status. */
const FILTER_STATUSES: Record<TaskStatusFilter, readonly TaskStatus[] | null> = {
  open: OPEN_TASK_STATUSES,
  done: ['done'],
  cancelled: ['cancelled'],
  all: null,
};

/**
 * The statuses a status filter shows.
 *
 * @param filter - The filter.
 * @returns The statuses, or `null` when the filter shows every status.
 */
export function statusesOfTaskFilter(filter: TaskStatusFilter): readonly TaskStatus[] | null {
  return FILTER_STATUSES[filter];
}

/**
 * The due-date filters of the Tasks table: the open tasks whose due date has
 * passed (`overdue`), the open tasks due from today through the next seven
 * days (`week`), and the tasks without a due date (`none`). "Today" is the
 * reader's, in their time zone.
 */
export const TASK_DUE_FILTERS = ['overdue', 'week', 'none'] as const;

/** One due-date filter of the Tasks table. */
export type TaskDueFilter = (typeof TASK_DUE_FILTERS)[number];

/**
 * Whether a value is a due-date filter of the Tasks table.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link TASK_DUE_FILTERS}.
 */
export function isTaskDueFilter(value: unknown): value is TaskDueFilter {
  return isOneOf(TASK_DUE_FILTERS, value);
}

/**
 * What the Milestone filter of a project's Tasks table and board holds for
 * the tasks in no milestone; any other value is a milestone's ID.
 */
export const NO_MILESTONE_FILTER = 'none';
