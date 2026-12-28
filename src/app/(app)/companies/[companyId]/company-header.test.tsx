/**
 * @file Tests for a company's header: its tabs by what the reader may do,
 * with the SLA tab only when it's shown to them (`showsCompanySla`) and the
 * Hours tab only while it shows (`showsCompanyHours`).
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { Permission } from '@/lib/authz/permissions';

import CompanyHeader from './company-header';

vi.mock('next/navigation', () => ({
  /**
   * No segment below the layout: the company's own page.
   *
   * @returns `null`.
   */
  useSelectedLayoutSegment: () => null,
}));

// The New request button's module loads server code; the header's tabs don't need it.
vi.mock('../../_requests/request-list', () => ({
  /**
   * Nothing, in place of the New request button.
   *
   * @returns `null`.
   */
  NewRequestButton: () => null,
}));

/** The company. */
const COMPANY = {
  id: '019abcde-0000-7000-8000-000000000001',
  name: 'Adiutor Tests',
  slug: 'adiutor-tests',
  deactivatedAt: null,
  deletionStartedAt: null,
  createdBy: null,
  createdAt: new Date('2026-11-01T09:00:00Z'),
};

/**
 * The tabs' names and addresses.
 *
 * @returns Each tab.
 */
const tabs = () =>
  within(screen.getByRole('navigation', { name: 'Company sections' }))
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);

describe('CompanyHeader', () => {
  it('gives the staff who edit companies every tab, the SLA and Hours tabs after Requests', () => {
    const permissions = new Set<Permission>([
      'requests:view',
      'requests:view-internal',
      'members:view',
      'company:apps',
      'company:copy',
      'company:update',
      'hours:view',
    ]);
    const staff = { company: COMPANY, permissions, role: null };
    render(<CompanyHeader {...staff} slaTab hoursTab appsTab />);

    expect(tabs()).toEqual([
      ['Requests', '/companies/adiutor-tests'],
      ['SLA', '/companies/adiutor-tests/sla'],
      ['Hours', '/companies/adiutor-tests/hours'],
      ['Members', '/companies/adiutor-tests/members'],
      ['Apps', '/companies/adiutor-tests/apps'],
      ['Data', '/companies/adiutor-tests/data'],
      ['Settings', '/companies/adiutor-tests/settings'],
    ]);
  });

  it('leaves the Hours tab out while it does not show, or without the permission', () => {
    const staff = {
      company: COMPANY,
      permissions: new Set<Permission>(['requests:view', 'hours:view']),
      role: null,
    };
    const { unmount } = render(<CompanyHeader {...staff} slaTab hoursTab={false} appsTab />);
    expect(tabs().map(([name]) => name)).toEqual(['Requests', 'SLA']);
    unmount();

    render(
      <CompanyHeader
        {...staff}
        permissions={new Set<Permission>(['requests:view'])}
        slaTab
        hoursTab
        appsTab
      />,
    );
    expect(tabs().map(([name]) => name)).toEqual(['Requests', 'SLA']);
  });

  it('shows someone at the company the SLA tab only once it is shown to them', () => {
    const watcher = {
      company: COMPANY,
      permissions: new Set<Permission>(['requests:view']),
      role: 'watcher' as const,
    };
    const { unmount } = render(
      <CompanyHeader {...watcher} slaTab={false} hoursTab={false} appsTab />,
    );
    // One tab is no tabs at all.
    expect(screen.queryByRole('navigation', { name: 'Company sections' })).not.toBeInTheDocument();
    unmount();

    render(<CompanyHeader {...watcher} slaTab hoursTab={false} appsTab />);
    expect(tabs()).toEqual([
      ['Requests', '/companies/adiutor-tests'],
      ['SLA', '/companies/adiutor-tests/sla'],
    ]);
  });

  it('shows a company’s Admin the Hours tab once it is shown to them, before Members', () => {
    const admin = {
      company: COMPANY,
      permissions: new Set<Permission>([
        'requests:view',
        'members:view',
        'members:manage',
        'hours:view',
      ]),
      role: 'admin' as const,
    };
    const { unmount } = render(
      <CompanyHeader {...admin} slaTab={false} hoursTab={false} appsTab />,
    );
    expect(tabs().map(([name]) => name)).toEqual(['Requests', 'Members']);
    unmount();

    render(<CompanyHeader {...admin} slaTab={false} hoursTab appsTab />);
    expect(tabs()).toEqual([
      ['Requests', '/companies/adiutor-tests'],
      ['Hours', '/companies/adiutor-tests/hours'],
      ['Members', '/companies/adiutor-tests/members'],
    ]);
  });

  it('leaves the Apps tab out while the API is off, or without the permission', () => {
    const admin = {
      company: COMPANY,
      permissions: new Set<Permission>(['requests:view', 'members:view', 'company:apps']),
      role: 'admin' as const,
    };
    const { unmount } = render(
      <CompanyHeader {...admin} slaTab={false} hoursTab={false} appsTab={false} />,
    );
    expect(tabs().map(([name]) => name)).toEqual(['Requests', 'Members']);
    unmount();

    render(
      <CompanyHeader
        {...admin}
        permissions={new Set<Permission>(['requests:view', 'members:view'])}
        slaTab={false}
        hoursTab={false}
        appsTab
      />,
    );
    expect(tabs().map(([name]) => name)).toEqual(['Requests', 'Members']);
  });
});
