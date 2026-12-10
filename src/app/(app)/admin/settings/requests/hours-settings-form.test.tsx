/**
 * @file Tests for the form of the settings of logged time and reserved hours on the Requests tab of
 * Settings.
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
    render(<HoursSettingsForm enabled rounding={15} lowMinutes={150} />);

    expect(screen.getByRole('checkbox', { name: 'Log time on requests' })).toBeChecked();
    expect(screen.getByRole('combobox', { name: 'Round time up to' })).toHaveTextContent(
      '15 minutes',
    );
    const low = screen.getByRole('group', { name: 'Reserved hours are low below' });
    expect(low).toHaveAccessibleDescription(
      "A company's balance says Low once less than this is left. One limit for every company.",
    );
    expect(screen.getByRole('spinbutton', { name: 'Hours' })).toHaveValue(2);
    expect(screen.getByRole('spinbutton', { name: 'Minutes' })).toHaveValue(30);
  });

  it('shows the checkbox unticked and the minute as no rounding when time is off', () => {
    render(<HoursSettingsForm enabled={false} rounding={1} lowMinutes={120} />);

    expect(screen.getByRole('checkbox', { name: 'Log time on requests' })).not.toBeChecked();
    expect(screen.getByRole('combobox', { name: 'Round time up to' })).toHaveTextContent(
      'The minute (no rounding)',
    );
  });

  it('sends the checkbox, the rounding and the low limit', async () => {
    vi.mocked(setHoursSettingsAction).mockResolvedValue({ ok: true, message: 'Saved.' });
    const user = userEvent.setup();
    render(<HoursSettingsForm enabled={false} rounding={15} lowMinutes={120} />);

    await user.click(screen.getByRole('checkbox', { name: 'Log time on requests' }));
    await user.click(screen.getByRole('combobox', { name: 'Round time up to' }));
    await user.click(screen.getByRole('option', { name: '30 minutes' }));
    await user.clear(screen.getByRole('spinbutton', { name: 'Hours' }));
    await user.clear(screen.getByRole('spinbutton', { name: 'Minutes' }));
    await user.type(screen.getByRole('spinbutton', { name: 'Minutes' }), '45');
    await user.click(screen.getByRole('button', { name: 'Save time settings' }));

    await waitFor(() => expect(setHoursSettingsAction).toHaveBeenCalledOnce());
    expect(sent()).toEqual({ enabled: 'yes', rounding: '30', lowHours: '', lowMinutes: '45' });
  });

  it('sends no checkbox when time is turned off', async () => {
    vi.mocked(setHoursSettingsAction).mockResolvedValue({ ok: true, message: 'Saved.' });
    const user = userEvent.setup();
    render(<HoursSettingsForm enabled rounding={5} lowMinutes={120} />);

    await user.click(screen.getByRole('checkbox', { name: 'Log time on requests' }));
    await user.click(screen.getByRole('button', { name: 'Save time settings' }));

    await waitFor(() => expect(setHoursSettingsAction).toHaveBeenCalledOnce());
    expect(sent()).toEqual({ rounding: '5', lowHours: '2', lowMinutes: '0' });
  });

  it('keeps a refusal in the form', async () => {
    vi.mocked(setHoursSettingsAction).mockResolvedValue({ ok: false, message: 'Not allowed.' });
    const user = userEvent.setup();
    render(<HoursSettingsForm enabled rounding={5} lowMinutes={120} />);

    await user.click(screen.getByRole('button', { name: 'Save time settings' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Not allowed.');
  });
});
