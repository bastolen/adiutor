/**
 * @file Tests for the setup's first form: the first Admin's account.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import AccountForm from './account-form';

/** Mocked server action, and the browser's zone. */
const { setupAction, useBrowserTimeZone } = vi.hoisted(() => ({
  setupAction: vi.fn(),
  useBrowserTimeZone: vi.fn<() => string | null>(),
}));

vi.mock('./actions', () => ({ default: setupAction }));
vi.mock('@/lib/i18n/use-browser-time-zone', () => ({ default: useBrowserTimeZone }));

/**
 * Fills in the form with test data and submits it.
 */
function submitForm() {
  fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Setup Admin' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'setup@adiutor.test' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'setup-password-1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
}

describe('AccountForm', () => {
  beforeEach(() => {
    setupAction.mockReset();
    useBrowserTimeZone.mockReset().mockReturnValue('Europe/Amsterdam');
  });

  it('submits the first Admin, with the browser’s time zone', async () => {
    setupAction.mockResolvedValue({ ok: false, message: 'Not now.' });
    render(<AccountForm />);
    submitForm();

    await waitFor(() => expect(setupAction).toHaveBeenCalledTimes(1));
    expect(
      Object.fromEntries(defined(setupAction.mock.calls[0], 'the first call')[1] as FormData),
    ).toEqual({
      name: 'Setup Admin',
      email: 'setup@adiutor.test',
      password: 'setup-password-1',
      timeZone: 'Europe/Amsterdam',
    });
  });

  it('sends no zone when the browser reports none it accepts', async () => {
    useBrowserTimeZone.mockReturnValue(null);
    setupAction.mockResolvedValue({ ok: false, message: 'Not now.' });
    render(<AccountForm />);
    submitForm();

    await waitFor(() => expect(setupAction).toHaveBeenCalledTimes(1));
    const formData = defined(setupAction.mock.calls[0], 'the first call')[1] as FormData;
    expect(formData.get('timeZone')).toBe('');
  });

  it('shows why it failed and keeps the form', async () => {
    setupAction.mockResolvedValue({ ok: false, message: 'Enter a valid email address.' });
    render(<AccountForm />);
    submitForm();

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid email address.');
    expect(screen.getByLabelText('Your name')).toHaveValue('Setup Admin');
  });

  it('makes place for the way to sign in when someone else was first', async () => {
    setupAction.mockResolvedValue({ ok: true, data: { taken: true } });
    render(<AccountForm />);
    submitForm();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This installation has just been set up. If that was you, sign in.',
    );
    expect(screen.getByRole('alert')).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute('href', '/auth');
    expect(screen.queryByRole('button', { name: 'Create account' })).not.toBeInTheDocument();
  });
});
