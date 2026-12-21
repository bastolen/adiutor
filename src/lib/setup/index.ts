/**
 * @file The guided setup's steps (decision 0097): which there are, where each
 * is, and what's left, and the server check's states. This is the module's
 * public API; the code lives in the files next to it.
 *
 * Free of zod and of server code, so the services, the pages and client
 * components can all import it.
 */
export {
  type AddressState,
  type CheckName,
  type CheckStatus,
  checkStatuses,
  type ServerChecks,
} from './checks';
export {
  areRequiredStepsDone,
  isBasicsMissing,
  isOptionalStep,
  isPassedStepState,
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
  SETUP_DONE_PATH,
  setupPath,
  setupPathAfter,
  setupPathBefore,
  setupSteps,
  setupStepsLeft,
} from './steps';
