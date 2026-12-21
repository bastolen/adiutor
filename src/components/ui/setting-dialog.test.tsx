/**
 * @file Tests for a setting's Edit button and dialog: its names, closing
 * once saved, keeping what was typed when refused, and loading a page
 * afresh in this tab only for a setting every page must show.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { ActionResult } from '@/lib/action-result';

import SettingDialog from './setting-dialog';
import TextField from './text-field';

/** The mocked fresh page load, which jsdom can't do. */
const { loadFresh } = vi.hoisted(() => ({ loadFresh: vi.fn() }));

vi.mock('./load-fresh', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./load-fresh')>()),
  default: loadFresh,
}));

/**
 * Renders a setting's button, opens its dialog and types a name.
 *
 * @param result - What the action returns.
 * @param loadOnSuccess - The page to load afresh once it's saved, if any.
 * @returns The user, the action and the Edit button.
 */
async function typeName(result: ActionResult, loadOnSuccess?: string) {
  const user = userEvent.setup();
  const action = vi.fn().mockResolvedValue(result);
  render(
    <SettingDialog
      name="Staff name"
      description="Shown on every page."
      action={action}
      saveLabel="Save name"
      loadOnSuccess={loadOnSuccess}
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

  it('takes a title of its own, while the button keeps the setting’s name', async () => {
    const user = userEvent.setup();
    render(
      <SettingDialog
        name="GitHub"
        title="Sign in with GitHub"
        description="Register an app first."
        action={vi.fn()}
        saveLabel="Save"
      >
        <TextField label="Client ID" name="clientId" />
      </SettingDialog>,
    );

    await user.click(screen.getByRole('button', { name: 'Edit GitHub' }));
    expect(screen.getByRole('dialog', { name: 'Sign in with GitHub' })).toBeInTheDocument();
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

  it('loads the page afresh in this tab only, staying open and busy until it goes', async () => {
    const { user } = await typeName({ ok: true }, '/account/preferences?language=saved');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    await waitFor(() =>
      expect(loadFresh).toHaveBeenCalledExactlyOnceWith('/account/preferences?language=saved', {
        everyTab: false,
      }),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save name' })).toHaveAttribute('aria-busy', 'true');
  });

  it('doesn’t load the page when it’s refused', async () => {
    loadFresh.mockClear();
    const { user } = await typeName({ ok: false, message: 'No.' }, '/account/preferences');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No.');
    expect(loadFresh).not.toHaveBeenCalled();
  });
});
