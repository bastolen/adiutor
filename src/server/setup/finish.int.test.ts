/**
 * @file Integration tests for finishing the guided setup: what's stored for
 * the steps nobody left, and for whoever finishes second.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import type { SetupGuide } from '@/lib/setup';
import { environmentCredentials } from '@/lib/sign-in/providers';

import {
  atTheSameMoment,
  saveSettings,
  setupTestContext,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { updateSetting } from '../settings';
import finishSetup from './finish';
import { readSetupGuide } from './guide';
import type { SetupEnvironment } from './step-contents';

const { ctx, db } = setupTestContext();

/** A server whose environment sets nothing, whatever the machine running the tests has. */
const NOTHING: SetupEnvironment = {};

/** A guided setup whose Admin only did what's required. */
const BASICS_DONE: SetupGuide = { steps: { basics: 'done' }, finishedAt: null };

/** The staff Admin. */
let admin: Actor;

beforeEach(async () => {
  // `setupTestContext` puts them back before the next test.
  Object.assign(environmentCredentials, { github: null, google: null });
  admin = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
});

describe('finishSetup', () => {
  it('stores when, and each step nobody left as its own button would', async () => {
    await saveSettings(db, { 'setup.guide': BASICS_DONE, 'brand.accent': '#c2185b' });

    await finishSetup(ctx, admin, NOTHING);

    expect(await readSetupGuide(db)).toEqual({
      steps: {
        basics: 'done',
        email: 'skipped',
        branding: 'done',
        requests: 'skipped',
        extras: 'skipped',
        people: 'skipped',
      },
      finishedAt: expect.any(Date) as Date,
    });
  });

  it('counts a skipped step as done once it was set up, and keeps a done one', async () => {
    await saveSettings(db, {
      'setup.guide': {
        steps: { basics: 'done', branding: 'skipped', requests: 'skipped', extras: 'done' },
        finishedAt: null,
      },
      'brand.accent': '#c2185b',
    });

    await finishSetup(ctx, admin, NOTHING);

    expect((await readSetupGuide(db))?.steps).toMatchObject({
      branding: 'done',
      requests: 'skipped',
      extras: 'done',
    });
  });

  it('keeps the first moment when it is finished again', async () => {
    const finishedAt = new Date('2026-12-01T10:00:00Z');
    await saveSettings(db, { 'setup.guide': { ...BASICS_DONE, finishedAt } });

    await finishSetup(ctx, admin, NOTHING);

    expect((await readSetupGuide(db))?.finishedAt).toEqual(finishedAt);
  });

  it('keeps what another Admin stored at the same moment', async () => {
    await saveSettings(db, { 'setup.guide': BASICS_DONE });
    const finishedAt = new Date('2026-12-01T10:00:00Z');

    const { second } = await atTheSameMoment(
      db,
      (tx) =>
        updateSetting(tx, 'setup.guide', () => ({
          steps: { basics: 'done', branding: 'done' },
          finishedAt,
        })),
      () => finishSetup(ctx, admin, NOTHING),
    );

    expect(second.status).toBe('fulfilled');
    const guide = await readSetupGuide(db);
    expect(guide?.finishedAt).toEqual(finishedAt);
    expect(guide?.steps).toMatchObject({ branding: 'done', extras: 'skipped' });
  });

  it('stores nothing on an installation without a guided setup', async () => {
    await finishSetup(ctx, admin, NOTHING);
    expect(await readSetupGuide(db)).toBeNull();
  });
});
