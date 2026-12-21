/**
 * @file Tests for the rules of the guided setup's steps.
 */
import { describe, expect, it } from 'vitest';

import {
  areRequiredStepsDone,
  isBasicsMissing,
  isOptionalStep,
  leftSetupPath,
  nextSetupPath,
  OPTIONAL_STEP_KEYS,
  type SetupGuide,
  type SetupProgress,
  setupPathAfter,
  setupPathBefore,
  setupSteps,
  setupStepsLeft,
} from './steps';

/** A guided setup that was just started. */
const STARTED: SetupGuide = { steps: {}, finishedAt: null };

/** One with its basics done. */
const BASICS_DONE: SetupGuide = { steps: { basics: 'done' }, finishedAt: null };

/** One whose Admin set the mail server, skipped the branding, and left for later. */
const HALFWAY: SetupGuide = {
  steps: { basics: 'done', email: 'done', branding: 'skipped' },
  finishedAt: null,
};

/** One whose Admin went through every step. */
const EVERY_STEP: SetupGuide = {
  steps: {
    basics: 'done',
    email: 'done',
    branding: 'skipped',
    requests: 'skipped',
    extras: 'skipped',
    people: 'done',
  },
  finishedAt: null,
};

/**
 * How far a setup is.
 *
 * @param change - What differs from an Admin with every required step done.
 * @returns The progress.
 */
function progress(change: Partial<SetupProgress> = {}): SetupProgress {
  return { accountMade: true, secured: true, guide: BASICS_DONE, ...change };
}

/**
 * The required steps in short: each step's key, state and page.
 *
 * @param of - How far the setup is.
 * @returns E.g. `['basics', 'left', '/setup/basics']` per step.
 */
function requiredInShort(of: SetupProgress) {
  return setupSteps(of).flatMap(({ key, group, state, href }) =>
    group === 'required' ? [[key, state, href]] : [],
  );
}

/**
 * The steps that can be skipped, in short, as {@link requiredInShort}.
 *
 * @param of - How far the setup is.
 * @returns E.g. `['email', 'left', '/setup/email']` per step.
 */
function optionalInShort(of: SetupProgress) {
  return setupSteps(of).flatMap(({ key, group, state, href }) =>
    group === 'optional' ? [[key, state, href]] : [],
  );
}

describe('setupSteps', () => {
  it('has nothing done or linked before the account', () => {
    const before = { accountMade: false, secured: false, guide: null };
    expect(requiredInShort(before)).toEqual([
      ['account', 'left', null],
      ['security', 'left', null],
      ['basics', 'left', null],
    ]);
    expect(optionalInShort(before)).toEqual(OPTIONAL_STEP_KEYS.map((key) => [key, 'left', null]));
  });

  it('links to a step once the required ones before it are done', () => {
    expect(requiredInShort(progress({ secured: false, guide: STARTED }))).toEqual([
      ['account', 'done', null],
      ['security', 'left', '/setup/security'],
      ['basics', 'left', null],
    ]);
    expect(requiredInShort(progress({ guide: STARTED }))).toEqual([
      ['account', 'done', null],
      ['security', 'done', '/setup/security'],
      ['basics', 'left', '/setup/basics'],
    ]);
    expect(optionalInShort(progress({ guide: STARTED }))).toEqual(
      OPTIONAL_STEP_KEYS.map((key) => [key, 'left', null]),
    );
  });

  it('opens every step that can be skipped once the required ones are done, in any order', () => {
    expect(optionalInShort(progress())).toEqual(
      OPTIONAL_STEP_KEYS.map((key) => [key, 'left', `/setup/${key}`]),
    );
    expect(optionalInShort(progress({ guide: HALFWAY }))).toEqual([
      ['email', 'done', '/setup/email'],
      ['branding', 'skipped', '/setup/branding'],
      ['requests', 'left', '/setup/requests'],
      ['extras', 'left', '/setup/extras'],
      ['people', 'left', '/setup/people'],
    ]);
  });

  it('links to none of them while the second step is missing, whatever is stored', () => {
    expect(optionalInShort(progress({ secured: false, guide: HALFWAY }))[0]).toEqual([
      'email',
      'done',
      null,
    ]);
  });

  it('counts every stored step as done on an installation without a guided setup', () => {
    expect(requiredInShort(progress({ guide: null }))).toEqual([
      ['account', 'done', null],
      ['security', 'done', '/setup/security'],
      ['basics', 'done', '/setup/basics'],
    ]);
    expect(optionalInShort(progress({ guide: null }))).toEqual(
      OPTIONAL_STEP_KEYS.map((key) => [key, 'done', `/setup/${key}`]),
    );
  });
});

