/**
 * @file Leaving a step of the guided setup that can be skipped (decision
 * 0097): it's stored as done or skipped, as the button that was pressed says,
 * so the dashboard stops naming it either way. Nothing else changes, so it
 * leaves no audit event: what was set in the step recorded its own.
 */
import type { OptionalStepKey, PassedStepState } from '@/lib/setup';

import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { updateSetting } from '../settings';
import isSetupStepSet from './step-contents';

/**
 * Stores how a step was left. "Continue" makes it done, also with every
 * default kept. "Skip for now" makes it skipped, unless something in it is
 * set by now: the page may have been opened before that, and offers no
 * skipping afterwards.
 *
 * Without a guided setup (an installation from before there was one) nothing
 * is stored: every step counts as done there.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param step - The step.
 * @param choice - What the button that was pressed says.
 * @returns How the step was left.
 * @throws {ServiceError} `signed_in_as`, `forbidden`.
 */
export default async function passSetupStep(
  ctx: ServiceContext,
  actor: Actor,
  step: OptionalStepKey,
  choice: PassedStepState,
): Promise<PassedStepState> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  const state = choice === 'done' || (await isSetupStepSet(ctx, actor, step)) ? 'done' : 'skipped';
  await ctx.db.transaction((tx) =>
    updateSetting(tx, 'setup.guide', (guide) => ({
      ...guide,
      steps: { ...guide.steps, [step]: state },
    })),
  );
  return state;
}
