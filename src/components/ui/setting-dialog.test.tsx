/**
 * @file Tests for a setting's Edit button and dialog: its names, closing
 * once saved, and keeping what was typed when refused.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { ActionResult } from '@/lib/action-result';

import SettingDialog from './setting-dialog';
import TextField from './text-field';

/**
 * Renders a setting's button, opens its dialog and types a name.
 *
 * @param result - What the action returns.
 * @returns The user, the action and the Edit button.
 */
async function typeName(result: ActionResult) {
  const user = userEvent.setup();
  const action = vi.fn().mockResolvedValue(result);
  render(
    <SettingDialog
      name="Staff name"
      description="Shown on every page."
      action={action}
      saveLabel="Save name"
    >
      <TextField label="Name" name="name" />
    </SettingDialog>,
  );
  const edit = screen.getByRole('button', { name: 'Edit Staff name' });
  await user.click(edit);
  await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Adiutor Tests');
  return { user, action, edit };
}

describe('SettingDialog', () => {
  it('opens a dialog named for the setting, with its explanation', async () => {
    const { edit } = await typeName({ ok: true });

    expect(edit).toHaveTextContent(/^Edit$/);
    expect(screen.getByRole('dialog', { name: 'Staff name' })).toHaveAccessibleDescription(
      'Shown on every page.',
    );
  });

  it('closes once it’s saved, and returns focus to the button', async () => {
    const { user, action, edit } = await typeName({ ok: true });
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(action).toHaveBeenCalledTimes(1);
    expect(edit).toHaveFocus();
  });

  it('stays open when it’s refused, with the reason and what was typed', async () => {
    const { user } = await typeName({ ok: false, message: 'That name is taken.' });
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('That name is taken.');
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Adiutor Tests');
  });
});
