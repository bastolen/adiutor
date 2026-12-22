/**
 * @file A project's tasks (decision 0088). This is the module's public API:
 * creating tasks, changing their status and details, commenting on them
 * and editing their texts (with the people they mention and their files),
 * deleting an earlier version of one for good (decision 0099),
 * who may upload a file for one, read it and remove it, assigning them
 * and subscribing to them, breaking them down into subtasks, keeping
 * their checklists, putting them in their project's milestones and
 * labelling them, logging the time worked on them (decision 0093) and
 * linking them to each other and to requests (whose
 * side the module that links them checks), reading one and listing a project's, reading a
 * project's overview (the numbers of its tasks, milestones and workload), listing the
 * reader's own across projects (My tasks), taking people off tasks
 * once they lost their place there, reading what an email about a task
 * may tell, where its sign-in link may take its person and the reminders of
 * due dates (decision 0091). The code lives in the files next to
 * it, and nothing outside this folder imports them directly. Tasks reach
 * their project only through the projects module's own API, and never
 * import the requests module: a request is only an ID here, linked by
 * `src/server/request-tasks/`.
 */
export {
  listTaskAssigneeChoices,
  type TaskAssigneeChoice,
  type TaskAssigneeChoices,
} from './assignee-filter';
export {
  type AssignableTaskPerson,
  changeTaskAssignees,
  listAssignable,
  MAX_TASK_PEOPLE_CHANGES,
} from './assignees';
export {
  mayAttachToTasks,
  mayReadTaskFile,
  removeTaskAttachment,
  type TaskAttachmentView,
  type TaskFileView,
} from './attachments';
export {
  listTaskBoard,
  type TaskBoard,
  type TaskBoardCard,
  type TaskBoardLane,
  type TaskBoardOptions,
} from './board';
export {
  addChecklistItem,
  type ChecklistChangeResult,
  editChecklistItem,
  moveChecklistItem,
  removeChecklistItem,
  tickChecklistItem,
} from './checklist';
export { commentOnTask } from './comments';
export { createTask, type NewTask } from './create';
export {
  getTask,
  MAX_EARLIER_TASK_CHUNKS,
  TASK_HISTORY_CHUNK,
  type TaskChecklistItemView,
  type TaskChoices,
  type TaskEntryTimeView,
  type TaskEntryView,
  type TaskLinkedView,
  type TaskMentionedPerson,
  type TaskPerson,
  type TaskSubtaskView,
  type TaskTextVersion,
  type TaskTextView,
  type TaskTimeEntryView,
  type TaskTimeView,
  type TaskView,
} from './detail';
export { default as deleteTask, eraseNextTasks } from './delete';
export { default as deleteTaskTextVersion } from './delete-version';
export { editTaskComment, editTaskDescription, type TaskEditResult } from './edits';
export { changeTaskLabels, type TaskLabelsChangeResult, type TaskLabelView } from './labels';
export { linkTask, type TaskLinkChangeResult, unlinkTask } from './links';
export { listTasks, type ListTasksOptions, type TaskListItem, type TaskSearchFound } from './list';
export { listTaskMentionable, type MentionableTaskPerson } from './mentions';
export { default as listTaskNumbers } from './numbers';
export { setTaskMilestone, type TaskMilestoneView } from './milestone';
export {
  CLOSED_MILESTONES_SHOWN,
  OVERDUE_SHOWN,
  type ProjectOverview,
  type ProjectOverviewMilestone,
  type ProjectOverviewOptions,
  type ProjectWorkload,
  type ProjectWorkloadCounts,
  type ProjectWorkloadRow,
  readProjectOverview,
} from './overview';
export {
  type QueuedTaskNews,
  readTaskUpdate,
  type TaskUpdate,
  type TaskUpdateAnchor,
} from './read-task-update';
export { checkTaskReminders, TASK_REMINDER_PAGE } from './reminders';
export { type TaskSignInTarget, taskSignInTarget } from './sign-in-target';
export {
  linkTaskWithRequest,
  listProjectsForNewTask,
  type ProjectForNewTask,
  projectForNewTask,
  requestHasAllTasks,
  requestIdsOfTask,
  type RequestTaskView,
  type RequestToLink,
  tasksOfRequest,
  taskToLinkRequest,
  unlinkTaskFromRequest,
} from './request-links';
export {
  countMyOpenTasks,
  listMyTaskProjects,
  listMyTasks,
  type ListMyTasksOptions,
  type MyTaskListItem,
  type MyTaskProject,
  showsMyTasks,
} from './my-tasks';
export {
  changeTaskSubscribers,
  listTaskSubscribable,
  type SubscribableTaskPerson,
  subscribeToTask,
  unsubscribeFromTask,
} from './subscribers';
export {
  addSubtask,
  type RelatedTaskView,
  removeSubtask,
  type SubtaskChangeResult,
  taskForNewSubtask,
} from './subtasks';
export {
  changeTaskStatus,
  type TaskChangeResult,
  type TaskDetails,
  type TaskEstimateInput,
  updateTaskDetails,
} from './status';
export {
  type ChangeTaskTimeInput,
  changeTaskTime,
  type LogTaskTimeInput,
  logTaskTime,
  type RemoveTaskTimeInput,
  removeTaskTime,
} from './time';
export { default as tidyTaskPeople, type TaskPeopleScope } from './tidy-people';
