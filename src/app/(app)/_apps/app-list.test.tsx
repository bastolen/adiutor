/**
 * @file Tests for the list of apps on Settings' Integrations tab: each
 * app's name links to its page with who it's for, where it runs, what it may ask for and
 * how many people connected it; the empty state; and the note while access
 * tokens are off.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { AppView } from '@/server/oauth';

import AppList from './app-list';

vi.mock('./actions', () => ({ addAppAction: vi.fn() }));

/**
 * An app as the service gives it.
 *
 * @param changes - What differs from a server app that reads.
 * @returns The app.
 */
function app(changes: Partial<AppView> = {}): AppView {
  return {
    id: 'app-1',
    name: 'Procurement sync',
    kind: 'confidential',
    audience: 'everyone',
    companyId: null,
    scopes: ['read'],
    redirectUris: ['https://sync.adiutor.dev/callback'],
    secretStart: 'ads_abcd',
    createdAt: new Date('2026-12-01T10:00:00Z'),
    connections: 2,
    ...changes,
  };
}

describe('AppList', () => {
  it('lists the apps, each linking to its page', () => {
    render(
      <AppList
        staff="Adiutor"
        apiOn
        apps={[
          app(),
          app({
            id: 'app-2',
            name: 'Desk tool',
            kind: 'public',
            audience: 'staff',
            scopes: ['read', 'write'],
            connections: 1,
          }),
        ]}
      />,
    );
    expect(screen.getByRole('link', { name: 'Procurement sync' })).toHaveAttribute(
      'href',
      '/admin/settings/apps/app-1',
    );
    expect(screen.getByText('For everyone · Runs on a server · Reads')).toBeInTheDocument();
    expect(screen.getByText('2 people have connected it')).toBeInTheDocument();
    expect(
      screen.getByText('Staff only · Runs on a device · Reads and writes'),
    ).toBeInTheDocument();
    expect(screen.getByText('1 person has connected it')).toBeInTheDocument();
    expect(screen.queryByText(/can’t connect until access tokens/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add app' })).toBeInTheDocument();
  });

  it('says what apps are for when there are none, and that none can connect while the API is off', () => {
    render(<AppList staff="Adiutor" apps={[]} apiOn={false} />);
    expect(screen.getByText(/No apps yet/)).toBeInTheDocument();
    expect(screen.getByText(/can’t connect until access tokens are turned on/)).toBeInTheDocument();
  });
});
