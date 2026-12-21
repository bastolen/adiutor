/**
 * @file Reading how far the guided setup is (the `setup.guide` setting). The
 * rules about its steps are in `src/lib/setup/`.
 */
import type { DatabaseOrTransaction } from '@/db';
import { mustSetUpMfa } from '@/lib/authz/mfa';
import type { SetupGuide, SetupProgress } from '@/lib/setup';

import type { Actor } from '../actor';
import { readSettings } from '../settings';

/**
 * Reads the stored progress.
 *
 * @param db - Database client or transaction.
 * @returns The progress, or `null` on an installation without a guided setup.
 */
export async function readSetupGuide(db: DatabaseOrTransaction): Promise<SetupGuide | null> {
  const settings = await readSettings(db, ['setup.guide']);
  return settings['setup.guide'];
}

/**
 * How far the setup is for the person looking. Whether they have the second
 * step their role requires comes from the MFA rules each time, never from
 * what was stored, so the setup can't call it done when it isn't.
 *
 * @param actor - The signed-in user.
 * @param guide - The stored progress ({@link readSetupGuide}).
 * @returns What the rules in `src/lib/setup/` need.
 */
export function setupProgressOf(actor: Actor, guide: SetupGuide | null): SetupProgress {
  return { accountMade: true, secured: !mustSetUpMfa(actor), guide };
}
