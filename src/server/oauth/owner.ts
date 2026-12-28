/**
 * @file Whose apps a service manages (decision 0106): the staff's own, which
 * staff Admins manage (`staff:manage`), or one company's, which its Admins
 * and staff Admins do (`company:apps`). Every service that reads or changes
 * apps starts here, so an app is only ever found through its owner: a
 * company's app never by the staff's list, nor another company's.
 */
import { eq, isNull, type SQL } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { oauthApp } from '@/db/schema';
import type { Permission } from '@/lib/authz/permissions';

import {
  assertNotSignedInAs,
  assertPermission,
  assertStillManages,
  getCompanyAccess,
  getGlobalPermissions,
  type StillManaged,
} from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';

/** Whose apps, and what managing them takes. */
export interface AppOwner {
  /** The company, or `null` for the staff. */
  companyId: string | null;
  /** The permission it takes. */
  permission: Extract<Permission, 'staff:manage' | 'company:apps'>;
}

/**
 * Checks that the actor may manage the apps of the staff or a company.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param companyRef - The company's ID or URL name, or `null` for the staff's own apps.
 * @param change - Whether it's a change, refused while signed in as someone.
 * @returns The owner.
 * @throws {ServiceError} `signed_in_as` for a change; `forbidden`; `not_found` for a company the
 *   actor can't see.
 */
export async function ownerToManage(
  ctx: ServiceContext,
  actor: Actor,
  companyRef: string | null,
  change: boolean,
): Promise<AppOwner> {
  if (change) {
    assertNotSignedInAs(actor);
  }
  if (companyRef === null) {
    assertPermission(getGlobalPermissions(actor), 'staff:manage');
    return { companyId: null, permission: 'staff:manage' };
  }
  const access = await getCompanyAccess(ctx.db, actor, companyRef);
  assertPermission(access.permissions, 'company:apps');
  return { companyId: access.company.id, permission: 'company:apps' };
}

/**
 * Checks the right again as the first statement of a change's transaction
 * (after the company's row, for a change that locks it).
 *
 * @param tx - The change's transaction.
 * @param actor - The acting user.
 * @param owner - Whose apps.
 * @param alsoLock - Whoever the change is about, locked with the actor, before any app's row.
 * @returns What the check locked and read.
 * @throws {ServiceError} `forbidden` without the right by now; `not_found` when the company is gone.
 */
export function assertStillManagesApps(
  tx: DatabaseTransaction,
  actor: Actor,
  owner: AppOwner,
  alsoLock: readonly string[] = [],
): Promise<StillManaged> {
  return assertStillManages(tx, actor, owner.companyId, owner.permission, { alsoLock });
}

/**
 * The condition that keeps a query to an owner's apps.
 *
 * @param owner - Whose apps.
 * @returns The condition, on `oauth_app`.
 */
export function ownedBy(owner: Pick<AppOwner, 'companyId'>): SQL {
  return owner.companyId === null
    ? isNull(oauthApp.companyId)
    : eq(oauthApp.companyId, owner.companyId);
}
