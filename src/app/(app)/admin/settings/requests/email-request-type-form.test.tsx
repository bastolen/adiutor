/**
 * @file Tests for the form that chooses the type of requests raised by email.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import renderInLocale from '../../../../../../tests/i18n/render';
import { saveEmailRequestTypeAction } from './actions';
import EmailRequestTypeForm from './email-request-type-form';

vi.mock('./actions', () => ({ saveEmailRequestTypeAction: vi.fn() }));

/** The types that can be chosen. */
const TYPES = [
  { value: 'support', label: 'Support' },
  { value: 'bug', label: 'Bug' },
];

afterEach(() => {
  vi.mocked(saveEmailRequestTypeAction).mockReset();
});

describe('EmailRequestTypeForm', () => {
  it('shows the type chosen now', () => {
    render(<EmailRequestTypeForm type="bug" types={TYPES} />);

    expect(screen.getByRole('combobox', { name: 'Type' })).toHaveTextContent('Bug');
  });

  it('saves the type that was picked, and keeps showing it', async () => {
    vi.mocked(saveEmailRequestTypeAction).mockResolvedValue({ ok: true, message: 'Type saved.' });
    const user = userEvent.setup();
    render(<EmailRequestTypeForm type="support" types={TYPES} />);

    await user.click(screen.getByRole('combobox', { name: 'Type' }));
    await user.click(screen.getByRole('option', { name: 'Bug' }));
    await user.click(screen.getByRole('button', { name: 'Save type' }));

    await waitFor(() => expect(saveEmailRequestTypeAction).toHaveBeenCalledTimes(1));
    const formData = defined(vi.mocked(saveEmailRequestTypeAction).mock.calls[0], 'the call')[1];
    expect(formData.get('type')).toBe('bug');
    expect(await screen.findByText('Type saved.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Type' })).toHaveTextContent('Bug');
  });

  it('shows why a type was refused', async () => {
    vi.mocked(saveEmailRequestTypeAction).mockResolvedValue({
      ok: false,
      message: 'That type is no longer available.',
    });
    const user = userEvent.setup();
    render(<EmailRequestTypeForm type="support" types={TYPES} />);

    await user.click(screen.getByRole('button', { name: 'Save type' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('no longer available');
  });

  it.each([
    ['nl-NL', 'Type', 'Type opslaan'],
    ['es-ES', 'Tipo', 'Guardar tipo'],
  ] as const)('speaks %s', (locale, label, save) => {
    renderInLocale(locale, <EmailRequestTypeForm type="bug" types={TYPES} />);

    expect(screen.getByRole('combobox', { name: label })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: save })).toBeInTheDocument();
  });
});
