/**
 * @file Tests for `CopyField`: the value is shown whole, named by its label
 * and description, isn't part of a form, and Copy copies it.
 */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';

import renderInLocale from '../../../tests/i18n/render';
import CopyField from './copy-field';

const ADDRESS = 'https://adiutor.test/api/auth/callback/github';

it('shows the value under its name, and copies it', async () => {
  const user = userEvent.setup();
  renderInLocale(
    'en-US',
    <CopyField label="Callback address" value={ADDRESS} description="Enter this at GitHub." />,
  );

  const field = screen.getByRole('group', { name: 'Callback address' });
  expect(field).toHaveAccessibleDescription('Enter this at GitHub.');
  expect(within(field).getByText(ADDRESS)).toBeVisible();
  expect(within(field).queryByRole('textbox')).toBeNull();

  await user.click(within(field).getByRole('button', { name: 'Copy' }));
  expect(await navigator.clipboard.readText()).toBe(ADDRESS);
  expect(await within(field).findByText('Copied')).toBeVisible();
});
