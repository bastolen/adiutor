/**
 * @file Tests for the account's language dialog. How the page loads afresh is
 * `loadFresh`'s own concern (`load-fresh.test.ts`), so it's mocked here.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SignedInAsMarker } from '@/components/ui/signed-in-as';

import renderInLocale from '../../../../../tests/i18n/render';
import { LANGUAGE_SAVED_PATH } from '../account-sections';
import { saveLanguageAction } from '../actions';
import LanguageDialog from './language-dialog';

/** The full page load, mocked. */
const { loadFresh } = vi.hoisted(() => ({ loadFresh: vi.fn() }));

vi.mock('../actions', () => ({ saveLanguageAction: vi.fn() }));
vi.mock('@/components/ui/load-fresh', () => ({ default: loadFresh }));

afterEach(() => {
  loadFresh.mockClear();
  vi.mocked(saveLanguageAction).mockReset();
});

describe('LanguageDialog', () => {
  it('turns the button off while a staff member is signed in as the user', () => {
    renderInLocale(
      'en-US',
      <>
        <LanguageDialog choice="en-US" defaultLocale="en-US" />
        <SignedInAsMarker />
      </>,
    );

    expect(screen.getByRole('button', { name: 'Edit Language' })).toHaveAttribute('disabled');
  });

  it('shows the saved language, Default first and each language named in itself', async () => {
    const user = userEvent.setup();
    renderInLocale('nl-NL', <LanguageDialog choice="nl-NL" defaultLocale="en-US" />);

    await user.click(screen.getByRole('button', { name: 'Taal bewerken' }));
    const select = screen.getByRole('combobox', { name: 'Taal' });
    expect(select).toHaveTextContent('Nederlands');
    await user.click(select);
    const options = screen.getAllByRole('option');
    expect(options[0]).toHaveAccessibleName('Standaard Volgt de standaardtaal, nu English (US).');
    expect(screen.getByRole('option', { name: 'English (US)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Español' })).toBeInTheDocument();
  });

  it('starts on Default for an account that follows Adiutor’s default language', async () => {
    const user = userEvent.setup();
    renderInLocale('en-US', <LanguageDialog choice="default" defaultLocale="es-ES" />);

    await user.click(screen.getByRole('button', { name: 'Edit Language' }));

    expect(screen.getByRole('combobox', { name: 'Language' })).toHaveTextContent('Default');
  });

  it('sends Default as the choice when it is picked', async () => {
    vi.mocked(saveLanguageAction).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderInLocale('en-US', <LanguageDialog choice="nl-NL" defaultLocale="en-US" />);

    await user.click(screen.getByRole('button', { name: 'Edit Language' }));
    await user.click(screen.getByRole('combobox', { name: 'Language' }));
    await user.click(screen.getByRole('option', { name: /^Default/ }));
    await user.click(screen.getByRole('button', { name: 'Save language' }));

    await waitFor(() => expect(saveLanguageAction).toHaveBeenCalledOnce());
    expect(vi.mocked(saveLanguageAction).mock.calls[0]?.[1].get('locale')).toBe('default');
  });

  it('loads the page afresh once the language is saved, staying open and busy', async () => {
    vi.mocked(saveLanguageAction).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderInLocale('es-ES', <LanguageDialog choice="es-ES" defaultLocale="en-US" />);

    await user.click(screen.getByRole('button', { name: 'Editar Idioma' }));
    await user.click(screen.getByRole('button', { name: 'Guardar idioma' }));

    // `loadFresh` reloads in place when the page is at that address already.
    await waitFor(() =>
      expect(loadFresh).toHaveBeenCalledExactlyOnceWith(LANGUAGE_SAVED_PATH, { everyTab: false }),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('shows why saving failed, stays open and loads nothing', async () => {
    vi.mocked(saveLanguageAction).mockResolvedValue({
      ok: false,
      message: 'Choose one of the languages.',
    });
    const user = userEvent.setup();
    renderInLocale('en-US', <LanguageDialog choice="default" defaultLocale="en-US" />);

    await user.click(screen.getByRole('button', { name: 'Edit Language' }));
    await user.click(screen.getByRole('button', { name: 'Save language' }));

    expect(await screen.findByText('Choose one of the languages.')).toBeInTheDocument();
    expect(loadFresh).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save language' })).toBeEnabled();
  });

  it('starts on the saved language again after the dialog was cancelled', async () => {
    const user = userEvent.setup();
    renderInLocale('en-US', <LanguageDialog choice="nl-NL" defaultLocale="en-US" />);

    await user.click(screen.getByRole('button', { name: 'Edit Language' }));
    await user.click(screen.getByRole('combobox', { name: 'Language' }));
    await user.click(screen.getByRole('option', { name: /^Default/ }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit Language' }));

    expect(screen.getByRole('combobox', { name: 'Language' })).toHaveTextContent('Nederlands');
  });
});
