/**
 * @file Who may manage SLAs, the business hours and the closed days: staff
 * Admins (`staff:manage`), like request types, never while signed in as
 * someone else.
 */
import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';

/**
 * Checks that the actor may read Settings' SLAs, business hours and closed
 * days: a staff Admin.
 *
 * @param actor - The acting user.
 * @throws {ServiceError} `forbidden` without `staff:manage`.
 */
export function assertReadsSlaSettings(actor: Actor): void {
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
}

/**
 * Checks that the actor may change SLAs, the business hours and the closed
 * days: a staff Admin, not signed in as someone else.
 *
 * @param actor - The acting user.
 * @throws {ServiceError} `signed_in_as`, or `forbidden` without `staff:manage`.
 */
export function assertManagesSlas(actor: Actor): void {
  assertNotSignedInAs(actor);
  assertReadsSlaSettings(actor);
}
