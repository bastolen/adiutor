/**
 * @file Tests for the form of logged time's settings on the Requests tab of Settings.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import { setHoursSettingsAction } from './actions';
import HoursSettingsForm from './hours-settings-form';

vi.mock('./actions', () => ({ setHoursSettingsAction: vi.fn() }));

afterEach(() => {
  vi.mocked(setHoursSettingsAction).mockReset();
});

/**
 * The fields the action was sent last.
 *
 * @returns The form's fields.
 */
const sent = () =>
  Object.fromEntries(
    defined(vi.mocked(setHoursSettingsAction).mock.calls.at(-1), 'the last call')[1],
  );

describe('HoursSettingsForm', () => {
  it('shows whether time is logged and what it is rounded up to', () => {
    render(<HoursSettingsForm enabled rounding={15} />);

    expect(screen.getByRole('checkbox', { name: 'Log time on requests' })).toBeChecked();
    expect(screen.getByRole('combobox', { name: 'Round time up to' })).toHaveTextContent(
      '15 minutes',
    );
  });

  it('shows the checkbox unticked and the minute as no rounding when time is off', () => {
    render(<HoursSettingsForm enabled={false} rounding={1} />);

    expect(screen.getByRole('checkbox', { name: 'Log time on requests' })).not.toBeChecked();
    expect(screen.getByRole('combobox', { name: 'Round time up to' })).toHaveTextContent(
      'The minute (no rounding)',
    );
  });

  it('sends the checkbox and the rounding', async () => {
    vi.mocked(setHoursSettingsAction).mockResolvedValue({ ok: true, message: 'Saved.' });
    const user = userEvent.setup();
    render(<HoursSettingsForm enabled={false} rounding={15} />);

    await user.click(screen.getByRole('checkbox', { name: 'Log time on requests' }));
    await user.click(screen.getByRole('combobox', { name: 'Round time up to' }));
    await user.click(screen.getByRole('option', { name: '30 minutes' }));
    await user.click(screen.getByRole('button', { name: 'Save time settings' }));

    await waitFor(() => expect(setHoursSettingsAction).toHaveBeenCalledOnce());
    expect(sent()).toEqual({ enabled: 'yes', rounding: '30' });
  });

  it('sends no checkbox when time is turned off', async () => {
    vi.mocked(setHoursSettingsAction).mockResolvedValue({ ok: true, message: 'Saved.' });
    const user = userEvent.setup();
    render(<HoursSettingsForm enabled rounding={5} />);

    await user.click(screen.getByRole('checkbox', { name: 'Log time on requests' }));
    await user.click(screen.getByRole('button', { name: 'Save time settings' }));

    await waitFor(() => expect(setHoursSettingsAction).toHaveBeenCalledOnce());
    expect(sent()).toEqual({ rounding: '5' });
  });

  it('keeps a refusal in the form', async () => {
    vi.mocked(setHoursSettingsAction).mockResolvedValue({ ok: false, message: 'Not allowed.' });
    const user = userEvent.setup();
    render(<HoursSettingsForm enabled rounding={5} />);

    await user.click(screen.getByRole('button', { name: 'Save time settings' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Not allowed.');
  });
});
