/**
 * @file Tests for the setup's navigation: its steps with how each stands, the
 * way to sign out, the logo's link once every required step is done, and the
 * phone's sheet.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type SetupProgress, setupSteps } from '@/lib/setup';

import SetupNavigation from './setup-navigation';

/** The mocked address and sign-out. */
const { usePathname, signOutAndLeave } = vi.hoisted(() => ({
  usePathname: vi.fn<() => string>(),
  signOutAndLeave: vi.fn<() => Promise<boolean>>(),
}));

vi.mock('next/navigation', () => ({ usePathname }));
vi.mock('@/components/auth/sign-out', () => ({ default: signOutAndLeave }));
vi.mock('@/components/layout/preferences-menu', () => ({
  /** Nothing: the theme and language button has tests of its own. */
  default: () => null,
}));

/** A fresh install, before anyone has an account. */
const FRESH: SetupProgress = { accountMade: false, secured: false, guide: null };

/** The Admin with their account and second step, whose basics are left. */
const AT_BASICS: SetupProgress = {
  accountMade: true,
  secured: true,
  guide: { steps: {}, finishedAt: null },
};

/** Every step done. */
const ALL_DONE: SetupProgress = {
  accountMade: true,
  secured: true,
  guide: { steps: { basics: 'done' }, finishedAt: null },
};

/**
 * Renders the navigation as it is on a step's page.
 *
 * @param progress - How far the setup is.
 * @param pathname - The step's page.
 * @returns The sidebar's step list.
 */
function renderAt(progress: SetupProgress, pathname: string) {
  usePathname.mockReturnValue(pathname);
  render(
    <SetupNavigation steps={setupSteps(progress)} signedIn={progress.accountMade} build={null} />,
  );
  return within(screen.getByRole('navigation', { name: 'Setup steps' }));
}

describe('SetupNavigation', () => {
  beforeEach(() => {
    usePathname.mockReset();
    signOutAndLeave.mockReset();
  });

  it('shows the steps on a fresh install, none of them a link, without a way to sign out', () => {
    const nav = renderAt(FRESH, '/setup');

    expect(nav.queryByRole('link')).not.toBeInTheDocument();
    // Focusable from script, for the phone's sheet to start on.
    expect(nav.getByText('Your account').closest('[aria-current="step"]')).toHaveAttribute(
      'tabindex',
      '-1',
    );
    expect(nav.getByText('Basics').parentElement).toHaveTextContent('Basics Not available yet');
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Go to your dashboard' })).not.toBeInTheDocument();
  });

  it('links to the steps that can be opened, says which are done, and marks the one shown', () => {
    const nav = renderAt(AT_BASICS, '/setup/basics');

    expect(nav.getByRole('link', { name: 'Two-step verification Done' })).toHaveAttribute(
      'href',
      '/setup/security',
    );
    expect(nav.getByRole('link', { name: 'Basics' })).toHaveAttribute('aria-current', 'step');
    expect(nav.getByText('Your account').parentElement).toHaveTextContent('Your account Done');
    // The dashboard would only send them back here.
    expect(screen.queryByRole('link', { name: 'Go to your dashboard' })).not.toBeInTheDocument();
  });

  it('links the logo to the dashboard once every required step is done', () => {
    renderAt(ALL_DONE, '/setup/basics');

    const [logo] = screen.getAllByRole('link', { name: 'Go to your dashboard' });
    expect(logo).toHaveAttribute('href', '/dashboard');
  });

  it('signs out, and says so when that failed', async () => {
    signOutAndLeave.mockResolvedValue(false);
    const user = userEvent.setup();
    renderAt(AT_BASICS, '/setup/basics');

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(signOutAndLeave).toHaveBeenCalledOnce();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();
  });

  it('opens the steps in a sheet, on the current one, and closes it when one is chosen', async () => {
    const user = userEvent.setup();
    renderAt(AT_BASICS, '/setup/basics');

    await user.click(screen.getByRole('button', { name: 'Steps' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Setup steps' }));
    expect(sheet.getByRole('link', { name: 'Basics' })).toHaveFocus();

    await user.click(sheet.getByRole('link', { name: 'Two-step verification Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
