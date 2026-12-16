/**
 * @file Whether the staff run projects (decision 0088): the
 * `projects.enabled` setting, off until a staff Admin turns it on in the
 * General tab of Settings. Off, no project shows and nothing about one can
 * change, and what's stored stays. Turning it on or off is in the audit log.
 */
import type { DatabaseOrTransaction } from '@/db';

import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { notFoundError } from '../errors';
import { readSettings, writeSettings } from '../settings';

/**
 * Reads whether projects are on, for whatever needs it (the navigation, the
 * dashboard, the services): it checks no one.
 *
 * @param db - The database, or the change's transaction.
 * @returns Whether they're on.
 */
export async function readProjectsEnabled(db: DatabaseOrTransaction): Promise<boolean> {
  const settings = await readSettings(db, ['projects.enabled']);
  return settings['projects.enabled'];
}

/**
 * Refuses anything about projects while they're turned off, as if there
 * were none: no project is found.
 *
 * @param db - The database, or the change's transaction.
 * @throws {ServiceError} `not_found` while they're off.
 */
export async function assertProjectsOn(db: DatabaseOrTransaction): Promise<void> {
  if (!(await readProjectsEnabled(db))) {
    throw notFoundError();
  }
}

/**
 * Reads whether projects are on, for Settings.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @returns Whether they're on.
 * @throws {ServiceError} `forbidden`.
 */
export async function getProjectsEnabled(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  return readProjectsEnabled(ctx.db);
}

/**
 * Turns projects on or off.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param enabled - Whether they're to be on.
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `forbidden`.
 */
export async function setProjectsEnabled(
  ctx: ServiceContext,
  actor: Actor,
  enabled: boolean,
): Promise<{ changed: boolean }> {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
  return ctx.db.transaction(async (tx) => {
    // What was stored, read under the setting's lock as it's written, so two saves at once each
    // record what the other left.
    const written = await writeSettings(tx, { 'projects.enabled': enabled });
    const from = written['projects.enabled'] ?? false;
    if (from === enabled) {
      return { changed: false };
    }
    await recordEvent(
      ctx,
      {
        action: 'projects_settings_changed',
        actorUserId: actor.id,
        details: { from: { enabled: from }, to: { enabled } },
      },
      tx,
    );
    return { changed: true };
  });
}
