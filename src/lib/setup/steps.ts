/**
 * @file The steps of the guided setup, in order, and the rules about them:
 * whether each is done or skipped, which one comes next and what's left. A
 * new step is an entry in {@link SETUP_STEPS}: the step list, "Step 1 of 9"
 * and the dashboard's notice follow it.
 */

/**
 * The groups the step list shows the steps in: those everyone does, those
 * that can be skipped, and the last one, which finishes the setup.
 */
export type SetupStepGroup = 'required' | 'optional' | 'finish';

/** The page that says the setup is finished. It's no step: nothing is done there. */
export const SETUP_DONE_PATH = '/setup/done';

/** The setup's steps, in order, each with its group and its page. */
export const SETUP_STEPS = [
  /** The first Admin's account. Its page works once, so it's never linked to. */
  { key: 'account', group: 'required', path: '/setup' },
  /** The Admin's second sign-in step, which their role requires. */
  { key: 'security', group: 'required', path: '/setup/security' },
  /** The name users see, the languages, the time zone and the time format. */
  { key: 'basics', group: 'required', path: '/setup/basics' },
  /** The mail server, incoming mail, and signing in with GitHub, Google and Microsoft. */
  { key: 'email', group: 'optional', path: '/setup/email' },
  /** The logo, the icon, the brand colours, and light and dark mode. */
  { key: 'branding', group: 'optional', path: '/setup/branding' },
  /** Request numbers, logged time, ratings, projects and attachments. */
  { key: 'requests', group: 'optional', path: '/setup/requests' },
  /** Request types, fields, tags, shared replies, SLAs and integrations. */
  { key: 'extras', group: 'optional', path: '/setup/extras' },
  /** The other staff, and the first company. */
  { key: 'people', group: 'optional', path: '/setup/people' },
  /** How the server runs, and the button that finishes the setup. */
  { key: 'checks', group: 'finish', path: '/setup/checks' },
] as const satisfies readonly { key: string; group: SetupStepGroup; path: `/setup${string}` }[];

/** A step's key, e.g. `basics`. */
export type SetupStepKey = (typeof SETUP_STEPS)[number]['key'];

/** The key of a step that can be skipped. */
export type OptionalStepKey = Extract<(typeof SETUP_STEPS)[number], { group: 'optional' }>['key'];

/** The steps that can be skipped, in order. */
export const OPTIONAL_STEP_KEYS: readonly OptionalStepKey[] = SETUP_STEPS.flatMap((step) =>
  step.group === 'optional' ? [step.key] : [],
);

/**
 * Whether a value names a step that can be skipped.
 *
 * @param value - The value, e.g. a form's field.
 * @returns Whether it does.
 */
export function isOptionalStep(value: string): value is OptionalStepKey {
  return OPTIONAL_STEP_KEYS.some((key) => key === value);
}

/** How a step was left that can be skipped: with "Continue", or with "Skip for now". */
export type PassedStepState = 'done' | 'skipped';

/**
 * Whether a value is one of the ways to leave a step that can be skipped.
 *
 * @param value - The value, e.g. of the button that was pressed.
 * @returns Whether it is.
 */
export function isPassedStepState(value: string): value is PassedStepState {
  return value === 'done' || value === 'skipped';
}

/**
 * How far the guided setup is, as the `setup.guide` setting stores it. Of the
 * required steps only the basics are stored. The other two are read from the
 * account: it exists, and it has the MFA its role requires, so the list can't
 * say something the MFA rules deny. The last step isn't stored either: it's
 * done once the setup is finished.
 */
export interface SetupGuide {
  /** How each stored step was left, by key; a step that isn't there is left to do. */
  steps: { basics?: 'done' } & Partial<Record<OptionalStepKey, PassedStepState>>;
  /** When the setup was finished, for everyone, or `null` until then. */
  finishedAt: Date | null;
}

/** What the rules need to know to say how far the setup is, for the person looking. */
export interface SetupProgress {
  /** Whether the first Admin's account exists (whoever sees a later step has one). */
  accountMade: boolean;
  /** Whether the person looking has the second step their role requires. */
  secured: boolean;
  /**
   * The stored progress, or `null` when this installation has no guided
   * setup (it was set up before there was one): its stored steps count as
   * done then, so nobody is ever sent to them.
   */
  guide: SetupGuide | null;
}

/** Whether a step is done, was skipped, or is left to do. */
export type SetupStepState = PassedStepState | 'left';

/** A step as the step list shows it. */
export interface SetupStep {
  /** The step. */
  key: SetupStepKey;
  /** The group it's in. */
  group: SetupStepGroup;
  /**
   * Its page, or `null` when it can't be opened from the list: the account,
   * and a step after a required one that's left.
   */
  href: string | null;
  /** Whether it's done, skipped or left. */
  state: SetupStepState;
}

