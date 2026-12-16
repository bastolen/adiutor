/**
 * @file A project's tasks (decision 0088). This is the module's public API:
 * creating tasks, changing their status and details, commenting on them
 * and editing their texts. The code lives in the files next to it, and nothing
 * outside this folder imports them directly. Tasks reach their project only
 * through the projects module's own API, and have nothing to do with
 * requests.
 */
export { commentOnTask } from './comments';
export { createTask, type NewTask } from './create';
export { editTaskComment, editTaskDescription, type TaskEditResult } from './edits';
export {
  changeTaskStatus,
  type TaskChangeResult,
  type TaskDetails,
  updateTaskDetails,
} from './status';
