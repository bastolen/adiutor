/**
 * @file Tests for the shortcuts on the dashboard: a tile for Requests, one
 * for the requests assigned to the staff who work on them, one for the overdue
 * requests for the staff, then one for each
 * of the user's staff sections, named by its title and followed by its
 * description (which sections each role gets is tested in
 * `staff-sections.test.ts`).
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import Shortcuts from './shortcuts';

describe('Shortcuts', () => {
  it('shows a tile for the requests, then one for each section', () => {
    render(<Shortcuts sections={['users', 'companies', 'settings', 'logs']} />);

    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
      '/admin/users',
      '/admin/companies',
      '/admin/settings',
      '/admin/logs',
    ]);
    // Each tile is named by its title, followed by its description.
    expect(screen.getByRole('link', { name: /^Requests/ })).toHaveTextContent(
      'What was asked, and where it stands.',
    );
    expect(screen.getByRole('link', { name: /^Users/ })).toHaveTextContent(
      'Staff and the people of each company.',
    );
    expect(screen.getByRole('link', { name: /^Companies/ })).toHaveTextContent(
      'View and manage every company.',
    );
    expect(screen.getByRole('link', { name: /^Settings/ })).toHaveTextContent(
      'Manage the staff, languages, time zone, request types and webhooks.',
    );
    expect(screen.getByRole('link', { name: /^Logs/ })).toHaveTextContent(
      'The audit log, the errors people ran into and the background jobs.',
    );
  });

  it('shows the staff who work on requests what is assigned to them, after Requests', () => {
    render(<Shortcuts sections={['users']} assigned={3} />);

    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
      '/requests?assignee=me',
      '/admin/users',
    ]);
    expect(screen.getByRole('link', { name: /^Assigned to you/ })).toHaveTextContent(
      '3 active requests are assigned to you.',
    );
  });

  it.each([
    [1, '1 active request is assigned to you.'],
    [0, 'Nothing is assigned to you right now.'],
  ])('words %i assigned requests', (assigned, description) => {
    render(<Shortcuts sections={[]} assigned={assigned} />);

    expect(screen.getByRole('link', { name: /^Assigned to you/ })).toHaveTextContent(description);
  });

  it('shows the staff how many requests are overdue, linking to them, after Assigned to you', () => {
    render(<Shortcuts sections={['users']} assigned={3} overdue={2} />);

    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
      '/requests?assignee=me',
      '/requests?deadline=overdue',
      '/admin/users',
    ]);
    expect(screen.getByRole('link', { name: /^Overdue/ })).toHaveTextContent(
      '2 requests have a deadline that has passed.',
    );
  });

  it('says so when nothing is overdue', () => {
    render(<Shortcuts sections={[]} overdue={0} />);

    expect(screen.getByRole('link', { name: /^Overdue/ })).toHaveTextContent(
      'No requests are overdue.',
    );
  });

  it('leaves out the sections the user may not see', () => {
    render(<Shortcuts sections={['users', 'companies', 'logs']} />);

    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
      '/admin/users',
      '/admin/companies',
      '/admin/logs',
    ]);
  });

  it('shows company users, who have no staff sections, the requests only', () => {
    render(<Shortcuts sections={[]} />);

    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
    ]);
  });

  it('words the requests tile so that no staff section is mistaken for it', () => {
    render(<Shortcuts sections={[]} />);

    // Other tests find the staff sections' links by these words.
    expect(screen.getByRole('link')).not.toHaveTextContent(/users|companies|settings|staff|logs/i);
  });

  it('uses two columns, and four once the page has its full width', () => {
    render(<Shortcuts sections={['users', 'companies', 'settings', 'logs']} />);

    const list = screen.getByRole('list');
    expect(list).toHaveClass('sm:grid-cols-2');
    expect(list).toHaveClass('2xl:grid-cols-4');
    // However many tiles there are.
    expect(list.className.match(/grid-cols-/g)).toHaveLength(2);
  });
});
