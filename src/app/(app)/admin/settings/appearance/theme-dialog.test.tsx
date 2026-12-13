/**
 * @file Tests for the light and dark mode dialog: the saved choice checked,
 * each choice saying what it means, and saving the one chosen.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import { saveForcedThemeAction } from './actions';
import ThemeDialog from './theme-dialog';

vi.mock('./actions', () => ({
  default: vi.fn(),
  saveForcedThemeAction: vi.fn(),
  uploadBrandImageAction: vi.fn(),
  removeBrandImageAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(saveForcedThemeAction).mockReset();
});

/**
 * Renders the row's button and opens its dialog.
 *
 * @param saved - The mode every page is kept in, or `null` for both.
 * @returns The user clicking.
 */
async function openDialog(saved: 'light' | 'dark' | null) {
  const user = userEvent.setup();
  render(<ThemeDialog saved={saved} />);
  await user.click(screen.getByRole('button', { name: 'Edit Light and dark mode' }));
  return user;
}

describe('ThemeDialog', () => {
  it('checks both modes while nothing is kept, each choice saying what it means', async () => {
    await openDialog(null);

    expect(screen.getByRole('group', { name: 'Show pages in' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Light and dark mode/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /^Light mode only/ })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: /^Dark mode only/ })).not.toBeChecked();
    expect(
      screen.getByText(
        'Every page is dark, whatever the device prefers, and there’s nothing to choose.',
      ),
    ).toBeInTheDocument();
  });

  it('checks the mode every page is kept in', async () => {
    await openDialog('dark');

    expect(screen.getByRole('radio', { name: /^Dark mode only/ })).toBeChecked();
  });

  it('saves the choice and closes', async () => {
    vi.mocked(saveForcedThemeAction).mockResolvedValue({
      ok: true,
      message: 'Light and dark mode saved.',
    });
    const user = await openDialog(null);

    await user.click(screen.getByRole('radio', { name: /^Light mode only/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(saveForcedThemeAction).toHaveBeenCalledTimes(1));
    const formData = defined(vi.mocked(saveForcedThemeAction).mock.calls[0], 'the call')[1];
    expect(formData.get('theme')).toBe('light');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
