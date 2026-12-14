/**
 * @file Tests for the dialog that renews a webhook's signing secret: it
 * shows the new one once, and says so once.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { Toaster } from '@/components/ui/toast';
import translator from '@/lib/i18n/translator';

import { renewWebhookSecretAction } from '../actions';
import RenewSecretDialog from './renew-secret-dialog';

vi.mock('../actions', () => ({ renewWebhookSecretAction: vi.fn() }));

it('shows the new secret once, and says it’s renewed once', async () => {
  const t = translator('en-US', 'admin.settings.webhooks.renew');
  vi.mocked(renewWebhookSecretAction).mockResolvedValue({
    ok: true,
    message: t('renewed'),
    data: { secret: 'whsec_c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LTAx' },
  });
  const user = userEvent.setup();
  render(
    <>
      <Toaster />
      <RenewSecretDialog id="webhook-1" />
    </>,
  );
  await user.click(screen.getByRole('button', { name: t('button') }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('confirm') }));
  expect(await screen.findByRole('textbox', { name: 'Signing secret' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(await screen.findByText(t('renewed'))).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: t('button') }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getAllByText(t('renewed'))).toHaveLength(1);
});
