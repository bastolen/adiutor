/**
 * @file Tests for the setup's navigation: its steps with how each stands, the
 * account menu once there's an account, the logo's link once every required step is done, and the
 * phone's sheet.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type SetupProgress, setupSteps } from '@/lib/setup';

import SetupNavigation from './setup-navigation';

/** The mocked address and sign-out. */
const { usePathname, signOutAndLeave } = vi.hoisted(() => ({
  usePathname: vi.fn<() => string>(),
  signOutAndLeave: vi.fn<() => Promise<boolean>>(),
}));

vi.mock('next/navigation', () => ({ usePathname }));
vi.mock('@/components/auth/sign-out', () => ({ default: signOutAndLeave }));
vi.mock('@/lib/sign-in/load-auth-client', () => ({ default: vi.fn(async () => ({})) }));
vi.mock('../(app)/impersonation-actions', () => ({ default: vi.fn() }));
vi.mock('@/components/layout/preferences-menu', () => ({
  /** Only its name: the theme and language button has tests of its own. */
  default: () => <button type="button">Theme and language</button>,
}));

/** The Admin, as their account menu shows them. */
const ADMIN = { name: 'Ada Tester', email: 'ada@adiutor.test', picture: null, signedInAs: false };

/** A fresh install, before anyone has an account. */
const FRESH: SetupProgress = { accountMade: false, secured: false, guide: null };

/** The Admin with their account and second step, whose basics are left. */
const AT_BASICS: SetupProgress = {
  accountMade: true,
  secured: true,
  guide: { steps: {}, finishedAt: null },
};

/** Every required step done, one that can be skipped done and one skipped. */
const REQUIRED_DONE: SetupProgress = {
  accountMade: true,
  secured: true,
  guide: { steps: { basics: 'done', email: 'done', branding: 'skipped' }, finishedAt: null },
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
    <SetupNavigation
      steps={setupSteps(progress)}
      admin={progress.accountMade ? ADMIN : null}
      build={null}
    />,
  );
  return within(screen.getByRole('navigation', { name: 'Setup steps' }));
}

describe('SetupNavigation', () => {
  beforeEach(() => {
    usePathname.mockReset();
    signOutAndLeave.mockReset();
    // The account menu follows the system's theme.
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
  });

  afterEach(() => {
    delete document.documentElement.dataset.theme;
    vi.unstubAllGlobals();
  });

  it('shows the steps on a fresh install, none of them a link, and no account menu', () => {
    const nav = renderAt(FRESH, '/setup');

    expect(nav.queryByRole('link')).not.toBeInTheDocument();
    // Focusable from script, for the phone's sheet to start on.
    expect(nav.getByText('Your account').closest('[aria-current="step"]')).toHaveAttribute(
      'tabindex',
      '-1',
    );
    expect(nav.getByText('Basics').parentElement).toHaveTextContent('Basics Not available yet');
    expect(screen.queryByRole('button', { name: /^Account menu/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Theme and language' })).toBeInTheDocument();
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
    renderAt(REQUIRED_DONE, '/setup/requests');

    const [logo] = screen.getAllByRole('link', { name: 'Go to your dashboard' });
    expect(logo).toHaveAttribute('href', '/dashboard');
  });

  it('says which optional steps are done or skipped, and links to every one', () => {
    const nav = renderAt(REQUIRED_DONE, '/setup/requests');

    expect(nav.getByText('Optional')).toBeInTheDocument();
    expect(nav.getByRole('link', { name: 'Email and sign-in Done' })).toHaveAttribute(
      'href',
      '/setup/email',
    );
    expect(nav.getByRole('link', { name: 'Branding Skipped' })).toBeInTheDocument();
    expect(nav.getByRole('link', { name: 'Requests and features' })).toHaveAttribute(
      'aria-current',
      'step',
    );
    expect(nav.getByRole('link', { name: 'People' })).toBeInTheDocument();
  });

  it('has a way to finish later in the sheet, once the required steps are done', async () => {
    const user = userEvent.setup();
    renderAt(REQUIRED_DONE, '/setup/requests');
    // Beside the step's heading on large screens, so not in the sidebar.
    expect(screen.queryByRole('link', { name: 'Finish later' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Steps' }));
    const later = within(screen.getByRole('dialog')).getByRole('link', { name: 'Finish later' });
    expect(later).toHaveAttribute('href', '/dashboard');

    await user.click(later);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows who is signed in once there’s an account, in place of the theme and language', () => {
    renderAt(AT_BASICS, '/setup/basics');

    const account = screen.getByRole('button', { name: /^Account menu/ });
    expect(account).toHaveTextContent('Ada Tester');
    expect(account).toHaveTextContent('ada@adiutor.test');
    expect(screen.queryByRole('button', { name: 'Theme and language' })).not.toBeInTheDocument();
  });

  it('closes the sheet when Account settings is chosen in its account menu', async () => {
    const user = userEvent.setup();
    renderAt(AT_BASICS, '/setup/basics');

    await user.click(screen.getByRole('button', { name: 'Steps' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Setup steps' }));
    await user.click(sheet.getByRole('button', { name: /^Account menu/ }));
    const settings = screen.getByRole('menuitem', { name: 'Account settings' });
    expect(settings).toHaveAttribute('href', '/account');

    await user.click(settings);
    expect(screen.queryByRole('dialog', { name: 'Setup steps' })).not.toBeInTheDocument();
  });

  it('signs out, and says so when that failed', async () => {
    signOutAndLeave.mockResolvedValue(false);
    const user = userEvent.setup();
    renderAt(AT_BASICS, '/setup/basics');

    await user.click(screen.getByRole('button', { name: /^Account menu/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));

    expect(signOutAndLeave).toHaveBeenCalledOnce();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('opens the steps in a sheet, on the current one, and closes it when one is chosen', async () => {
    const user = userEvent.setup();
    renderAt(AT_BASICS, '/setup/basics');

    await user.click(screen.getByRole('button', { name: 'Steps' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Setup steps' }));
    expect(sheet.getByRole('link', { name: 'Basics' })).toHaveFocus();
    // The dashboard would only send them back here.
    expect(sheet.queryByRole('link', { name: 'Finish later' })).not.toBeInTheDocument();

    await user.click(sheet.getByRole('link', { name: 'Two-step verification Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('has no Finish later in the sheet of the last page, which leads to the dashboard itself', async () => {
    const user = userEvent.setup();
    renderAt(REQUIRED_DONE, '/setup/done');
    await user.click(screen.getByRole('button', { name: 'Steps' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Setup steps' }));
    expect(sheet.getByRole('link', { name: 'Branding Skipped' })).toBeInTheDocument();
    expect(sheet.queryByRole('link', { name: 'Finish later' })).not.toBeInTheDocument();
  });
});
