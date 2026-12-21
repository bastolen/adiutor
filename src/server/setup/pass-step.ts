/**
 * @file Leaving a step of the guided setup that can be skipped (decision
 * 0097): it's stored as done when something in it is set, else as skipped,
 * so the dashboard stops naming it either way. Nothing else changes, so it
 * leaves no audit event: what was set in the step recorded its own.
 */
import { env } from '@/lib/env';
import type { OptionalStepKey, PassedStepState } from '@/lib/setup';

import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { updateSetting } from '../settings';
import isSetupStepSet, { type SetupEnvironment } from './step-contents';

/**
 * Stores how a step was left. Whether it's done is read now, never taken
 * from the page, which may have been opened before something was set.
 *
 * Without a guided setup (an installation from before there was one) nothing
 * is stored: every step counts as done there.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param step - The step.
 * @param environment - The server's environment.
 * @returns How the step was left.
 * @throws {ServiceError} `signed_in_as`, `forbidden`.
 */
export default async function passSetupStep(
  ctx: ServiceContext,
  actor: Actor,
  step: OptionalStepKey,
  environment: SetupEnvironment = env,
): Promise<PassedStepState> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  const state = (await isSetupStepSet(ctx, actor, step, environment)) ? 'done' : 'skipped';
  await ctx.db.transaction((tx) =>
    updateSetting(tx, 'setup.guide', (guide) => ({
      ...guide,
      steps: { ...guide.steps, [step]: state },
    })),
  );
  return state;
}
