/**
 * @file Tests for the View button of a setting the environment chooses.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';

import SettingView from './setting-view';

it('shows what was chosen in a dialog, and gives focus back to its button', async () => {
  const user = userEvent.setup();
  render(
    <SettingView name="Mail server" description="Chosen elsewhere.">
      <p>smtp.adiutor.test</p>
    </SettingView>,
  );
  expect(screen.queryByText('smtp.adiutor.test')).not.toBeInTheDocument();

  const view = screen.getByRole('button', { name: 'View Mail server' });
  expect(view).toHaveTextContent('View');
  await user.click(view);
  const dialog = screen.getByRole('dialog', { name: 'Mail server' });
  expect(dialog).toHaveAccessibleDescription('Chosen elsewhere.');
  expect(dialog).toHaveTextContent('smtp.adiutor.test');

  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(view).toHaveFocus();
});

it('takes a title of its own, while the button keeps the setting’s name', async () => {
  const user = userEvent.setup();
  render(
    <SettingView name="GitHub" title="Sign in with GitHub" description="Chosen elsewhere.">
      <p>The client ID</p>
    </SettingView>,
  );

  await user.click(screen.getByRole('button', { name: 'View GitHub' }));
  expect(screen.getByRole('dialog', { name: 'Sign in with GitHub' })).toBeInTheDocument();
});
