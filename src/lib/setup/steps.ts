/**
 * @file The steps of the guided setup, in order, and the rules about them:
 * whether each is done, which one comes next and what's left. A new step is
 * an entry in {@link SETUP_STEPS}: the step list, "Step 1 of 3" and the
 * dashboard's notice follow it.
 */

/** The groups the step list shows the steps in. */
export type SetupStepGroup = 'required';

/** The setup's steps, in order, each with its group and its page. */
export const SETUP_STEPS = [
  /** The first Admin's account. Its page works once, so it's never linked to. */
  { key: 'account', group: 'required', path: '/setup' },
  /** The Admin's second sign-in step, which their role requires. */
  { key: 'security', group: 'required', path: '/setup/security' },
  /** The name users see, the languages, the time zone and the time format. */
  { key: 'basics', group: 'required', path: '/setup/basics' },
] as const satisfies readonly { key: string; group: SetupStepGroup; path: `/setup${string}` }[];

/** A step's key, e.g. `basics`. */
export type SetupStepKey = (typeof SETUP_STEPS)[number]['key'];

/**
 * The steps whose being done is stored (the `setup.guide` setting). The other
 * two are read from the account: it exists, and it has the MFA its role
 * requires, so the list can't say something the MFA rules deny.
 */
export const STORED_STEP_KEYS = ['basics'] as const satisfies readonly SetupStepKey[];

/** The key of a step whose being done is stored. */
export type StoredStepKey = (typeof STORED_STEP_KEYS)[number];

/** How far the guided setup is, as the `setup.guide` setting stores it. */
export interface SetupGuide {
  /** The steps that are done, by key; a step that isn't there is left. */
  steps: Partial<Record<StoredStepKey, 'done'>>;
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

/** Whether a step is done. */
export type SetupStepState = 'done' | 'left';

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
  /** Whether it's done. */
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
 * Every step with its state, in order, for the step list. A step can be
 * opened once the required steps before it are done, so the list never links
 * to a page that sends the visitor back.
 *
 * @param progress - How far the setup is, for the person looking.
 * @returns The steps.
 */
export function setupSteps(progress: SetupProgress): SetupStep[] {
  const done: Record<SetupStepKey, boolean> = {
    account: progress.accountMade,
    security: progress.secured,
    basics: progress.accountMade && !isBasicsMissing(progress.guide),
  };
  return SETUP_STEPS.map(({ key, group, path }, index) => {
    const reachable = SETUP_STEPS.slice(0, index).every((step) => done[step.key]);
    return {
      key,
      group,
      href: key !== 'account' && reachable ? path : null,
      state: done[key] ? 'done' : 'left',
    };
  });
}

/**
 * Where "Continue setup" and the Setup guide button go: the first step that's
 * left, or the basics once none is, whose values can be changed again.
 *
 * @param progress - How far the setup is, for the person looking.
 * @returns The step's page.
 */
export function nextSetupPath(progress: SetupProgress): string {
  const next = setupSteps(progress).find(({ state }) => state === 'left');
  return setupPath(next?.key ?? 'basics');
}

/**
 * The steps the dashboard's notice names: those left while a guided setup
 * was started and isn't finished. None on an installation without one.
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
