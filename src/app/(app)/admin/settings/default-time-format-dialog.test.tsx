/**
 * @file Tests for the dialog that chooses the default time format: the saved
 * choice checked, what each choice means, saving one, and the page loading
 * afresh then.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import loadFresh from '@/components/ui/load-fresh';
import { defined } from '@/lib/defined';
import type { Locale } from '@/lib/i18n/locales';

import renderInLocale from '../../../../../tests/i18n/render';
import { saveDefaultTimeFormatAction } from './actions';
import DefaultTimeFormatDialog from './default-time-format-dialog';

vi.mock('./actions', () => ({ saveDefaultTimeFormatAction: vi.fn() }));
vi.mock('@/components/ui/load-fresh', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui/load-fresh')>()),
  default: vi.fn(),
}));

afterEach(() => {
  vi.mocked(saveDefaultTimeFormatAction).mockReset();
  vi.mocked(loadFresh).mockReset();
});

/**
 * Renders the row's button and opens its dialog.
 *
 * @param locale - The reader's language.
 * @param name - The button's name.
 * @returns The user clicking.
 */
async function openDialog(locale: Locale, name: string) {
  const user = userEvent.setup();
  renderInLocale(locale, <DefaultTimeFormatDialog saved="24h" />);
  await user.click(screen.getByRole('button', { name }));
  return user;
}

describe('DefaultTimeFormatDialog', () => {
  it('checks the saved format, and shows a time in each clock', async () => {
    await openDialog('en-US', 'Edit Default time format');

    expect(screen.getByRole('radio', { name: /^24-hour/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /^24-hour/ })).toHaveAccessibleDescription('14:05');
    expect(screen.getByRole('radio', { name: /^12-hour/ })).toHaveAccessibleDescription('2:05 PM');
    expect(screen.getByRole('radio', { name: /^Automatic/ })).toHaveAccessibleDescription(
      'By each person’s language: 12-hour in English (US), 24-hour in Dutch and Spanish.',
    );
  });

  it('shows the times as the reader’s language writes them', async () => {
    await openDialog('nl-NL', 'Standaardtijdnotatie bewerken');

    expect(screen.getByRole('radio', { name: /^12 uur/ })).toHaveAccessibleDescription('2:05 p.m.');
  });

  it('saves the choice, then loads the page afresh', async () => {
    vi.mocked(saveDefaultTimeFormatAction).mockResolvedValue({
      ok: true,
      message: 'Default time format saved.',
    });
    const user = await openDialog('en-US', 'Edit Default time format');

    await user.click(screen.getByRole('radio', { name: /^12-hour/ }));
    await user.click(screen.getByRole('button', { name: 'Save default time format' }));

    await waitFor(() => expect(loadFresh).toHaveBeenCalledTimes(1));
    expect(vi.mocked(loadFresh).mock.calls[0]?.[0]).toBe('/admin/settings#general-basics');
    const formData = defined(vi.mocked(saveDefaultTimeFormatAction).mock.calls[0], 'the call')[1];
    expect(formData.get('defaultTimeFormat')).toBe('12h');
  });
});
