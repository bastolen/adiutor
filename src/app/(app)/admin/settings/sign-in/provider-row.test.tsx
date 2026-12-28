/**
 * @file Tests for a provider's row on Settings' General tab: what it says
 * while its sign-in is off, on, chosen by the environment or left with a
 * secret that can't be read, what its dialog starts from and sends (never a
 * saved secret), and when Turn off is offered, what it warns about and when
 * it can't be pressed.
 */
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import { defined } from '@/lib/defined';
import type { SignInProviderSettings } from '@/server/auth/provider-settings';

import renderInLocale from '../../../../../../tests/i18n/render';
import { saveSignInProviderAction, turnOffSignInProviderAction } from './actions';
import ProviderRow from './provider-row';

/** Where the mocked router was sent. */
const { push } = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock('next/navigation', () => ({
  /**
   * Mocked router.
   *
   * @returns A router that notes where it's sent.
   */
  useRouter: () => ({ push, refresh: vi.fn() }),
}));

vi.mock('./actions', () => ({
  saveSignInProviderAction: vi.fn(),
  turnOffSignInProviderAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(saveSignInProviderAction).mockReset();
  vi.mocked(turnOffSignInProviderAction).mockReset();
  push.mockReset();
});

/** GitHub's callback address, as the page gets it. */
const CALLBACK = 'https://adiutor.test/api/auth/callback/github';

/** GitHub while its sign-in is off. */
const OFF: SignInProviderSettings = {
  provider: 'github',
  source: 'settings',
  clientId: null,
  directory: null,
  callbackUrl: CALLBACK,
  secretUnreadable: false,
  losingMfa: 0,
  keepsOwnMfa: false,
};

/** GitHub set up in Settings. */
const ON: SignInProviderSettings = { ...OFF, clientId: 'adiutor-tests-client' };

describe('ProviderRow', () => {
  it('sets a provider up from its callback address, a client ID and a secret', async () => {
    vi.mocked(saveSignInProviderAction).mockResolvedValue({ ok: true, message: 'Saved.' });
    const user = userEvent.setup();
    renderInLocale('en-US', <ProviderRow settings={OFF} />);
    expect(screen.getByText('GitHub')).toBeVisible();
    expect(screen.getByText('Off')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Turn off GitHub' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Set up GitHub' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Sign in with GitHub' }));
    const callback = dialog.getByRole('group', { name: 'Callback address' });
    expect(callback).toHaveTextContent(CALLBACK);
    expect(callback).toHaveAccessibleDescription(
      'Enter this at GitHub as the authorization callback URL.',
    );
    expect(dialog.getByRole('link', { name: /^Read the guide/ })).toHaveAttribute(
      'href',
      'https://docs.adiutor.dev/self-hosting/sign-in-providers/',
    );
    const secret = dialog.getByLabelText('Client secret');
    expect(secret).toBeRequired();
    expect(secret).toHaveAttribute('type', 'password');

    await user.type(dialog.getByRole('textbox', { name: 'Client ID' }), 'adiutor-tests-client');
    await user.type(secret, 'a-secret');
    await user.click(dialog.getByRole('button', { name: 'Save and turn on' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const formData = defined(vi.mocked(saveSignInProviderAction).mock.calls[0], 'the call')[1];
    expect(Object.fromEntries(formData)).toEqual({
      provider: 'github',
      clientId: 'adiutor-tests-client',
      clientSecret: 'a-secret',
    });
  });

  it('stays open when the provider refuses, with the reason and what was typed', async () => {
    vi.mocked(saveSignInProviderAction).mockResolvedValue({
      ok: false,
      message: 'GitHub didn’t accept them.',
    });
    const user = userEvent.setup();
    renderInLocale('en-US', <ProviderRow settings={OFF} />);
    await user.click(screen.getByRole('button', { name: 'Set up GitHub' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByRole('textbox', { name: 'Client ID' }), 'adiutor-tests-client');
    await user.type(dialog.getByLabelText('Client secret'), 'a-secret');
    await user.click(dialog.getByRole('button', { name: 'Save and turn on' }));

    expect(await dialog.findByRole('alert')).toHaveTextContent('GitHub didn’t accept them.');
    expect(dialog.getByRole('textbox', { name: 'Client ID' })).toHaveValue('adiutor-tests-client');
    expect(dialog.getByLabelText('Client secret')).toHaveValue('a-secret');
  });

  it('starts from the saved client ID, and keeps the secret while its field is empty', async () => {
    const user = userEvent.setup();
    renderInLocale('en-US', <ProviderRow settings={ON} />);
    expect(screen.getByText('On')).toBeVisible();
    expect(screen.getByText('Client ID adiutor-tests-client')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Edit GitHub' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Sign in with GitHub' }));
    expect(dialog.getByRole('textbox', { name: 'Client ID' })).toHaveValue('adiutor-tests-client');
    const secret = dialog.getByLabelText('Client secret');
    expect(secret).toHaveValue('');
    expect(secret).not.toBeRequired();
    expect(secret).toHaveAccessibleDescription(
      'A client secret is saved. Leave this empty to keep it while the client ID stays the same.',
    );
    expect(dialog.getByRole('button', { name: 'Test and save' })).toBeEnabled();
  });

  it('asks for the secret again when the saved one can’t be read', async () => {
    const user = userEvent.setup();
    renderInLocale('en-US', <ProviderRow settings={{ ...ON, secretUnreadable: true }} />);
    expect(screen.queryByText('On')).toBeNull();
    expect(screen.getByText('Needs its secret')).toBeVisible();
    expect(screen.getByText(/so nobody can sign in with GitHub\. Enter it again\.$/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Edit GitHub' }));
    expect(screen.getByLabelText('Client secret')).toBeRequired();
  });

  it.each([
    [0, /no longer counts as anyone’s second step\. Connected accounts are kept\./],
    [1, /second step\. 1 person has no other second step while their role requires one/],
    [3, /second step\. 3 people have no other second step while their role requires one/],
  ])(
    'turns a provider off after a question that says %i lose their second step',
    async (losingMfa, warning) => {
      vi.mocked(turnOffSignInProviderAction).mockResolvedValue({ ok: true, message: 'Off.' });
      const user = userEvent.setup();
      renderInLocale('en-US', <ProviderRow settings={{ ...ON, losingMfa }} />);

      await user.click(screen.getByRole('button', { name: 'Turn off GitHub' }));
      expect(turnOffSignInProviderAction).not.toHaveBeenCalled();
      const question = screen.getByRole('alertdialog', { name: 'Turn off sign-in with GitHub?' });
      expect(question).toHaveAccessibleDescription(warning);
      await user.click(within(question).getByRole('button', { name: 'Turn off GitHub' }));
      await waitFor(() => expect(turnOffSignInProviderAction).toHaveBeenCalledOnce());
      const formData = defined(vi.mocked(turnOffSignInProviderAction).mock.calls[0], 'the call')[1];
      expect(formData.get('provider')).toBe('github');
    },
  );

  it('says nothing of a second step when Google, which proves none, is turned off', async () => {
    const user = userEvent.setup();
    renderInLocale('en-US', <ProviderRow settings={{ ...ON, provider: 'google' }} />);

    await user.click(screen.getByRole('button', { name: 'Turn off Google' }));
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(
      'Nobody can sign in with Google until it’s set up again: people use their password, a passkey or a link by email. Connected accounts are kept. Every staff Admin is told.',
    );
  });

  it('can’t be turned off by a staff Admin whose own second step it is, and says why', async () => {
    const user = userEvent.setup();
    renderInLocale('en-US', <ProviderRow settings={{ ...ON, losingMfa: 1, keepsOwnMfa: true }} />);

    const turnOff = screen.getByRole('button', { name: 'Turn off GitHub' });
    expect(turnOff).toHaveAttribute('aria-disabled', 'true');
    expect(turnOff).toHaveAccessibleDescription(
      'GitHub is your only second step, which your role requires. Set up a passkey or an authenticator app before you turn it off.',
    );
    await user.click(turnOff);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each(['Edit GitHub', 'Turn off GitHub'])(
    'sends the staff Admin to confirm before anything opens for “%s”, when that’s needed',
    async (name) => {
      const user = userEvent.setup();
      renderInLocale(
        'en-US',
        <RecentConfirmationProvider
          required
          confirmedUntil={null}
          serverTime={Date.now()}
          returnTo="/admin/settings"
        >
          <ProviderRow settings={ON} />
        </RecentConfirmationProvider>,
      );

      await user.click(screen.getByRole('button', { name }));
      expect(push).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining(encodeURIComponent('/admin/settings')),
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByRole('alertdialog')).toBeNull();
    },
  );

  it('only shows what the environment chose, with the callback address', async () => {
    const user = userEvent.setup();
    renderInLocale(
      'en-US',
      <ProviderRow
        settings={{
          ...ON,
          provider: 'google',
          source: 'environment',
          callbackUrl: 'https://adiutor.test/api/auth/callback/google',
        }}
      />,
    );
    const reason =
      "Chosen in the server's environment (GOOGLE_CLIENT_ID), so it can't be changed here.";
    expect(screen.getByText('On')).toBeVisible();
    expect(screen.getByText(reason)).toBeVisible();
    expect(screen.getAllByRole('button')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'View Google' }));
    const dialog = screen.getByRole('dialog', { name: 'Sign in with Google' });
    expect(dialog).toHaveAccessibleDescription(reason);
    expect(within(dialog).getByText('https://adiutor.test/api/auth/callback/google')).toBeVisible();
    expect(within(dialog).getByText('adiutor-tests-client')).toBeVisible();
    expect(within(dialog).queryByRole('textbox')).toBeNull();
  });

  it('asks for Microsoft’s directory and who can sign in, starting from what’s saved', async () => {
    const user = userEvent.setup();
    vi.mocked(saveSignInProviderAction).mockResolvedValue({ ok: true, message: 'Saved.' });
    const id = '00000000-aaaa-4bbb-8ccc-000000000001';
    renderInLocale(
      'en-US',
      <ProviderRow settings={{ ...ON, provider: 'microsoft', directory: { id, only: true } }} />,
    );

    await user.click(screen.getByRole('button', { name: 'Edit Microsoft' }));
    const dialog = screen.getByRole('dialog', { name: 'Sign in with Microsoft' });
    expect(within(dialog).getByRole('textbox', { name: /Directory \(tenant\) ID/ })).toHaveValue(
      id,
    );
    const group = within(dialog).getByRole('group', { name: 'Who can sign in' });
    expect(
      within(group).getByRole('radio', { name: 'Only accounts in this directory' }),
    ).toBeChecked();

    await user.click(within(group).getByRole('radio', { name: 'Anyone with a Microsoft account' }));
    await user.click(within(dialog).getByRole('button', { name: 'Test and save' }));

    await waitFor(() => expect(saveSignInProviderAction).toHaveBeenCalledOnce());
    const sent = vi.mocked(saveSignInProviderAction).mock.calls[0]?.[1];
    expect([sent?.get('directoryId'), sent?.get('accounts')]).toEqual([id, 'any']);
  });

  it('asks for no directory at a provider without them', async () => {
    const user = userEvent.setup();
    renderInLocale('en-US', <ProviderRow settings={OFF} />);

    await user.click(screen.getByRole('button', { name: 'Set up GitHub' }));

    expect(screen.queryByRole('textbox', { name: /Directory/ })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Who can sign in' })).toBeNull();
  });

  it.each([
    [null, 'Anyone with a Microsoft account'],
    [{ id: '00000000-aaaa-4bbb-8ccc-000000000001', only: true }, 'Only accounts in this directory'],
  ])('says who the environment lets in with Microsoft (%j)', async (directory, who) => {
    const user = userEvent.setup();
    renderInLocale(
      'en-US',
      <ProviderRow settings={{ ...ON, provider: 'microsoft', source: 'environment', directory }} />,
    );

    await user.click(screen.getByRole('button', { name: 'View Microsoft' }));

    expect(screen.getByText(who)).toBeVisible();
    expect(screen.queryAllByText('Directory (tenant) ID')).toHaveLength(directory ? 1 : 0);
  });
});
