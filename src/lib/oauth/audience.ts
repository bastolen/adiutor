/**
 * @file Who an app is for (decision 0106): everyone, only the staff, or only
 * the people at one company. The one rule on who may connect an app and whom
 * it may act as, which the consent page, the token endpoint and the API's
 * call check share.
 */
import type { CompanyRole, PlatformRole } from '../authz/roles';

/**
 * Who an app is for: `everyone` with an account, only the `staff`, or only
 * the people at the `company` it belongs to.
 */
export const OAUTH_AUDIENCES = ['everyone', 'staff', 'company'] as const;

/** One of {@link OAUTH_AUDIENCES}. */
export type OAuthAudience = (typeof OAUTH_AUDIENCES)[number];

/** Who an app the staff registered may be for; a company's app is always its company's. */
export const STAFF_APP_AUDIENCES = ['everyone', 'staff'] as const;

/** One of {@link STAFF_APP_AUDIENCES}. */
export type StaffAppAudience = (typeof STAFF_APP_AUDIENCES)[number];

/** Who an app is for, as its row says. */
export interface AppAudience {
  /** Who it's for. */
  audience: OAuthAudience;
  /** The company it belongs to, or `null` for an app of the staff's. */
  companyId: string | null;
}

/**
 * Whether an app is for someone. Being on the staff puts nobody at a
 * company: a company's app takes a membership there. Whether the company is
 * active is for the caller to check.
 *
 * @param app - The app.
 * @param person - The person, with their roles as they are now.
 * @param person.platformRole - Their staff role, or `null`.
 * @param person.memberships - Their role per company ID.
 * @returns Whether they may connect it, and it may act as them.
 */
export function isAppFor(
  app: AppAudience,
  person: { platformRole: PlatformRole | null; memberships: Record<string, CompanyRole> },
): boolean {
  switch (app.audience) {
    case 'everyone':
      return true;
    case 'staff':
      return person.platformRole !== null;
    case 'company':
      return app.companyId !== null && Object.hasOwn(person.memberships, app.companyId);
    default:
      return false;
  }
}
