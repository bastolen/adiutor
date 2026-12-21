/**
 * @file Tests for who may do what in a project.
 */
import { describe, expect, it } from 'vitest';

import {
  getProjectPermissions,
  mayBeProjectMember,
  mayLeadProject,
  type ProjectPermission,
  type ProjectReader,
  WORKING_COMPANY_ROLES,
  WORKING_STAFF_ROLES,
} from './projects';
import { PLATFORM_ROLES } from './roles';

/** Someone with no part in the project. */
const nobody: ProjectReader = { platformRole: null, member: false, companies: [], lead: false };

/** An active project. */
const active = { archived: false } as const;

/** An archived project. */
const archived = { archived: true } as const;

/**
 * Works out the permissions, sorted, for readable comparisons.
 *
 * @param reader - What differs from {@link nobody}.
 * @param project - The project.
 * @param project.archived - Whether it's archived.
 * @returns The permissions, sorted.
 */
function permissionsOf(
  reader: Partial<ProjectReader>,
  project: { archived: boolean } = active,
): ProjectPermission[] {
  return [...getProjectPermissions({ ...nobody, ...reader }, project)].sort();
}

/** Following: reading, subscribing and commenting. */
const FOLLOW: ProjectPermission[] = ['project:comment', 'project:subscribe', 'project:view'];

/** Working on the tasks. */
const WORK: ProjectPermission[] = [
  'project:comment',
  'project:subscribe',
  'project:view',
  'project:work',
];

describe('staff', () => {
  it('lets staff Admins and Managers see and manage every project without working on it or following it, and only Admins delete', () => {
    expect(permissionsOf({ platformRole: 'platform_admin' })).toEqual([
      'project:delete',
      'project:edit',
      'project:manage',
      'project:view',
    ]);
    expect(permissionsOf({ platformRole: 'manager' })).toEqual([
      'project:edit',
      'project:manage',
      'project:view',
    ]);
  });

  it('gives Support and Finance nothing in a project they are not members of', () => {
    expect(permissionsOf({ platformRole: 'support' })).toEqual([]);
    expect(permissionsOf({ platformRole: 'finance' })).toEqual([]);
  });

  it('lets members work by their staff role, Finance only follows', () => {
    expect(permissionsOf({ platformRole: 'support', member: true })).toEqual(WORK);
    expect(permissionsOf({ platformRole: 'finance', member: true })).toEqual(FOLLOW);
    expect(permissionsOf({ platformRole: 'manager', member: true })).toEqual([
      'project:comment',
      'project:edit',
      'project:manage',
      'project:subscribe',
      'project:view',
      'project:work',
    ]);
  });

  it('ignores being a member once someone is no longer staff', () => {
    expect(permissionsOf({ member: true })).toEqual([]);
  });
});

describe('companies', () => {
  it('gives Admins and Clients their company’s level', () => {
    expect(permissionsOf({ companies: [{ role: 'admin', level: 'work' }] })).toEqual(WORK);
    expect(permissionsOf({ companies: [{ role: 'client', level: 'work' }] })).toEqual(WORK);
    expect(permissionsOf({ companies: [{ role: 'client', level: 'follow' }] })).toEqual(FOLLOW);
  });

  it('lets a Watcher only read and follow, whatever the level', () => {
    expect(permissionsOf({ companies: [{ role: 'watcher', level: 'work' }] })).toEqual([
      'project:subscribe',
      'project:view',
    ]);
  });

  it('takes the higher level of someone’s companies', () => {
    expect(
      permissionsOf({
        companies: [
          { role: 'client', level: 'follow' },
          { role: 'admin', level: 'work' },
        ],
      }),
    ).toEqual(WORK);
    expect(
      permissionsOf({
        companies: [
          { role: 'watcher', level: 'work' },
          { role: 'client', level: 'follow' },
        ],
      }),
    ).toEqual(FOLLOW);
  });

  it('combines a staff role with a company’s access', () => {
    expect(
      permissionsOf({ platformRole: 'finance', companies: [{ role: 'client', level: 'work' }] }),
    ).toEqual(WORK);
  });
});

describe('the lead', () => {
  it('edits the project while they work on it', () => {
    expect(permissionsOf({ lead: true, companies: [{ role: 'client', level: 'work' }] })).toEqual([
      'project:comment',
      'project:edit',
      'project:subscribe',
      'project:view',
      'project:work',
    ]);
    expect(permissionsOf({ lead: true, platformRole: 'support', member: true })).toContain(
      'project:edit',
    );
  });

  it('edits nothing once they only follow or read', () => {
    expect(permissionsOf({ lead: true, companies: [{ role: 'client', level: 'follow' }] })).toEqual(
      FOLLOW,
    );
    expect(permissionsOf({ lead: true, platformRole: 'finance', member: true })).toEqual(FOLLOW);
    expect(permissionsOf({ lead: true })).toEqual([]);
  });

  it('may be anyone who works on the project', () => {
    expect(mayLeadProject({ ...nobody, platformRole: 'support', member: true })).toBe(true);
    expect(mayLeadProject({ ...nobody, companies: [{ role: 'client', level: 'work' }] })).toBe(
      true,
    );
    expect(mayLeadProject({ ...nobody, platformRole: 'manager' })).toBe(false);
    expect(mayLeadProject({ ...nobody, platformRole: 'finance', member: true })).toBe(false);
    expect(mayLeadProject({ ...nobody, companies: [{ role: 'watcher', level: 'work' }] })).toBe(
      false,
    );
    expect(mayLeadProject({ ...nobody, companies: [{ role: 'admin', level: 'follow' }] })).toBe(
      false,
    );
  });
});

describe('an archived project', () => {
  it('is only read, and managed to restore it', () => {
    expect(permissionsOf({ platformRole: 'manager', member: true }, archived)).toEqual([
      'project:manage',
      'project:view',
    ]);
    expect(
      permissionsOf({ lead: true, companies: [{ role: 'admin', level: 'work' }] }, archived),
    ).toEqual(['project:view']);
    // Deleting something for good stays: archiving comes before deleting a project.
    expect(permissionsOf({ platformRole: 'platform_admin' }, archived)).toEqual([
      'project:delete',
      'project:manage',
      'project:view',
    ]);
    expect(permissionsOf({ platformRole: 'support' }, archived)).toEqual([]);
  });
});

describe('mayBeProjectMember', () => {
  it('takes every staff role and nobody else', () => {
    PLATFORM_ROLES.forEach((role) => {
      expect(mayBeProjectMember(role)).toBe(true);
    });
    expect(mayBeProjectMember(null)).toBe(false);
  });
});

describe('who works on a project', () => {
  it('is the staff who work on requests, and Admins and Clients at a Work company', () => {
    expect(WORKING_STAFF_ROLES).toEqual(['platform_admin', 'manager', 'support']);
    expect(WORKING_COMPANY_ROLES).toEqual(['admin', 'client']);
  });
});
