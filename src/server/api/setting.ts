/**
 * @file Whether people's own tools may use the API (decision 0081): the
 * `api.enabled` setting, off until a staff Admin turns it on in the
 * Integrations tab of Settings. Off, every access token is refused and none
 * can be made, and the tokens stay. Turning it on or off is in the audit log.
 */
import type { DatabaseOrTransaction } from '@/db';

import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { readSettings, writeSettings } from '../settings';

/**
 * Reads whether the API is on, for whatever needs it (a call, the account
 * email, Reports): it checks no one.
 *
 * @param db - The database, or the change's transaction.
 * @returns Whether it's on.
 */
export async function readApiEnabled(db: DatabaseOrTransaction): Promise<boolean> {
  const settings = await readSettings(db, ['api.enabled']);
  return settings['api.enabled'];
}

/**
 * Refuses to make a token while the API is turned off.
 *
 * @param enabled - Whether it's on, as {@link readApiEnabled} read it.
 * @throws {ServiceError} `invalid` with `errors.api.off` while it's off.
 */
export function assertApiOn(enabled: boolean): void {
  if (!enabled) {
    throw new ServiceError('invalid', 'errors.api.off');
  }
}

/**
 * Reads whether the API is on, for Settings.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @returns Whether it's on.
 * @throws {ServiceError} `forbidden`.
 */
export async function getApiEnabled(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  return readApiEnabled(ctx.db);
}

/**
 * Turns the API on or off.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param enabled - Whether it's to be on.
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `forbidden`.
 */
export async function setApiEnabled(
  ctx: ServiceContext,
  actor: Actor,
  enabled: boolean,
): Promise<{ changed: boolean }> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  return ctx.db.transaction(async (tx) => {
    // What was stored, read under the setting's lock as it's written, so two saves at once each
    // record what the other left.
    const written = await writeSettings(tx, { 'api.enabled': enabled });
    const from = written['api.enabled'] ?? false;
    if (from === enabled) {
      return { changed: false };
    }
    await recordEvent(
      ctx,
      {
        action: 'api_settings_changed',
        actorUserId: actor.id,
        details: { from: { enabled: from }, to: { enabled } },
      },
      tx,
    );
    return { changed: true };
  });
}
