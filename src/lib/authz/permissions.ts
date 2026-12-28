/**
 * @file Permissions: what each role may do, as a pure function.
 *
 * A user's permissions for a company come from two places, combined:
 * - their platform (staff) role, which applies to every company;
 * - their own role in that company, if they're a member and it's active.
 *
 * An internal request has no company, so only the staff role counts for it
 * (`getInternalRequestPermissions`).
 *
 * Every page and server action checks permissions through this module (via
 * `src/server/authz.ts`); never compare roles directly elsewhere.
 */
import { type CompanyRole, isCompanyRole, type PlatformRole, type Role } from './roles';

/** Everything that can be allowed. */
export const PERMISSIONS = [
  /** Manage the staff: its name, invitations, invite links and staff roles. */
  'staff:manage',
  /** Register new companies. */
  'company:create',
  /** See a company (or, without a company, the list of all companies). */
  'company:view',
  /** Change a company's name and details. */
  'company:update',
  /** Deactivate or reactivate a company. */
  'company:deactivate',
  /**
   * Register and manage the apps only one company can use, and disconnect people from them
   * (decision 0106): its Admins and staff Admins.
   */
  'company:apps',
  /** Make and download a copy of a company's data (decision 0102): its Admins and staff Admins. */
  'company:copy',
  /**
   * Make and download the staff's copy of a company's data, with what only the staff see
   * (decision 0103): staff Admins only.
   */
  'company:copy-staff',
  /**
   * Plan to delete a deactivated company for good, and cancel that plan (decision 0104): staff
   * Admins only.
   */
  'company:delete',
  /** See every user account (the Users page and user details). */
  'users:view',
  /** Register user accounts (without companies or a staff role), who get a welcome email. */
  'users:create',
  /** Reset a user's MFA, sign them out everywhere, deactivate and reactivate accounts. */
  'users:manage',
  /** Delete user accounts permanently. */
  'users:delete',
  /** See the audit log. */
  'audit:view',
  /** See recorded errors and look up their references (Logs → Errors). */
  'errors:view',
  /** See the SLA reports across companies (Reports, decision 0061). */
  'reports:view',
  /** See the background jobs, their runs and the queued jobs that failed (Logs → Jobs). */
  'jobs:view',
  /** Run, pause and resume background jobs, and retry or discard failed queued jobs. */
  'jobs:manage',
  /** See a company's members, invitations and invite links. */
  'members:view',
  /** Invite, change roles of and remove a company's members. */
  'members:manage',
  /**
   * See the hours reserved for a company, what's left of them and its time (decisions 0068 and
   * 0069): the staff all of it, a company's Admins what the company sees of its own.
   */
  'hours:view',
  /** Add, change and remove a company's bundles of reserved hours (decision 0068). */
  'hours:manage',
  /** See a company's requests and their conversations. */
  'requests:view',
  /** Raise requests in a company, comment on them, mark them done, cancel and reopen them. */
  'requests:contribute',
  /** Work on a company's requests as staff: set any status, change their details and priority. */
  'requests:manage',
  /** See what only staff see on a request: its priority and its internal notes. */
  'requests:view-internal',
  /**
   * Log time on a request for a colleague who works on requests, besides one's own (decision
   * 0066). Logging one's own time comes with `requests:manage`.
   */
  'requests:manage-time',
  /**
   * Delete a company's request for good, and an earlier version of one of its texts (decision
   * 0099): staff Admins only, in an internal request too.
   */
  'requests:delete',
  /**
   * See every project, create projects and decide who's in them: their staff members, the
   * companies given access and their lead (decision 0088).
   */
  'projects:manage',
  /**
   * Delete what projects hold for good (decision 0099): staff Admins only, in every project
   * (`project:delete`).
   */
  'projects:delete',
] as const;

/** One permission. */
export type Permission = (typeof PERMISSIONS)[number];

/** The company a permission check is about. */
export interface CompanyContext {
  /** Whether the company is deactivated. */
  deactivated: boolean;
}

