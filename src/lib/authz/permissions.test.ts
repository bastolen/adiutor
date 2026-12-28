/**
 * @file Tests for the permission matrix.
 */
import { describe, expect, it } from 'vitest';

import {
  getGlobalPermissions,
  getInternalRequestPermissions,
  getPermissions,
  getStaffPermissionsInCompanies,
  managePermission,
  mayRevealAccountExistence,
  mayUseInviteLinks,
  type Permission,
} from './permissions';
import { COMPANY_ROLES, type CompanyRole, PLATFORM_ROLES, type PlatformRole } from './roles';

/** An active company. */
const activeClient = { deactivated: false } as const;

/** A deactivated company. */
const deactivatedClient = { deactivated: true } as const;

/** What the staff who work on requests may do with them, sorted. */
const REQUEST_WORK: Permission[] = [
  'requests:contribute',
  'requests:manage',
  'requests:view',
  'requests:view-internal',
];

/**
 * Lists permissions as a sorted array, for readable comparisons.
 *
 * @param permissions - The permission set.
 * @returns The permissions, sorted.
 */
const sorted = (permissions: Set<Permission>) => [...permissions].sort();

describe('staff permissions outside any company', () => {
  it.each<[PlatformRole, Permission[]]>([
    [
      'platform_admin',
      [
        'audit:view',
        'company:create',
        'company:view',
        'errors:view',
        'hours:manage',
        'hours:view',
        'jobs:manage',
        'jobs:view',
        // Deleting for good is for staff Admins alone (decision 0099).
        'projects:delete',
        'projects:manage',
        'reports:view',
        'staff:manage',
        'users:create',
        'users:delete',
        'users:manage',
        'users:view',
      ],
    ],
    [
      'manager',
      [
        'audit:view',
        'company:create',
        'company:view',
        'hours:manage',
        'hours:view',
        'jobs:view',
        'projects:manage',
        'reports:view',
        'users:create',
        'users:view',
      ],
    ],
    ['finance', ['company:view', 'hours:manage', 'hours:view', 'reports:view', 'users:view']],
    ['support', ['company:view', 'hours:view', 'reports:view', 'users:view']],
  ])('%s', (role, expected) => {
    expect(
      sorted(getPermissions({ platformRole: role, companyRole: null, company: null })),
    ).toEqual(expected);
  });

  it('gives non-staff nothing', () => {
    expect(getPermissions({ platformRole: null, companyRole: 'admin', company: null }).size).toBe(
      0,
    );
  });
});

describe('staff in companies they are not members of', () => {
  it.each<[PlatformRole, Permission[]]>([
    [
      'platform_admin',
      [
        // The company's own apps are for the same people (decision 0106).
        'company:apps',
        // A copy of the company's data is for staff Admins and its own Admins (decision 0102).
        'company:copy',
        // The staff's copy, with what only the staff see, is for staff Admins alone (decision 0103).
        'company:copy-staff',
        'company:deactivate',
        // Deleting a company for good is for staff Admins alone (decision 0104).
        'company:delete',
        'company:update',
        'company:view',
        // The company's reserved hours (decision 0068).
        'hours:manage',
        'hours:view',
        'members:manage',
        'members:view',
        // Their request work, with logging time for a colleague (decision 0066).
        'requests:contribute',
        // Deleting one for good is for staff Admins alone (decision 0099).
        'requests:delete',
        'requests:manage',
        'requests:manage-time',
        'requests:view',
        'requests:view-internal',
      ],
    ],
    [
      'manager',
      [
        'company:deactivate',
        'company:update',
        'company:view',
        // The company's reserved hours (decision 0068).
        'hours:manage',
        'hours:view',
        'members:manage',
        'members:view',
        // Their request work, with logging time for a colleague (decision 0066).
        'requests:contribute',
        'requests:manage',
        'requests:manage-time',
        'requests:view',
        'requests:view-internal',
      ],
    ],
    // Finance reads requests, with what only staff see, but can't take part; it keeps the reserved
    // hours.
    [
      'finance',
      [
        'company:view',
        'hours:manage',
        'hours:view',
        'members:view',
        'requests:view',
        'requests:view-internal',
      ],
    ],
    ['support', ['company:view', 'hours:view', 'members:view', ...REQUEST_WORK]],
  ])('%s', (role, expected) => {
    const input = { platformRole: role, companyRole: null };
    expect(sorted(getPermissions({ ...input, company: activeClient }))).toEqual(expected);
    // Deactivation doesn't change what staff may do.
    expect(sorted(getPermissions({ ...input, company: deactivatedClient }))).toEqual(expected);
  });
});

