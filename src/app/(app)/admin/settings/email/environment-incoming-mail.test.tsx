/**
 * @file Tests for what the Incoming mail card shows while the server's
 * environment chooses the mailbox: its settings without a password, or that
 * its address can't be read.
 */
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import renderInLocale from '../../../../../../tests/i18n/render';
import EnvironmentIncomingMail from './environment-incoming-mail';

describe('EnvironmentIncomingMail', () => {
  it('shows the mailbox IMAP_URL names and the reply address, never a password', () => {
    renderInLocale(
      'en-US',
      <EnvironmentIncomingMail
        view={{
          host: 'imap.adiutor.test',
          port: 993,
          security: 'tls',
          username: 'replies@adiutor.test',
          hasPassword: true,
          replyAddress: 'support@adiutor.test',
        }}
      />,
    );

    expect(
      screen.getByText(
        "Chosen in the server's environment (IMAP_URL), so it can't be changed here.",
      ),
    ).toBeVisible();
    expect(screen.getByText('imap.adiutor.test')).toBeVisible();
    expect(screen.getByText('993')).toBeVisible();
    expect(screen.getByText('TLS')).toBeVisible();
    expect(screen.getByText('replies@adiutor.test')).toBeVisible();
    expect(screen.getByText('support@adiutor.test')).toBeVisible();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('says so when the environment’s address can’t be read', () => {
    renderInLocale('en-US', <EnvironmentIncomingMail view={null} />);

    expect(
      screen.getByText(
        'The server’s environment chooses the mailbox, but its address can’t be read.',
      ),
    ).toBeVisible();
  });
});
