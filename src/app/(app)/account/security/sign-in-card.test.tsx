/**
 * @file Tests for the Sign-in card on the Security page: setting a first
 * password on an account with a second step asks to confirm it's the user
 * before the dialog opens, changing one doesn't, and one that would take away
 * the MFA the user's role requires has no button, only the reason; sign-ins
 * by staff ask before they're turned off.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SignedInAsMarker } from '@/components/ui/signed-in-as';
import { defined } from '@/lib/defined';
import confirmChangeUrl from '@/lib/sign-in/confirm-url';

import ConfirmationWindow from '../../../../../tests/ui/confirmation-window';
import SignInCard from './sign-in-card';

/** The step-up page, coming back to the card. */
const CONFIRM_URL = confirmChangeUrl('/account/security#sign-in');

/** Why a first password can't be set. */
const REASON = 'Your role requires MFA, and only GitHub with 2FA counts.';

/** Mocked router and server actions. */
const { push, passwordAction, staffSignInAction } = vi.hoisted(() => ({
  push: vi.fn(),
  passwordAction: vi.fn(),
  staffSignInAction: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  /**
   * Mocked router.
   *
   * @returns A router whose `push` is recorded.
   */
  useRouter: () => ({ push }),
}));

vi.mock('./actions', () => ({ passwordAction, staffSignInAction }));

beforeEach(() => {
  push.mockClear();
  passwordAction.mockReset().mockResolvedValue({ ok: true });
  staffSignInAction.mockReset().mockResolvedValue({ ok: true });
});

/**
 * Renders the card on a Security page whose confirmation window is open or
 * has run out.
 *
 * @param props - What differs from a user with a password who lets staff sign in.
 * @param windowOpen - Whether the user confirmed lately.
 * @returns The user.
 */
function renderCard(props: Partial<Parameters<typeof SignInCard>[0]> = {}, windowOpen = false) {
  render(
    <ConfirmationWindow windowOpen={windowOpen} returnTo="/account/security">
      <SignInCard hasPassword passwordBlockedReason={null} staffAllowed {...props} />
    </ConfirmationWindow>,
  );
  return userEvent.setup();
}

/**
 * The form data an action was called with first.
 *
 * @param action - The mocked action.
 * @returns The form data.
 */
function sentTo(action: typeof passwordAction): FormData {
  return defined(action.mock.calls[0], 'the first call')[1] as FormData;
}

describe('the password', () => {
  it('changes in a dialog, without asking to confirm first', async () => {
    const user = renderCard();
    // Dots to the eye, the word to a screen reader; nothing about its length.
    expect(screen.getByText('••••••••••••')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Set')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit Password' }));
    expect(push).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Current password'), 'adiutor-tests-old-password');
    await user.type(screen.getByLabelText('New password'), 'adiutor-tests-new-password');
    await user.type(screen.getByLabelText('Confirm new password'), 'adiutor-tests-new-password');
    await user.click(screen.getByRole('button', { name: 'Change password' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const sent = sentTo(passwordAction);
    expect(sent.get('currentPassword')).toBe('adiutor-tests-old-password');
    expect(sent.get('newPassword')).toBe('adiutor-tests-new-password');
    expect(sent.get('confirmation')).toBe('adiutor-tests-new-password');
    expect(sent.get('returnTo')).toBe('/account/security#sign-in');
  });

  it('says in the dialog why a change was refused', async () => {
    passwordAction.mockResolvedValue({ ok: false, message: 'That password is wrong.' });
    const user = renderCard();
    await user.click(screen.getByRole('button', { name: 'Edit Password' }));
    await user.type(screen.getByLabelText('Current password'), 'adiutor-tests-old-password');
    await user.type(screen.getByLabelText('New password'), 'adiutor-tests-new-password');
    await user.type(screen.getByLabelText('Confirm new password'), 'adiutor-tests-new-password');
    await user.click(screen.getByRole('button', { name: 'Change password' }));

    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent(
      'That password is wrong.',
    );
  });

  it('sends the user to confirm before the dialog for a first one opens', async () => {
    const user = renderCard({ hasPassword: false });
    expect(screen.getByText('Not set')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Set up Password' }));

    expect(push).toHaveBeenCalledWith(CONFIRM_URL);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sets a first one once the user confirmed, without asking for a current one', async () => {
    const user = renderCard({ hasPassword: false }, true);
    await user.click(screen.getByRole('button', { name: 'Set up Password' }));

    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Current password')).not.toBeInTheDocument();
    expect(screen.getByLabelText('New password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set password' })).toBeInTheDocument();
  });

  it('shows only the reason when a first one would take away the MFA the role requires', () => {
    renderCard({ hasPassword: false, passwordBlockedReason: REASON });

    expect(screen.getByText(REASON)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Password/ })).not.toBeInTheDocument();
  });

  it('still changes when only a first one would be refused', () => {
    renderCard({ passwordBlockedReason: REASON });

    expect(screen.queryByText(REASON)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Password' })).toBeInTheDocument();
  });
});

describe('sign-ins by staff', () => {
  it('says what they are, and asks before turning them off', async () => {
    const user = renderCard();
    expect(screen.getByText('On')).toBeInTheDocument();
    expect(screen.getByText(/sign in as you for up to 30 minutes/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Turn off Sign-ins by staff' }));
    expect(staffSignInAction).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog', { name: 'Turn off sign-ins by staff?' });
    await user.click(within(dialog).getByRole('button', { name: 'Turn off' }));

    await waitFor(() => expect(staffSignInAction).toHaveBeenCalledOnce());
    expect(sentTo(staffSignInAction).get('enabled')).toBe('no');
  });

  it('turn back on at once', async () => {
    const user = renderCard({ staffAllowed: false });
    expect(screen.getByText('Off')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Turn on Sign-ins by staff' }));

    await waitFor(() => expect(staffSignInAction).toHaveBeenCalledOnce());
    expect(sentTo(staffSignInAction).get('enabled')).toBe('yes');
  });
});

it('changes nothing while a staff member is signed in as the user', () => {
  render(
    <>
      <div>
        <SignedInAsMarker />
      </div>
      <SignInCard hasPassword passwordBlockedReason={null} staffAllowed />
    </>,
  );

  for (const button of screen.getAllByRole('button')) {
    expect(button).toBeDisabled();
  }
});
