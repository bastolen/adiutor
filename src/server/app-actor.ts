/**
 * @file Whom an app acts as (decision 0106): its connection's person, only
 * while the app is for them, and for a company's app narrowed to that one
 * company. The API's call check and the OAuth module share it, so an app
 * gets a token exactly while its calls would count.
 */
import { eq } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { company } from '@/db/schema';
import { getStaffPermissionsInCompanies } from '@/lib/authz/permissions';
import { type AppAudience, isAppFor } from '@/lib/oauth';

import type { Actor } from './actor';

/** What an app may do as someone now. */
export type AppActor =
  /** It acts as this actor. */
  | { state: 'ok'; actor: Actor }
  /** Its company is deactivated: it may again once the company is reactivated. */
  | { state: 'paused' }
  /** It isn't for them, or no longer. */
  | { state: 'refused' };

/**
 * Works out whom an app acts as. Through a company's app, someone is only
 * their role at that company: not their other companies, and not their staff
 * role. `onlyCompany` keeps it so where a change reads their rights again
 * (`assertStillManages`). Leaving the staff role out must never allow more
 * than the person may themselves, so the actor still says whether they work
 * on requests as staff.
 *
 * @param db - Database client.
 * @param actor - The connection's person, as they are now.
 * @param app - Who the app is for.
 * @returns Whom it acts as, or why it can't.
 */
export default async function actorForApp(
  db: DatabaseOrTransaction,
  actor: Actor,
  app: AppAudience,
): Promise<AppActor> {
  if (!isAppFor(app, actor)) {
    return { state: 'refused' };
  }
  if (app.companyId === null) {
    return { state: 'ok', actor };
  }
  const role = actor.memberships[app.companyId];
  const [found] = await db
    .select({ deactivatedAt: company.deactivatedAt, deletionStartedAt: company.deletionStartedAt })
    .from(company)
    .where(eq(company.id, app.companyId));
  if (!role || !found || found.deletionStartedAt !== null) {
    return { state: 'refused' };
  }
  if (found.deactivatedAt !== null) {
    return { state: 'paused' };
  }
  return {
    state: 'ok',
    actor: {
      ...actor,
      platformRole: null,
      memberships: { [app.companyId]: role },
      onlyCompany: app.companyId,
      worksOnRequestsAsStaff: getStaffPermissionsInCompanies(actor).has('requests:manage'),
    },
  };
}