describe('areRequiredStepsDone', () => {
  it('holds without the steps that can be skipped, and only with every required one', () => {
    expect(areRequiredStepsDone(setupSteps(progress()))).toBe(true);
    expect(areRequiredStepsDone(setupSteps(progress({ guide: null })))).toBe(true);
    expect(areRequiredStepsDone(setupSteps(progress({ guide: STARTED })))).toBe(false);
    expect(areRequiredStepsDone(setupSteps(progress({ secured: false })))).toBe(false);
  });
});

describe('isBasicsMissing', () => {
  it('holds only for a guided setup whose basics are left', () => {
    expect(isBasicsMissing(STARTED)).toBe(true);
    expect(isBasicsMissing(BASICS_DONE)).toBe(false);
    expect(isBasicsMissing(null)).toBe(false);
  });
});

describe('the server check', () => {
  /**
   * The last step, as the list shows it.
   *
   * @param of - How far the setup is.
   * @returns The step.
   */
  const last = (of: SetupProgress) => setupSteps(of).at(-1);

  it('is done once the setup is finished, and opens with the steps that can be skipped', () => {
    expect(last(progress({ guide: STARTED }))).toMatchObject({ state: 'left', href: null });
    expect(last(progress())).toEqual({
      key: 'checks',
      group: 'finish',
      state: 'left',
      href: '/setup/checks',
    });
    expect(last(progress({ guide: { ...HALFWAY, finishedAt: new Date() } }))?.state).toBe('done');
    expect(last(progress({ guide: null }))?.state).toBe('done');
  });
});

describe('leftSetupPath', () => {
  it('is the first step left, past those done and skipped', () => {
    expect(leftSetupPath(progress({ secured: false, guide: STARTED }))).toBe('/setup/security');
    expect(leftSetupPath(progress({ guide: STARTED }))).toBe('/setup/basics');
    expect(leftSetupPath(progress())).toBe('/setup/email');
    expect(leftSetupPath(progress({ guide: HALFWAY }))).toBe('/setup/requests');
  });

  it('is the server check once every other step was left', () => {
    expect(leftSetupPath(progress({ guide: EVERY_STEP }))).toBe('/setup/checks');
  });

  it('is nothing once the setup is finished, or without a guided setup', () => {
    expect(leftSetupPath(progress({ guide: { ...HALFWAY, finishedAt: new Date() } }))).toBeNull();
    expect(leftSetupPath(progress({ guide: null }))).toBeNull();
  });
});

describe('nextSetupPath', () => {
  it('is the first step left, or the basics once the setup is finished', () => {
    expect(nextSetupPath(progress({ guide: HALFWAY }))).toBe('/setup/requests');
    expect(nextSetupPath(progress({ guide: { ...EVERY_STEP, finishedAt: new Date() } }))).toBe(
      '/setup/basics',
    );
    expect(nextSetupPath(progress({ guide: null }))).toBe('/setup/basics');
  });
});

describe('setupPathAfter', () => {
  it('walks through the steps in order, whether they are done or not', () => {
    expect(OPTIONAL_STEP_KEYS.map(setupPathAfter)).toEqual([
      '/setup/branding',
      '/setup/requests',
      '/setup/extras',
      '/setup/people',
      '/setup/checks',
    ]);
    expect(setupPathAfter('checks')).toBeNull();
    expect(setupPathAfter('basics')).toBe('/setup/email');
  });
});

describe('setupPathBefore', () => {
  it('goes back in the same order', () => {
    expect(setupPathBefore('email')).toBe('/setup/basics');
    expect(setupPathBefore('people')).toBe('/setup/extras');
    expect(setupPathBefore('account')).toBeNull();
  });
});

describe('isOptionalStep', () => {
  it('knows the steps that can be skipped, and nothing else', () => {
    expect(OPTIONAL_STEP_KEYS.every(isOptionalStep)).toBe(true);
    expect(isOptionalStep('basics')).toBe(false);
    expect(isOptionalStep('')).toBe(false);
  });
});

describe('setupStepsLeft', () => {
  it('names the steps nobody did or skipped, while the setup is not finished', () => {
    expect(setupStepsLeft(progress())).toEqual([...OPTIONAL_STEP_KEYS, 'checks']);
    expect(setupStepsLeft(progress({ guide: HALFWAY }))).toEqual([
      'requests',
      'extras',
      'people',
      'checks',
    ]);
    expect(setupStepsLeft(progress({ guide: EVERY_STEP }))).toEqual(['checks']);
  });

  it('names none without a guided setup, or once it is finished', () => {
    expect(setupStepsLeft(progress({ secured: false, guide: null }))).toEqual([]);
    expect(setupStepsLeft(progress({ guide: { ...STARTED, finishedAt: new Date() } }))).toEqual([]);
  });
});
