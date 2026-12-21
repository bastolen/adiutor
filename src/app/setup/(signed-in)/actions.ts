/**
 * @file Server action of the setup's steps that can be skipped: going on to
 * the next one.
 */
'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import { DEFAULT_SIGNED_IN_PATH } from '@/lib/redirect';
import { isOptionalStep, isPassedStepState, setupPathAfter } from '@/lib/setup';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { notFoundError } from '@/server/errors';
import { passSetupStep } from '@/server/setup';

/**
 * Stores that a step was done or skipped, as the button that was pressed
 * says (the server still checks a skipped one, `passSetupStep`), and goes
 * to the next one (the server check after the last that can be skipped).
 *
 * It refreshes before it redirects, so the list of steps beside the page,
 * and a dashboard kept alive, show how the step was left.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `step`, a step that can be skipped, and `choice`,
 *   how it's left.
 * @returns Why it failed; otherwise the browser is sent on.
 */
export default async function passStepAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const step = field(formData, 'step');
    const choice = field(formData, 'choice');
    if (!isOptionalStep(step) || !isPassedStepState(choice)) {
      throw notFoundError();
    }
    await passSetupStep(appContext, actor, step, choice);
    refresh();
    redirect(setupPathAfter(step) ?? DEFAULT_SIGNED_IN_PATH);
  });
}
