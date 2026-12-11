/**
 * @file Whether companies rate done requests (decision 0078): the
 * `ratings.enabled` setting, off until a staff Admin turns it on in the
 * Requests tab of Settings. Off, no rating shows or can be given, and what's
 * stored stays. Turning it on or off is in the audit log.
 */
import type { DatabaseOrTransaction } from '@/db';

import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { readSettings, writeSettings } from '../settings';

/**
 * Reads whether ratings are on, for whatever needs it (a request's page, an
 * email, Reports): it checks no one.
 *
 * @param db - The database, or the change's transaction.
 * @returns Whether they're on.
 */
export async function readRatingsEnabled(db: DatabaseOrTransaction): Promise<boolean> {
  const settings = await readSettings(db, ['ratings.enabled']);
  return settings['ratings.enabled'];
}

/**
 * Refuses a rating while ratings are turned off.
 *
 * @param enabled - Whether they're on, as {@link readRatingsEnabled} read it.
 * @throws {ServiceError} `invalid` with `errors.ratings.off` while they're off.
 */
export function assertRatingsOn(enabled: boolean): void {
  if (!enabled) {
    throw new ServiceError('invalid', 'errors.ratings.off');
  }
}

/**
 * Reads whether ratings are on, for Settings.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @returns Whether they're on.
 * @throws {ServiceError} `forbidden`.
 */
export async function getRatingsEnabled(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  return readRatingsEnabled(ctx.db);
}

/**
 * Turns ratings on or off.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param enabled - Whether they're to be on.
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `forbidden`.
 */
export async function setRatingsEnabled(
  ctx: ServiceContext,
  actor: Actor,
  enabled: boolean,
): Promise<{ changed: boolean }> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  return ctx.db.transaction(async (tx) => {
    // What was stored, read under the setting's lock as it's written, so two saves at once each
    // record what the other left.
    const written = await writeSettings(tx, { 'ratings.enabled': enabled });
    const from = written['ratings.enabled'] ?? false;
    if (from === enabled) {
      return { changed: false };
    }
    await recordEvent(
      ctx,
      {
        action: 'ratings_settings_changed',
        actorUserId: actor.id,
        details: { from: { enabled: from }, to: { enabled } },
      },
      tx,
    );
    return { changed: true };
  });
}
