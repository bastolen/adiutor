/**
 * @file The signed-in user and their permissions, for pages and server
 * actions.
 *
 * Roles are loaded fresh on every request (deduplicated within it), so a
 * changed or removed role takes effect immediately. Reading the session is
 * request-time work: render components that call these helpers inside a
 * `<Suspense>` boundary.
 */
import 'server-only';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';

import { auth } from '@/lib/auth';
import { mustConfirmSession, mustSetUpMfa, sessionMfaOf } from '@/lib/authz/mfa';
import type { Permission } from '@/lib/authz/permissions';
import { getSafeRedirectPath } from '@/lib/redirect';
import PATHNAME_HEADER from '@/lib/request/pathname-header';
import { isBasicsMissing, setupPath } from '@/lib/setup';

import { type CompanyAccess, getCompanyAccess, getGlobalPermissions } from './access';
import { type Actor, loadActor, touchLastActive } from './actor';
import appContext from './app-context';
import {
  actorSignedInAs,
  type EndedImpersonation,
  endImpersonation,
  findSessionImpersonation,
} from './auth/impersonation';
import startInBackground from './background';
import { ServiceError } from './errors';
import { readSetupGuide } from './setup';

/**
 * The permission helpers pages use to decide what to show, so pages check
 * permissions only through this module (`./access` is for services), and the
 * refusal of changes while signed in as someone, for the server actions that
 * call Better Auth themselves or send the user to confirm before a service
 * would refuse.
 */
export {
  assertNotSignedInAs,
  type Company,
  currentPermissionsOf,
  getGlobalPermissions,
  getInternalRequestPermissions,
  getStaffPermissionsInCompanies,
} from './access';

/**
 * Returns the signed-in user with their roles, or `null` when signed out.
 * When they were last active is recorded in the background
 * (`startInBackground`, which says why not with Next's `after`), so the page
 * doesn't wait for that write or a lock on their row; a failure is logged.
 *
 * When a staff member's session is signed in as a user ("Sign in as"), it
 * returns that user with `signedInAs` set (`actorSignedInAs`), checked again
 * with this request's rows. One that's over (its time is up, or it's no
 * longer allowed) is ended in the background, and the request goes on as the
 * staff member. Only the staff member is recorded as active.
 *
 * @returns The actor, or `null`.
 */
export const getOptionalActor = cache(async (): Promise<Actor | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return null;
  }
  const sessionId = session.session.id;
  const sessionMfa = sessionMfaOf(session.session);
  // Independent reads, so they run together.
  const [actor, signedInAs] = await Promise.all([
    loadActor(appContext.db, session.user.id, {
      id: sessionId,
      ...sessionMfa,
      // When it signed in, for the one-hour rule (`needsFreshSignIn`).
      createdAt: session.session.createdAt,
    }),
    findSessionImpersonation(appContext.db, sessionId),
  ]);
  // A deactivated account counts as signed out (its sessions are revoked as well).
  if (!actor || actor.deactivatedAt) {
    return null;
  }
  startInBackground('Recording when the user was last active', () =>
    touchLastActive(appContext.db, actor.id),
  );
  if (!signedInAs) {
    return actor;
  }
  const outcome = await actorSignedInAs(appContext.db, actor, signedInAs);
  if ('end' in outcome) {
    // Without the request's details: the work can outlive the response, when they can't be read.
    startInBackground('Ending a sign-in as someone that is over', () =>
      endImpersonation({ db: appContext.db }, sessionId, outcome.end),
    );
    return actor;
  }
  return outcome.actor;
});

/**
 * Ends the current session's sign-in as someone ("Back to my account"), and
 * records it with the request's details. It reads the session itself: while
 * it lasts, the actor is the user, not the staff member whose session it is.
 *
 * @returns Where to go back to and whom it was, or `null` when the session
 *   wasn't signed in as anyone (any more) or there's no session.
 */
export async function stopSigningInAs(): Promise<EndedImpersonation | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  return session ? endImpersonation(appContext, session.session.id, 'stopped') : null;
}

/** Where users whose role requires MFA are sent until they've set it up. */
const MFA_SETUP_PATH = '/account/security?setup=required';

/**
 * Whether the guided setup still needs its basics from this person: they're
 * a staff Admin (`staff:manage`), and the setup was started without them
 * (`isBasicsMissing`). Asked once per request, and never of anyone else. A
 * staff member signed in as someone is never asked: only the Admin's own
 * session can fill them in.
 */
const missesSetupBasics = cache(async (actor: Actor): Promise<boolean> => {
  if (actor.signedInAs || !getGlobalPermissions(actor).has('staff:manage')) {
    return false;
  }
  return isBasicsMissing(await readSetupGuide(appContext.db));
});

