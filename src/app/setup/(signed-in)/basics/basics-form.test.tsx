/**
 * @file Tests for the setup's Basics form: what it sends, that it leaves with
 * a full page load, and what stays when saving is refused.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Toaster } from '@/components/ui/toast';
import { defined } from '@/lib/defined';

import BasicsForm from './basics-form';

/** Mocked server action and page load. */
const { saveBasicsAction, loadFresh } = vi.hoisted(() => ({
  saveBasicsAction: vi.fn(),
  loadFresh: vi.fn(),
}));

vi.mock('./actions', () => ({ default: saveBasicsAction }));
vi.mock('@/components/ui/load-fresh', () => ({ default: loadFresh }));

/**
 * The form as a new installation has it.
 *
 * @param props - Props that differ.
 * @returns The form.
 */
function form(props: Partial<ComponentProps<typeof BasicsForm>> = {}) {
  return (
    <BasicsForm
      name="Adiutor"
      defaultLocale="en-US"
      offered={['en-US', 'nl-NL', 'es-ES']}
      timeZone="Europe/Amsterdam"
      timeZones={[{ value: 'Europe/Amsterdam', label: 'Amsterdam (UTC+01:00)', region: 'Europe' }]}
      timeZoneFromBrowser
      timeFormat="24h"
      {...props}
    />
  );
}

/**
 * Renders the form.
 *
 * @param timeZoneFromBrowser - Whether the zone came from the Admin's browser.
 * @returns What `render` returns.
 */
function renderForm(timeZoneFromBrowser = true) {
  return render(form({ timeZoneFromBrowser }));
}

/**
 * Reads the fields the form sent.
 *
 * @returns The form data of the first call.
 */
function sent(): FormData {
  return defined(saveBasicsAction.mock.calls[0], 'the first call')[1] as FormData;
}

describe('BasicsForm', () => {
  beforeEach(() => {
    saveBasicsAction.mockReset();
    loadFresh.mockReset();
  });

  it('sends every field, then loads the page it’s given afresh and stays busy', async () => {
    saveBasicsAction.mockResolvedValue({ ok: true, data: '/setup/email' });
    const user = userEvent.setup();
    renderForm();

    const name = screen.getByLabelText('Name shown to users');
    await user.clear(name);
    await user.type(name, 'Adiutor Tests');
    await user.click(screen.getByRole('checkbox', { name: 'Español' }));
    await user.click(screen.getByRole('radio', { name: /12-hour/ }));
    await user.click(screen.getByRole('button', { name: 'Save and continue' }));

    await waitFor(() => expect(loadFresh).toHaveBeenCalledExactlyOnceWith('/setup/email'));
    expect(sent().get('name')).toBe('Adiutor Tests');
    expect(sent().get('defaultLocale')).toBe('en-US');
    expect(sent().getAll('offered')).toEqual(['nl-NL']);
    expect(sent().get('defaultTimeZone')).toBe('Europe/Amsterdam');
    expect(sent().get('defaultTimeFormat')).toBe('12h');
    expect(screen.getByRole('button', { name: 'Save and continue' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('says on the next page that it was saved', async () => {
    saveBasicsAction.mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    const { unmount } = renderForm();

    await user.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(loadFresh).toHaveBeenCalled());
    unmount();
    render(<Toaster />);

    expect(await screen.findByText('Basics saved.')).toBeInTheDocument();
  });

  it('shows what changed elsewhere while the page was kept alive', async () => {
    const user = userEvent.setup();
    const { rerender } = renderForm();
    await user.click(screen.getByRole('checkbox', { name: 'Nederlands' }));

    // The same settings again keep what was filled in.
    rerender(form());
    expect(screen.getByRole('checkbox', { name: 'Nederlands' })).not.toBeChecked();

    rerender(form({ offered: ['en-US', 'nl-NL'] }));
    expect(screen.getByRole('checkbox', { name: 'Nederlands' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Español' })).not.toBeChecked();
  });

  it('says why it was refused, and keeps what was filled in', async () => {
    saveBasicsAction.mockResolvedValue({ ok: false, message: 'Enter a name.' });
    const user = userEvent.setup();
    renderForm();

    const name = screen.getByLabelText('Name shown to users');
    await user.clear(name);
    await user.type(name, 'Adiutor Tests');
    await user.click(screen.getByRole('button', { name: 'Save and continue' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a name.');
    expect(name).toHaveValue('Adiutor Tests');
    expect(loadFresh).not.toHaveBeenCalled();
  });

  it('says the time zone came from the browser only when it did', () => {
    renderForm(false);

    expect(screen.queryByText(/Taken from your browser/)).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Default time zone' })).toHaveAccessibleDescription(
      "Used until each person's browser sets their own.",
    );
  });

  it('goes back to the step before', () => {
    renderForm();

    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/setup/security');
    expect(screen.getByText(/Taken from your browser/)).toBeInTheDocument();
  });
});
