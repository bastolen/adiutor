/**
 * @file Projects (decision 0088). This is the module's public API: the levels
 * a company is given in a project, and the project's key. The code lives in
 * the files next to it, and nothing outside this folder imports them
 * directly.
 *
 * Everything here is free of zod and of server code, so the database schema,
 * the services and client components can all import it.
 */
export {
  isProjectKey,
  PROJECT_KEY_MAX_LENGTH,
  PROJECT_KEY_MIN_LENGTH,
  PROJECT_KEY_INPUT_PATTERN,
  PROJECT_KEY_PATTERN,
  projectKeyFromName,
} from './keys';
export { isProjectLevel, PROJECT_LEVELS, type ProjectLevel, WORK_LEVEL } from './values';