/** Input for {@link getPermissions}. */
export interface PermissionInput {
  /** The user's platform (staff) role, or `null` if they aren't staff. */
  platformRole: PlatformRole | null;
  /** The user's role in the company being checked, or `null` if not a member. */
  companyRole: Role | null;
  /** The company being checked, or `null` for checks that aren't about one company. */
  company: CompanyContext | null;
}

/**
 * What staff may do regardless of company (e.g. list companies and users,
 * register companies, manage the staff).
 */
const STAFF_GLOBAL: Record<PlatformRole, Permission[]> = {
  platform_admin: [
    'staff:manage',
    'company:create',
    'company:view',
    'users:view',
    'users:create',
    'users:manage',
    'users:delete',
    'audit:view',
    'errors:view',
    'reports:view',
    'jobs:view',
    'jobs:manage',
    'hours:view',
    'hours:manage',
    'projects:manage',
    'projects:delete',
  ],
  manager: [
    'company:create',
    'company:view',
    'users:view',
    'users:create',
    'audit:view',
    'reports:view',
    'jobs:view',
    'hours:view',
    'hours:manage',
    'projects:manage',
  ],
  finance: ['company:view', 'users:view', 'reports:view', 'hours:view', 'hours:manage'],
  support: ['company:view', 'users:view', 'reports:view', 'hours:view'],
};

/**
 * What the staff who work on requests may do with every company's requests:
 * raise them for a company, take part, set any status, change their details
 * and see their priority.
 */
const STAFF_REQUEST_WORK: Permission[] = [
  'requests:view',
  'requests:contribute',
  'requests:manage',
  'requests:view-internal',
];

/** What staff may do in any company, member or not. */
const STAFF_IN_COMPANY: Record<PlatformRole, Permission[]> = {
  platform_admin: [
    'company:view',
    'company:update',
    'company:deactivate',
    'company:apps',
    'company:copy',
    'company:copy-staff',
    'company:delete',
    'members:view',
    'members:manage',
    ...STAFF_REQUEST_WORK,
    'requests:manage-time',
    'requests:delete',
    'hours:view',
    'hours:manage',
  ],
  manager: [
    'company:view',
    'company:update',
    'company:deactivate',
    'members:view',
    'members:manage',
    ...STAFF_REQUEST_WORK,
    'requests:manage-time',
    'hours:view',
    'hours:manage',
  ],
  // Finance reads requests, with what staff see on them, but doesn't work on them; it keeps the
  // companies' reserved hours.
  finance: [
    'company:view',
    'members:view',
    'requests:view',
    'requests:view-internal',
    'hours:view',
    'hours:manage',
  ],
  support: ['company:view', 'members:view', ...STAFF_REQUEST_WORK, 'hours:view'],
};

/** What members of a company may do in it while it's active. */
const COMPANY_MEMBER: Record<CompanyRole, Permission[]> = {
  // An Admin also reads the company's reserved hours, once it has a bundle, takes its data out and
  // manages its apps.
  admin: [
    'company:view',
    'company:apps',
    'company:copy',
    'members:view',
    'members:manage',
    'requests:view',
    'requests:contribute',
    'hours:view',
  ],
  client: ['company:view', 'requests:view', 'requests:contribute'],
  // A Watcher follows the company's requests without taking part.
  watcher: ['company:view', 'requests:view'],
};

/**
 * Works out what a user may do.
 *
 * Rules:
 * - Staff permissions (from the platform role) apply to every company and
 *   aren't affected by deactivation.
 * - Membership permissions apply only in that company, and only while it's
 *   active.
 * - Managing the staff needs the platform Admin role (`staff:manage`).
 *
 * @returns The set of allowed permissions.
 */
