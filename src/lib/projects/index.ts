/**
 * @file Projects (decision 0088). This is the module's public API: the levels
 * a company is given in a project, the project's key, and what its labels'
 * values may be. The code lives in the files next to it, and nothing outside
 * this folder imports them directly.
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
export {
  DEFAULT_LABEL_TONE,
  isLabelKey,
  isLabelTone,
  LABEL_KEY_MAX_LENGTH,
  LABEL_KEY_PATTERN,
  LABEL_TONES,
  type LabelTone,
  labelFilterParam,
  labelKeyFromName,
  parseLabelFilter,
} from './labels';
export { isProjectLevel, PROJECT_LEVELS, type ProjectLevel, WORK_LEVEL } from './values';
