/**
 * @file A project's tasks (decision 0088). This is the module's public API:
 * the values a task can have, its number and address, and who may do what
 * with it. The code lives in the files next to it, and nothing outside this
 * folder imports them directly.
 *
 * Everything here is free of zod and of server code, so the database schema,
 * the services and client components can all import it.
 */
export {
  CLOSED_TASK_LANE_LIMIT,
  projectBoardPath,
  TASK_BOARD_LANES,
  TASK_GROUPED_LANES,
  type TaskMoveRefusal,
  taskMoveRefusal,
} from './board';
export {
  formatTaskNumber,
  MY_TASKS_PATH,
  newTaskPath,
  parseTaskReference,
  projectTasksPath,
  type TaskNumberInSearch,
  taskNumberInSearch,
  type TaskReference,
  taskNumberStartInSearch,
  taskPath,
} from './number';
export {
  DUE_SOON_DAYS,
  type DueWindow,
  dueWindow,
  isOverdue,
  mayAssign,
  mayChangeTask,
  mayCommentOnTask,
  mayCreateTask,
  mayEditTaskComment,
  mayEditTaskDescription,
  maySeeTaskVersions,
  maySubscribeOthers,
  maySubscribeToTask,
  taskStatusMoves,
} from './rules';
export {
  CLOSED_TASK_STATUSES,
  DEFAULT_TASK_PRIORITY,
  DEFAULT_TASK_STATUS,
  DEFAULT_TASK_STATUS_FILTER,
  isClosedTaskStatus,
  isTaskChangeKind,
  isTaskDueDay,
  isTaskDueFilter,
  isTaskEntryKind,
  isTaskPriority,
  isTaskStatus,
  isTaskStatusFilter,
  OPEN_TASK_STATUSES,
  statusesOfTaskFilter,
  TASK_ASSIGNMENT_CHANGES,
  TASK_CHANGE_KINDS,
  TASK_DUE_FILTERS,
  TASK_EARLIEST_DUE,
  TASK_ENTRY_KINDS,
  TASK_LATEST_DUE,
  TASK_PARTICIPANT_ROLES,
  TASK_PRIORITIES,
  TASK_STATUS_FILTERS,
  TASK_STATUSES,
  type TaskAssignmentChange,
  type TaskChangeKind,
  type TaskDueFilter,
  type TaskEntryKind,
  type TaskParticipantRole,
  type TaskPriority,
  type TaskStatus,
  type TaskStatusFilter,
} from './values';
