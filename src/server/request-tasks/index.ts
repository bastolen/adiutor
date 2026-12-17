/**
 * @file Requests and tasks together (decision 0090). This is the module's
 * public API: linking a request to a task and removing the link, from
 * either one's page; turning a request into a task; and reading a task's
 * requests and a request's tasks, each only for readers of both. It's the
 * one place that imports both the requests module and the tasks module, each
 * through its public API: each side is checked by its own module, and
 * neither module imports the other. The code lives in the files next to it,
 * and nothing outside this folder imports them directly.
 */
export { linkRequestToTask, linkTaskToRequest, unlinkRequestAndTask } from './links';
export {
  type RequestTaskLinkView,
  type RequestTasksView,
  requestsOfTask,
  type TaskRequestsView,
  type TaskRequestView,
  tasksOfRequestPage,
} from './read';
export { createTaskFromRequest, type NewTaskFromRequest, requestForNewTask } from './turn';
