/**
 * @file A project's tasks (decision 0088). This is the module's public API:
 * creating tasks, changing their status and details, commenting on them
 * and editing their texts (with the people they mention and their files),
 * who may upload a file for one, read it and remove it, assigning them
 * and subscribing to them, breaking them down into subtasks and keeping
 * their checklists, reading one and listing a project's, listing the
 * reader's own across projects (My tasks), taking people off tasks
 * once they lost their place there, reading what an email about a task
 * may tell, where its sign-in link may take its person and the reminders of
 * due dates (decision 0091).
 * The code lives in the files next to
 * it, and nothing outside this folder imports them directly. Tasks reach
 * their project only through the projects module's own API, and have
 * nothing to do with requests.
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
  type TaskEntryView,
  type TaskMentionedPerson,
  type TaskPerson,
  type TaskSubtaskView,
  type TaskTextVersion,
  type TaskTextView,
  type TaskView,
} from './detail';
export { editTaskComment, editTaskDescription, type TaskEditResult } from './edits';
export { listTasks, type ListTasksOptions, type TaskListItem, type TaskSearchFound } from './list';
export { listTaskMentionable, type MentionableTaskPerson } from './mentions';
export {
  type QueuedTaskNews,
  readTaskUpdate,
  type TaskUpdate,
  type TaskUpdateAnchor,
} from './read-task-update';
export { checkTaskReminders, MAX_REMINDED_TASKS } from './reminders';
export { type TaskSignInTarget, taskSignInTarget } from './sign-in-target';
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
  updateTaskDetails,
} from './status';
export { default as tidyTaskPeople, type TaskPeopleScope } from './tidy-people';
