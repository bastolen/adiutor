/**
 * @file Finishing the guided setup (decision 0097), from its last step: the
 * dashboard then stops asking every staff Admin to go on with it. The steps
 * stay open from Settings. Like leaving a step, it leaves no audit event.
 */
import { env } from '@/lib/env';
import { OPTIONAL_STEP_KEYS } from '@/lib/setup';

import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { updateSetting } from '../settings';
import { readSetupGuide } from './guide';
import isSetupStepSet, { type SetupEnvironment } from './step-contents';

/**
 * Stores that the setup is finished, with every step that isn't done yet as
 * its own button would have (`passSetupStep`): done when something in it is
 * set, else skipped. So a step that was skipped, but set up since (from the
 * server check, or in Settings), is done after all. A done step stays done,
 * and whoever finishes second keeps the first moment.
 *
 * Without a guided setup (an installation from before there was one) nothing
 * is stored.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param environment - The server's environment.
 * @throws {ServiceError} `signed_in_as`, `forbidden`.
 */
export default async function finishSetup(
  ctx: ServiceContext,
  actor: Actor,
  environment: SetupEnvironment = env,
): Promise<void> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  const guide = await readSetupGuide(ctx.db);
  if (guide === null) {
    return;
  }
  const notDone = await Promise.all(
    OPTIONAL_STEP_KEYS.filter((step) => guide.steps[step] !== 'done').map(
      async (step) =>
        [step, (await isSetupStepSet(ctx, actor, step, environment)) ? 'done' : 'skipped'] as const,
    ),
  );
  await ctx.db.transaction((tx) =>
    updateSetting(tx, 'setup.guide', (before) => ({
      steps: {
        ...before.steps,
        // Another Admin may have done one meanwhile.
        ...Object.fromEntries(notDone.filter(([step]) => before.steps[step] !== 'done')),
      },
      finishedAt: before.finishedAt ?? new Date(),
    })),
  );
}
