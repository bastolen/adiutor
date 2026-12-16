/**
 * @file A project's tasks (decision 0088). This is the module's public API:
 * creating tasks. The code lives in the files next to it, and nothing
 * outside this folder imports them directly. Tasks reach their project only
 * through the projects module's own API, and have nothing to do with
 * requests.
 */
export { createTask, type NewTask } from './create';
