/**
 * @file Tests for {@link loadRequestFilters}: it loads the staff who can be
 * assigned, the tags and whether there are SLAs only for the staff, and reads the page's filters against what it
 * loaded.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Permission } from '@/lib/authz/permissions';
import type { Actor } from '@/server/actor';
import { getStaffPermissionsInCompanies } from '@/server/authz';
import {
  getRequestSettings,
  listAssignableStaff,
  listRequestCompanies,
  listRequestTypes,
  listTags,
} from '@/server/requests';
import { slasInUse } from '@/server/slas';

import loadRequestFilters from './load-request-filters';

vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', async () => (await import('../../../../tests/authz-mock')).default());
vi.mock('@/server/slas', () => ({ slasInUse: vi.fn() }));
vi.mock('@/server/requests', () => ({
  getRequestSettings: vi.fn(),
  listAssignableStaff: vi.fn(),
  listRequestCompanies: vi.fn(),
  listRequestTypes: vi.fn(),
  listTags: vi.fn(),
}));

/** The viewer; the mocked permissions decide what they are. */
const viewer = { id: 'viewer-1' } as Actor;

/** What a staff member who works on requests may do. */
const STAFF_WORK = new Set<Permission>([
  'requests:view',
  'requests:contribute',
  'requests:manage',
  'requests:view-internal',
]);

beforeEach(() => {
  vi.mocked(slasInUse).mockResolvedValue(true);
  vi.mocked(getStaffPermissionsInCompanies).mockReturnValue(new Set());
  vi.mocked(listRequestCompanies).mockResolvedValue([
    { id: 'company-1', name: 'Adiutor Tests', slug: 'adiutor-tests', canRaise: true },
    { id: 'company-2', name: 'Adiutor Tests Paging', slug: 'adiutor-tests-paging', canRaise: true },
  ]);
  vi.mocked(getRequestSettings).mockResolvedValue({ prefix: 'AD', staffName: 'Adiutor Tests' });
  vi.mocked(listAssignableStaff).mockResolvedValue([{ id: 'staff-1', name: 'Sam Support' }]);
  vi.mocked(listTags).mockResolvedValue([
    { key: 'billing', name: 'Billing', tone: 'blue', archived: false },
  ]);
  vi.mocked(listRequestTypes).mockResolvedValue([
    {
      key: 'bug',
      name: 'Bug',
      description: '',
      startingPriority: null,
      timeCounts: null,
      archived: false,
    },
  ]);
});

describe('loadRequestFilters', () => {
  it('loads no assignable staff or tags for someone at a company, and drops their filters', async () => {
    const loaded = await loadRequestFilters(
      viewer,
      { assignee: 'staff-1', company: 'adiutor-tests-paging', type: 'bug', tags: 'billing' },
      undefined,
    );

    expect(listAssignableStaff).not.toHaveBeenCalled();
    expect(listTags).not.toHaveBeenCalled();
    expect(loaded.assignable).toEqual([]);
    expect(loaded.tags).toEqual([]);
    expect(loaded.settings).toEqual({ prefix: 'AD', staffName: 'Adiutor Tests' });
    expect(loaded.filters).toMatchObject({
      company: 'adiutor-tests-paging',
      type: 'bug',
      assignee: undefined,
      tags: [],
    });
  });

  it('loads the assignable staff for the staff, who filter by them', async () => {
    vi.mocked(getStaffPermissionsInCompanies).mockReturnValue(STAFF_WORK);

    const loaded = await loadRequestFilters(
      viewer,
      { assignee: 'staff-1', tags: 'billing,gone' },
      'adiutor-tests',
    );

    expect(listAssignableStaff).toHaveBeenCalledWith({ name: 'app context' }, viewer);
    expect(listTags).toHaveBeenCalledWith({ name: 'app context' }, viewer);
    expect(loaded.assignable).toHaveLength(1);
    expect(loaded.tags).toHaveLength(1);
    // On a company's own page, the company comes from the page, not the query; a tag there
    // isn't is dropped.
    expect(loaded.filters).toMatchObject({
      assignee: 'staff-1',
      company: undefined,
      tags: ['billing'],
    });
  });

  it('asks whether there are SLAs only for the staff, whose deadline filter waits for one', async () => {
    await loadRequestFilters(viewer, {}, undefined);
    expect(slasInUse).not.toHaveBeenCalled();

    vi.mocked(getStaffPermissionsInCompanies).mockReturnValue(STAFF_WORK);
    vi.mocked(slasInUse).mockResolvedValue(false);
    const without = await loadRequestFilters(viewer, { deadline: 'overdue' }, undefined);
    expect(without.filters).toMatchObject({ deadlines: false, deadline: undefined });

    vi.mocked(slasInUse).mockResolvedValue(true);
    const withSlas = await loadRequestFilters(viewer, { deadline: 'overdue' }, undefined);
    expect(withSlas.filters).toMatchObject({ deadlines: true, deadline: 'overdue' });
  });
});
