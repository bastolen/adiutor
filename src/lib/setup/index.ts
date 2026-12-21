/**
 * @file The guided setup's steps (decision 0097): which there are, where each
 * is, and what's left. This is the module's public API; the code lives in the
 * file next to it.
 *
 * Free of zod and of server code, so the services, the pages and client
 * components can all import it.
 */
export {
  areRequiredStepsDone,
  isBasicsMissing,
  isOptionalStep,
  leftSetupPath,
  nextSetupPath,
  OPTIONAL_STEP_KEYS,
  type OptionalStepKey,
  type PassedStepState,
  type SetupGuide,
  type SetupProgress,
  type SetupStep,
  type SetupStepGroup,
  type SetupStepKey,
  type SetupStepState,
  SETUP_STEPS,
  setupPath,
  setupPathAfter,
  setupPathBefore,
  setupSteps,
  setupStepsLeft,
} from './steps';
