/**
 * @file Tests for the dialog that renews an app's client secret: it shows
 * the new one once, and says so once, and is turned off while signed in as
 * someone.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { SignedInAsMarker } from '@/components/ui/signed-in-as';
import { Toaster } from '@/components/ui/toast';
import translator from '@/lib/i18n/translator';

import { renewAppSecretAction } from './actions';
import RenewSecretDialog from './renew-secret-dialog';

vi.mock('./actions', () => ({ renewAppSecretAction: vi.fn() }));

it('shows the new secret once, and says it’s renewed once', async () => {
  const t = translator('en-US', 'apps.renew');
  vi.mocked(renewAppSecretAction).mockResolvedValue({
    ok: true,
    message: t('renewed'),
    data: { secret: 'ads_c2VjcmV0LXNlY3JldC1zZWNyZXQ' },
  });
  const user = userEvent.setup();
  render(
    <>
      <Toaster />
      <RenewSecretDialog company={null} id="app-1" />
    </>,
  );
  await user.click(screen.getByRole('button', { name: t('button') }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('confirm') }));
  expect(await screen.findByRole('textbox', { name: 'Client secret' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(await screen.findByText(t('renewed'))).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: t('button') }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getAllByText(t('renewed'))).toHaveLength(1);
});

it('is turned off while a staff member is signed in as the user', () => {
  render(
    <>
      <div>
        <SignedInAsMarker />
      </div>
      <RenewSecretDialog company="adiutor-tests" id="app-1" />
    </>,
  );
  expect(screen.getByRole('button', { name: 'Renew secret' })).toBeDisabled();
});
