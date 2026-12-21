/**
 * @file The setup of a new installation (decision 0097): the first Admin's
 * account, the guided setup's progress, its Basics step, leaving the steps
 * that can be skipped, the server check, finishing, and the dashboard's
 * notice that it isn't finished.
 * This is the module's public API; the code lives in the files next to it.
 */
export { saveSetupBasics, type SetupBasicsInput } from './basics';
export { readServerChecks } from './checks';
export { default as finishSetup } from './finish';
export { readSetupGuide, setupProgressOf } from './guide';
export { dismissSetupNotice, isSetupNoticeDismissed } from './notice';
export { default as passSetupStep } from './pass-step';
export {
  isSetUp,
  isWebSetupOpen,
  setUpPlatform,
  type SetupInput,
  type SetupResult,
} from './platform';
export { default as isSetupStepSet } from './step-contents';