export function getPermissions({
  platformRole,
  companyRole,
  company,
}: PermissionInput): Set<Permission> {
  const allowed = new Set<Permission>();
  /** Adds permissions to the result. */
  const add = (permissions: Permission[]) => {
    permissions.forEach((permission) => allowed.add(permission));
  };

  if (!company) {
    if (platformRole) {
      add(STAFF_GLOBAL[platformRole]);
    }
    return allowed;
  }

  if (platformRole) {
    add(STAFF_IN_COMPANY[platformRole]);
  }
  // Only a company role counts here, never a name `COMPANY_MEMBER` inherits (such as `constructor`).
  if (isCompanyRole(companyRole) && !company.deactivated) {
    add(COMPANY_MEMBER[companyRole]);
  }
  return allowed;
}

/**
 * Whether someone may see if an email address already has an account. Only
 * staff may; companies must never learn this.
 *
 * @param platformRole - The user's platform role, or `null`.
 * @returns Whether account existence may be revealed to them.
 */
export function mayRevealAccountExistence(platformRole: PlatformRole | null): boolean {
  return platformRole !== null;
}

/**
 * Staff roles that may only look at companies (their members and roles), not
 * change them.
 */
const VIEW_ONLY_STAFF_ROLES: readonly PlatformRole[] = ['finance', 'support'];

/**
 * Whether someone may join with an invite link, directly or by accepting the
 * invitation a link sends. Finance and Support may not, so a shareable link
 * can't give them company access; an invitation someone else sends them by
 * email still works.
 *
 * @param platformRole - The user's platform role, or `null`.
 * @returns Whether they may use invite links.
 */
export function mayUseInviteLinks(platformRole: PlatformRole | null): boolean {
  return platformRole === null || !VIEW_ONLY_STAFF_ROLES.includes(platformRole);
}

/**
 * A user's permissions that aren't about one company (e.g. registering
 * companies), from their staff role: the acting user as the request loaded
 * them, or their row as a transaction locked it (to check their rights
 * again with the same rules, e.g. in `setStaffRole`).
 *
 * @param subject - The acting user, or anything with their staff role.
 * @param subject.platformRole - Their staff role, or `null` for none.
 * @returns The permissions.
 */
export function getGlobalPermissions(subject: {
  platformRole: PlatformRole | null;
}): Set<Permission> {
  return getPermissions({ platformRole: subject.platformRole, companyRole: null, company: null });
}

/**
 * What staff may do in any active company (without being a member),
 * e.g. to decide whether to show membership controls on the user detail page.
 *
 * @param subject - The acting user, or anything with their staff role.
 * @param subject.platformRole - Their staff role, or `null` for none.
 * @returns The permissions; empty for non-staff.
 */
export function getStaffPermissionsInCompanies(subject: {
  platformRole: PlatformRole | null;
}): Set<Permission> {
  return getPermissions({
    platformRole: subject.platformRole,
    companyRole: null,
    company: { deactivated: false },
  });
}

/**
 * What someone may do with an internal request, one without a company that
 * only the staff read (decision 0048): the request permissions their staff
 * role gives in every company, and nothing else. A company role never
 * counts, so no membership, invitation or invite link reaches an internal
 * request. The staff who work on requests work on internal ones too, and
 * Finance reads them.
 *
 * @param subject - The acting user, or anything with their staff role.
 * @param subject.platformRole - Their staff role, or `null` for none.
 * @returns The permissions; empty for non-staff.
 */
export function getInternalRequestPermissions(subject: {
  platformRole: PlatformRole | null;
}): Set<Permission> {
  return new Set(
    [...getStaffPermissionsInCompanies(subject)].filter((permission) =>
      permission.startsWith('requests:'),
    ),
  );
}

/**
 * The permission that manages a target's people: `staff:manage` for the staff,
 * `members:manage` in a company (what `TargetAccess.canManage` stands for).
 *
 * @param companyId - The company, or `null` for staff.
 * @returns The permission.
 */
export function managePermission(companyId: string | null): Permission {
  return companyId === null ? 'staff:manage' : 'members:manage';
}