describe('members of a company', () => {
  it.each<[CompanyRole, Permission[]]>([
    // An Admin also reads the company's reserved hours (decision 0069).
    [
      'admin',
      [
        'company:apps',
        'company:copy',
        'company:view',
        'hours:view',
        'members:manage',
        'members:view',
        'requests:contribute',
        'requests:view',
      ],
    ],
    ['client', ['company:view', 'requests:contribute', 'requests:view']],
    // A Watcher follows requests without taking part, and nobody in a company sees the priority.
    ['watcher', ['company:view', 'requests:view']],
  ])('%s', (role, expected) => {
    expect(
      sorted(getPermissions({ platformRole: null, companyRole: role, company: activeClient })),
    ).toEqual(expected);
  });

  it('lose all access while the company is deactivated', () => {
    COMPANY_ROLES.forEach((role) => {
      expect(
        getPermissions({ platformRole: null, companyRole: role, company: deactivatedClient }).size,
      ).toBe(0);
    });
  });

  it('get nothing from a platform role passed as their company role', () => {
    expect(
      getPermissions({ platformRole: null, companyRole: 'platform_admin', company: activeClient })
        .size,
    ).toBe(0);
  });

  it('get nothing from a name every object inherits passed as their company role', () => {
    ['constructor', 'toString', '__proto__', 'hasOwnProperty'].forEach((name) => {
      expect(
        getPermissions({
          platformRole: null,
          // A value from outside the type, as a lookup by an unchecked key would see it.
          companyRole: name as CompanyRole,
          company: activeClient,
        }).size,
      ).toBe(0);
    });
  });

  it('combine with staff permissions', () => {
    // Finance only reads requests; being a Client of this company lets them take part in it.
    const permissions = getPermissions({
      platformRole: 'finance',
      companyRole: 'client',
      company: activeClient,
    });
    expect(sorted(permissions)).toEqual([
      'company:view',
      'hours:manage',
      'hours:view',
      'members:view',
      'requests:contribute',
      'requests:view',
      'requests:view-internal',
    ]);
  });
});

describe('mayRevealAccountExistence', () => {
  it('allows staff only', () => {
    PLATFORM_ROLES.forEach((role) => expect(mayRevealAccountExistence(role)).toBe(true));
    expect(mayRevealAccountExistence(null)).toBe(false);
  });
});

describe('mayUseInviteLinks', () => {
  it('lets everyone but Finance and Support use invite links', () => {
    expect(mayUseInviteLinks(null)).toBe(true);
    expect(mayUseInviteLinks('platform_admin')).toBe(true);
    expect(mayUseInviteLinks('manager')).toBe(true);
    expect(mayUseInviteLinks('finance')).toBe(false);
    expect(mayUseInviteLinks('support')).toBe(false);
  });
});

describe('getGlobalPermissions', () => {
  it.each(PLATFORM_ROLES)('gives %s what getPermissions gives outside any company', (role) => {
    expect(sorted(getGlobalPermissions({ platformRole: role }))).toEqual(
      sorted(getPermissions({ platformRole: role, companyRole: null, company: null })),
    );
  });

  it('gives nothing without a staff role', () => {
    expect(getGlobalPermissions({ platformRole: null }).size).toBe(0);
  });
});

describe('getStaffPermissionsInCompanies', () => {
  it.each(PLATFORM_ROLES)('gives %s what getPermissions gives in an active company', (role) => {
    expect(sorted(getStaffPermissionsInCompanies({ platformRole: role }))).toEqual(
      sorted(getPermissions({ platformRole: role, companyRole: null, company: activeClient })),
    );
  });

  it('gives nothing without a staff role', () => {
    expect(getStaffPermissionsInCompanies({ platformRole: null }).size).toBe(0);
  });
});

describe('getInternalRequestPermissions', () => {
  it.each<[PlatformRole, string[]]>([
    [
      'platform_admin',
      [
        'requests:contribute',
        'requests:delete',
        'requests:manage',
        'requests:manage-time',
        'requests:view',
        'requests:view-internal',
      ],
    ],
    [
      'manager',
      [
        'requests:contribute',
        'requests:manage',
        'requests:manage-time',
        'requests:view',
        'requests:view-internal',
      ],
    ],
    [
      'support',
      ['requests:contribute', 'requests:manage', 'requests:view', 'requests:view-internal'],
    ],
    // Finance reads internal requests, as it reads every company's, and works on none.
    ['finance', ['requests:view', 'requests:view-internal']],
  ])('gives %s only the request permissions of their staff role', (role, expected) => {
    expect(sorted(getInternalRequestPermissions({ platformRole: role }))).toEqual(expected);
  });

  it('gives nothing without a staff role, whatever someone’s company roles', () => {
    expect(getInternalRequestPermissions({ platformRole: null }).size).toBe(0);
  });
});

describe('managePermission', () => {
  it('is staff:manage for the staff and members:manage for a company', () => {
    expect(managePermission(null)).toBe('staff:manage');
    expect(managePermission('0190c3a8-0000-7000-8000-000000000001')).toBe('members:manage');
  });
});
