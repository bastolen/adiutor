/**
 * @file Tests for the rules of the guided setup's steps.
 */
import { describe, expect, it } from 'vitest';

import {
  isBasicsMissing,
  nextSetupPath,
  type SetupGuide,
  type SetupProgress,
  setupSteps,
  setupStepsLeft,
} from './steps';

/** A guided setup that was just started. */
const STARTED: SetupGuide = { steps: {}, finishedAt: null };

/** One with its basics done. */
const BASICS_DONE: SetupGuide = { steps: { basics: 'done' }, finishedAt: null };

/**
 * How far a setup is.
 *
 * @param change - What differs from an Admin with everything done.
 * @returns The progress.
 */
function progress(change: Partial<SetupProgress> = {}): SetupProgress {
  return { accountMade: true, secured: true, guide: BASICS_DONE, ...change };
}

/**
 * The steps in short: each step's key, state and page.
 *
 * @param of - How far the setup is.
 * @returns E.g. `['basics', 'left', '/setup/basics']` per step.
 */
function inShort(of: SetupProgress) {
  return setupSteps(of).map(({ key, state, href }) => [key, state, href]);
}

describe('setupSteps', () => {
  it('has nothing done or linked before the account', () => {
    expect(inShort({ accountMade: false, secured: false, guide: null })).toEqual([
      ['account', 'left', null],
      ['security', 'left', null],
      ['basics', 'left', null],
    ]);
  });

  it('links to a step once the required ones before it are done', () => {
    expect(inShort(progress({ secured: false, guide: STARTED }))).toEqual([
      ['account', 'done', null],
      ['security', 'left', '/setup/security'],
      ['basics', 'left', null],
    ]);
    expect(inShort(progress({ guide: STARTED }))).toEqual([
      ['account', 'done', null],
      ['security', 'done', '/setup/security'],
      ['basics', 'left', '/setup/basics'],
    ]);
  });

  it('counts the basics as done on an installation without a guided setup', () => {
    expect(inShort(progress({ guide: null }))).toEqual([
      ['account', 'done', null],
      ['security', 'done', '/setup/security'],
      ['basics', 'done', '/setup/basics'],
    ]);
  });
});

describe('isBasicsMissing', () => {
  it('holds only for a guided setup whose basics are left', () => {
    expect(isBasicsMissing(STARTED)).toBe(true);
    expect(isBasicsMissing(BASICS_DONE)).toBe(false);
    expect(isBasicsMissing(null)).toBe(false);
  });
});

describe('nextSetupPath', () => {
  it('is the first step left, or the basics once none is', () => {
    expect(nextSetupPath(progress({ secured: false, guide: STARTED }))).toBe('/setup/security');
    expect(nextSetupPath(progress({ guide: STARTED }))).toBe('/setup/basics');
    expect(nextSetupPath(progress())).toBe('/setup/basics');
    expect(nextSetupPath(progress({ guide: null }))).toBe('/setup/basics');
  });
});

describe('setupStepsLeft', () => {
  it('names the steps left while the setup was started and is not finished', () => {
    expect(setupStepsLeft(progress({ guide: STARTED }))).toEqual(['basics']);
    expect(setupStepsLeft(progress())).toEqual([]);
  });

  it('names none without a guided setup, or once it is finished', () => {
    expect(setupStepsLeft(progress({ secured: false, guide: null }))).toEqual([]);
    expect(setupStepsLeft(progress({ guide: { ...STARTED, finishedAt: new Date() } }))).toEqual([]);
  });
});
