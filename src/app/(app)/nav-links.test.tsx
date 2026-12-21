/**
 * @file Tests for the navigation links: Dashboard for everyone, Requests,
 * Projects and My tasks after it for who gets them, then the user's staff
 * sections (which sections each role gets is tested in
 * `staff-sections.test.ts`); Requests stays current on a request's page,
 * Projects on a task's page while My tasks is current only on its own, and
 * Logs on its Errors tab.
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LOCALES } from '@/lib/i18n/locales';
import translator from '@/lib/i18n/translator';

import NavLinks from './nav-links';

/** The mocked current path. */
const { usePathname } = vi.hoisted(() => ({ usePathname: vi.fn(() => '/dashboard') }));

vi.mock('next/navigation', () => ({ usePathname }));

describe('NavLinks', () => {
  beforeEach(() => {
    usePathname.mockReturnValue('/dashboard');
  });

  it('links to the dashboard and the requests, then each section', () => {
    render(<NavLinks requests sections={['users', 'companies', 'settings', 'logs']} />);

    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/dashboard',
      '/requests',
      '/admin/users',
      '/admin/companies',
      '/admin/settings',
      '/admin/logs',
    ]);
  });

  it('leaves out the sections the user may not see', () => {
    render(<NavLinks requests sections={['users', 'companies', 'logs']} />);

    expect(screen.getByRole('link', { name: 'Logs' })).toHaveAttribute('href', '/admin/logs');
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
  });

  it('gives company users, who have no staff sections, the dashboard and the requests', () => {
    render(<NavLinks requests sections={[]} />);

    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Dashboard',
      'Requests',
    ]);
  });

  it('leaves out Requests for someone who can neither raise one nor see one', () => {
    render(<NavLinks sections={[]} />);

    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['Dashboard']);
  });

  it('shows Projects right after Requests, only when asked to', () => {
    const { rerender } = render(<NavLinks requests sections={['users']} />);
    expect(screen.queryByRole('link', { name: 'Projects' })).not.toBeInTheDocument();

    rerender(<NavLinks requests sections={['users']} projects />);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/dashboard',
      '/requests',
      '/projects',
      '/admin/users',
    ]);
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveTextContent(
      translator('en-US', 'navigation')('items.projects'),
    );
  });

  it('marks Projects as current on a project, the form for a new one and a task', () => {
    usePathname.mockReturnValue('/projects/WR');
    const { rerender } = render(<NavLinks requests sections={[]} projects />);
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page');

    usePathname.mockReturnValue('/projects/new');
    rerender(<NavLinks requests sections={[]} projects />);
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page');
    // A task's page belongs to its project.
    usePathname.mockReturnValue('/tasks/WR-12');
    rerender(<NavLinks requests sections={[]} projects />);
    expect(screen.getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page');
  });

  it('shows My tasks right after Projects, only when asked to', () => {
    const { rerender } = render(<NavLinks requests sections={['users']} projects />);
    expect(screen.queryByRole('link', { name: 'My tasks' })).not.toBeInTheDocument();

    rerender(<NavLinks requests sections={['users']} projects myTasks />);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/dashboard',
      '/requests',
      '/projects',
      '/tasks',
      '/admin/users',
    ]);
    expect(screen.getByRole('link', { name: 'My tasks' })).toHaveTextContent(
      translator('en-US', 'navigation')('items.myTasks'),
    );
  });

  it.each([
    ['/tasks', 'My tasks'],
    ['/tasks/WR-12', 'Projects'],
    ['/projects/WR/tasks', 'Projects'],
  ])('marks only the right one of Projects and My tasks as current on %s', (path, current) => {
    usePathname.mockReturnValue(path);
    render(<NavLinks requests sections={[]} projects myTasks />);

    ['Projects', 'My tasks'].forEach((name) => {
      const link = screen.getByRole('link', { name });
      if (name === current) {
        expect(link).toHaveAttribute('aria-current', 'page');
      } else {
        expect(link).not.toHaveAttribute('aria-current');
      }
    });
  });

  it('keeps Projects from being current on My tasks without the My tasks link', () => {
    usePathname.mockReturnValue('/tasks');
    render(<NavLinks requests sections={[]} projects />);

    expect(screen.getByRole('link', { name: 'Projects' })).not.toHaveAttribute('aria-current');
  });

  it('marks Requests as current on a request and on the form for a new one', () => {
    usePathname.mockReturnValue('/requests/142');
    const { rerender } = render(<NavLinks requests sections={[]} />);
    expect(screen.getByRole('link', { name: 'Requests' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current');

    usePathname.mockReturnValue('/requests/new');
    rerender(<NavLinks requests sections={[]} />);
    expect(screen.getByRole('link', { name: 'Requests' })).toHaveAttribute('aria-current', 'page');
  });

  it('marks Logs as current on its Errors tab too', () => {
    usePathname.mockReturnValue('/admin/logs/errors');
    render(<NavLinks requests sections={['users', 'companies', 'settings', 'logs']} />);

    expect(screen.getByRole('link', { name: 'Logs' })).toHaveAttribute('aria-current', 'page');
  });

  it.each(LOCALES)('names the Logs section as its page is headed, in %s', (locale) => {
    expect(translator(locale, 'navigation')('items.logs')).toBe(
      translator(locale, 'admin.logs')('header.title'),
    );
  });
});