/**
 * A step's page.
 *
 * @param key - The step.
 * @returns Its path, e.g. `/setup/basics`.
 */
export function setupPath(key: SetupStepKey): string {
  return SETUP_STEPS.find((step) => step.key === key)?.path ?? '/setup';
}

/**
 * Whether the basics still have to be filled in: a guided setup was started
 * and they aren't done. An installation without one is never missing them.
 *
 * @param guide - The stored progress, or `null`.
 * @returns Whether they are.
 */
export function isBasicsMissing(guide: SetupGuide | null): boolean {
  return guide !== null && guide.steps.basics !== 'done';
}

/**
 * How a step stands. Without a guided setup every stored step counts as done:
 * the installation was set up in another way.
 *
 * @param key - The step.
 * @param progress - How far the setup is, for the person looking.
 * @returns Whether it's done, skipped or left.
 */
function stateOf(key: SetupStepKey, progress: SetupProgress): SetupStepState {
  const { accountMade, secured, guide } = progress;
  if (key === 'account') {
    return accountMade ? 'done' : 'left';
  }
  if (key === 'security') {
    return secured ? 'done' : 'left';
  }
  if (guide === null) {
    return accountMade ? 'done' : 'left';
  }
  if (key === 'checks') {
    return guide.finishedAt ? 'done' : 'left';
  }
  return guide.steps[key] ?? 'left';
}

/**
 * Every step with its state, in order, for the step list. A step can be
 * opened once the required steps before it are done, so the list never links
 * to a page that sends the visitor back; the steps that can be skipped open
 * in any order.
 *
 * @param progress - How far the setup is, for the person looking.
 * @returns The steps.
 */
export function setupSteps(progress: SetupProgress): SetupStep[] {
  return SETUP_STEPS.map(({ key, group, path }, index) => {
    const reachable = SETUP_STEPS.slice(0, index).every(
      (step) => step.group !== 'required' || stateOf(step.key, progress) === 'done',
    );
    return {
      key,
      group,
      href: key !== 'account' && reachable ? path : null,
      state: stateOf(key, progress),
    };
  });
}

/**
 * Whether every required step is done, so the app is open and the setup can
 * be left for later.
 *
 * @param steps - Every step ({@link setupSteps}).
 * @returns Whether they are.
 */
export function areRequiredStepsDone(steps: readonly SetupStep[]): boolean {
  return steps.every(({ group, state }) => group !== 'required' || state === 'done');
}

/**
 * The page of the first step that's left to do.
 *
 * @param progress - How far the setup is, for the person looking.
 * @returns The step's page, or `null` when none is left, or the setup was finished.
 */
export function leftSetupPath(progress: SetupProgress): string | null {
  if (progress.guide?.finishedAt) {
    return null;
  }
  const left = setupSteps(progress).find(({ state }) => state === 'left');
  return left ? setupPath(left.key) : null;
}

/**
 * Where "Continue setup" and the Setup guide button go: the first step that's
 * left, or the basics once none is, whose values can be changed again.
 *
 * @param progress - How far the setup is, for the person looking.
 * @returns The step's page.
 */
export function nextSetupPath(progress: SetupProgress): string {
  return leftSetupPath(progress) ?? setupPath('basics');
}

/**
 * The page of the step before a step, for the button that goes back.
 *
 * @param key - The step.
 * @returns The step before's page, or `null` for the first one.
 */
export function setupPathBefore(key: SetupStepKey): string | null {
  const index = SETUP_STEPS.findIndex((step) => step.key === key);
  return SETUP_STEPS[index - 1]?.path ?? null;
}

/**
 * The page of the step after a step, whether that's done or not: the button
 * that goes on walks through them in order.
 *
 * @param key - The step.
 * @returns The next step's page, or `null` after the last one.
 */
export function setupPathAfter(key: SetupStepKey): string | null {
  const index = SETUP_STEPS.findIndex((step) => step.key === key);
  return SETUP_STEPS[index + 1]?.path ?? null;
}

/**
 * The steps the dashboard's notice names: those left while a guided setup
 * was started and isn't finished. A skipped step isn't one: someone decided
 * about it. None on an installation without a guided setup.
 *
 * @param progress - How far the setup is, for the person looking.
 * @returns The keys of the steps left, in order.
 */
export function setupStepsLeft(progress: SetupProgress): SetupStepKey[] {
  if (progress.guide === null || progress.guide.finishedAt !== null) {
    return [];
  }
  return setupSteps(progress).flatMap(({ key, state }) => (state === 'left' ? [key] : []));
}