/** Which visitors {@link getActor} lets through that it would otherwise send elsewhere. */
export interface ActorOptions {
  /**
   * Let users without the MFA their role requires through: the account pages
   * and the setup's step for it only. It lets staff Admins who haven't
   * filled in the setup's basics through too, since that step comes later.
   */
  allowMissingMfa?: boolean;
  /** Let staff Admins who haven't filled in the setup's basics through: that step only. */
  allowMissingBasics?: boolean;
}

/**
 * Returns the signed-in user with their roles, or redirects to sign-in. The
 * MFA rules it applies are in `src/lib/authz/mfa/`:
 *
 * - Users who must confirm their session (`mustConfirmSession`: anyone with MFA on
 *   their account who signed in without a second factor that counts, and
 *   Admins and Managers whose only second step doesn't count as MFA yet) are
 *   sent to the step-up page first, from every page, the account pages
 *   included.
 * - Users whose role requires MFA but who don't have it (`mustSetUpMfa`) are
 *   sent to the Security page to set it up. Only the account pages (and the
 *   navigation around them) pass `allowMissingMfa`, so that's the one place
 *   they can still go. While the guided setup misses its basics, a staff
 *   Admin goes to the setup's own step for it instead, which passes it too.
 * - Staff Admins go to the setup's Basics step while it's missing
 *   (`missesSetupBasics`, decision 0097), once they have their MFA.
 *
 * A staff member signed in as a user is never sent to confirm: the session is
 * theirs, and `getOptionalActor` checked it already. They are sent to the
 * Security page like the user would be, since that's what the user sees.
 *
 * @param options - Options.
 * @param options.allowMissingMfa - Let users without required MFA set up through (the account pages
 *   and the setup's step for it only).
 * @param options.allowMissingBasics - Let staff Admins through whose setup misses its basics (the
 *   setup's Basics step only).
 * @returns The actor.
 */
export async function getActor({
  allowMissingMfa = false,
  allowMissingBasics = false,
}: ActorOptions = {}): Promise<Actor> {
  const actor = await getOptionalActor();
  if (!actor) {
    redirect('/auth');
  }
  if (mustConfirmSession(actor)) {
    const current = (await headers()).get(PATHNAME_HEADER);
    redirect(`/auth/verify?callbackURL=${encodeURIComponent(getSafeRedirectPath(current))}`);
  }
  if (allowMissingMfa) {
    return actor;
  }
  const basicsMissing = await missesSetupBasics(actor);
  if (mustSetUpMfa(actor)) {
    redirect(basicsMissing ? setupPath('security') : MFA_SETUP_PATH);
  }
  if (basicsMissing && !allowMissingBasics) {
    redirect(setupPath('basics'));
  }
  return actor;
}

/**
 * Loads the user's access to a company once per request: a company page and
 * its layout (which shows the header) ask for the same company, with the
 * same actor object (`getOptionalActor` is cached too).
 */
const loadCompanyAccess = cache((actor: Actor, companyRef: string): Promise<CompanyAccess> =>
  getCompanyAccess(appContext.db, actor, companyRef),
);

/**
 * Loads a company the user may see, or `null` when it doesn't exist or isn't
 * visible to them. For page metadata, which must not end in the 404 page
 * itself (Next then renders the page without a title); pages use
 * {@link requireCompanyAccess}.
 *
 * @param companyId - The company ID or URL name from the URL.
 * @returns The actor, company and permissions, or `null`.
 */
export async function findCompanyAccess(
  companyId: string,
): Promise<(CompanyAccess & { actor: Actor }) | null> {
  const actor = await getActor();
  try {
    return { ...(await loadCompanyAccess(actor, companyId)), actor };
  } catch (error) {
    if (error instanceof ServiceError) {
      return null;
    }
    throw error;
  }
}

/**
 * Loads a company for a page, showing the 404 page when it doesn't exist,
 * isn't visible to the user, or a required permission is missing. A page
 * that requires a permission gives its title the same check with
 * `companyPermissionMetadata` (`src/server/page-metadata.ts`).
 *
 * @param companyId - The company ID or URL name from the URL.
 * @param permission - A permission the page requires, if any.
 * @returns The actor, company and permissions.
 */
export async function requireCompanyAccess(
  companyId: string,
  permission?: Permission,
): Promise<CompanyAccess & { actor: Actor }> {
  const access = await findCompanyAccess(companyId);
  if (!access || (permission && !access.permissions.has(permission))) {
    notFound();
  }
  return access;
}

/**
 * Requires a permission that isn't about one company (e.g. listing all
 * companies), showing the 404 page when it's missing. The page (or layout)
 * gives its title the same check with `globalPermissionMetadata`
 * (`src/server/page-metadata.ts`).
 *
 * @param permission - The permission the page requires.
 * @param options - Whom to let through ({@link ActorOptions}); only the setup's steps pass any.
 * @returns The actor.
 */
export async function requireGlobalPermission(
  permission: Permission,
  options: ActorOptions = {},
): Promise<Actor> {
  const actor = await getActor(options);
  if (!getGlobalPermissions(actor).has(permission)) {
    notFound();
  }
  return actor;
}
