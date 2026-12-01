/**
 * @file Tests for a company's header: its tabs by what the reader may do,
 * with the SLA tab only when it's shown to them (`showsCompanySla`).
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
  it('gives the staff who edit companies every tab, the SLA tab after Requests', () => {
    const permissions = new Set<Permission>([
      'requests:view',
      'requests:view-internal',
      'members:view',
      'company:update',
    ]);
    const staff = { company: COMPANY, permissions, role: null };
    render(<CompanyHeader {...staff} slaTab />);

    expect(tabs()).toEqual([
      ['Requests', '/companies/adiutor-tests'],
      ['SLA', '/companies/adiutor-tests/sla'],
      ['Members', '/companies/adiutor-tests/members'],
      ['Settings', '/companies/adiutor-tests/settings'],
    ]);
  });

  it('shows someone at the company the SLA tab only once it is shown to them', () => {
    const watcher = {
      company: COMPANY,
      permissions: new Set<Permission>(['requests:view']),
      role: 'watcher' as const,
    };
    const { unmount } = render(<CompanyHeader {...watcher} slaTab={false} />);
    // One tab is no tabs at all.
    expect(screen.queryByRole('navigation', { name: 'Company sections' })).not.toBeInTheDocument();
    unmount();

    render(<CompanyHeader {...watcher} slaTab />);
    expect(tabs()).toEqual([
      ['Requests', '/companies/adiutor-tests'],
      ['SLA', '/companies/adiutor-tests/sla'],
    ]);
  });
});
