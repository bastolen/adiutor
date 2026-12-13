/**
 * @file Tests for the dialog of the settings of logged time and reserved hours on the Requests tab of
 * Settings.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import { HOURS_NOTICES_ON } from '@/lib/hours';

import { setHoursSettingsAction } from './actions';
import HoursSettingsDialog from './hours-settings-dialog';

vi.mock('./actions', () => ({ setHoursSettingsAction: vi.fn() }));

afterEach(() => {
  vi.mocked(setHoursSettingsAction).mockReset();
});

/**
 * The form the action was sent last.
 *
 * @returns The form's data.
 */
const sentForm = () =>
  defined(vi.mocked(setHoursSettingsAction).mock.calls.at(-1), 'the last call')[1];

/**
 * The fields the action was sent last, each ticked email once under `emails`.
 *
 * @returns The form's fields.
 */
const sent = () => ({
  ...Object.fromEntries(sentForm()),
  emails: sentForm().getAll('emails'),
});

describe('HoursSettingsDialog', () => {
  it('shows whether time is logged and what it is rounded up to', async () => {
    const user = userEvent.setup();
    render(
      <HoursSettingsDialog enabled rounding={15} lowMinutes={150} emails={HOURS_NOTICES_ON} />,
    );
    await user.click(screen.getByRole('button', { name: 'Edit Time and reserved hours' }));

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

  it('shows which emails about reserved hours go out, and sends the ones ticked', async () => {
    vi.mocked(setHoursSettingsAction).mockResolvedValue({ ok: true, message: 'Saved.' });
    const user = userEvent.setup();
    render(
      <HoursSettingsDialog
        enabled
        rounding={1}
        lowMinutes={120}
        emails={{ low: true, usedUp: false, expiring: true, added: false }}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Edit Time and reserved hours' }));

    const emails = screen.getByRole('group', { name: 'Emails about reserved hours' });
    expect(emails).toHaveAccessibleDescription(/To each company's Admins/);
    expect(screen.getByRole('checkbox', { name: 'Running low' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Running low' })).toHaveAccessibleDescription(
      "When logged time brings a company's balance below the low limit.",
    );
    expect(screen.getByRole('checkbox', { name: 'Used up' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'About to expire' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Hours added' })).not.toBeChecked();

    await user.click(screen.getByRole('checkbox', { name: 'Running low' }));
    await user.click(screen.getByRole('checkbox', { name: 'Hours added' }));
    await user.click(screen.getByRole('button', { name: 'Save time settings' }));

    await waitFor(() => expect(setHoursSettingsAction).toHaveBeenCalledOnce());
    expect(sentForm().getAll('emails')).toEqual(['expiring', 'added']);
  });

  it('shows the checkbox unticked and the minute as no rounding when time is off', async () => {
    const user = userEvent.setup();
    render(
      <HoursSettingsDialog
        enabled={false}
        rounding={1}
        lowMinutes={120}
        emails={HOURS_NOTICES_ON}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Edit Time and reserved hours' }));

    expect(screen.getByRole('checkbox', { name: 'Log time on requests' })).not.toBeChecked();
    expect(screen.getByRole('combobox', { name: 'Round time up to' })).toHaveTextContent(
      'The minute (no rounding)',
    );
  });

  it('sends the checkbox, the rounding and the low limit', async () => {
    vi.mocked(setHoursSettingsAction).mockResolvedValue({ ok: true, message: 'Saved.' });
    const user = userEvent.setup();
    render(
      <HoursSettingsDialog
        enabled={false}
        rounding={15}
        lowMinutes={120}
        emails={HOURS_NOTICES_ON}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Edit Time and reserved hours' }));

    await user.click(screen.getByRole('checkbox', { name: 'Log time on requests' }));
    await user.click(screen.getByRole('combobox', { name: 'Round time up to' }));
    await user.click(screen.getByRole('option', { name: '30 minutes' }));
    await user.clear(screen.getByRole('spinbutton', { name: 'Hours' }));
    await user.clear(screen.getByRole('spinbutton', { name: 'Minutes' }));
    await user.type(screen.getByRole('spinbutton', { name: 'Minutes' }), '45');
    await user.click(screen.getByRole('button', { name: 'Save time settings' }));

    await waitFor(() => expect(setHoursSettingsAction).toHaveBeenCalledOnce());
    expect(sent()).toEqual({
      enabled: 'yes',
      rounding: '30',
      lowHours: '',
      lowMinutes: '45',
      emails: ['low', 'usedUp', 'expiring', 'added'],
    });
  });

  it('sends no checkbox when time is turned off', async () => {
    vi.mocked(setHoursSettingsAction).mockResolvedValue({ ok: true, message: 'Saved.' });
    const user = userEvent.setup();
    render(
      <HoursSettingsDialog
        enabled
        rounding={5}
        lowMinutes={120}
        emails={{ low: false, usedUp: true, expiring: false, added: false }}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Edit Time and reserved hours' }));

    await user.click(screen.getByRole('checkbox', { name: 'Log time on requests' }));
    await user.click(screen.getByRole('button', { name: 'Save time settings' }));

    await waitFor(() => expect(setHoursSettingsAction).toHaveBeenCalledOnce());
    expect(sent()).toEqual({
      rounding: '5',
      lowHours: '2',
      lowMinutes: '0',
      emails: ['usedUp'],
    });
  });

  it('keeps a refusal in the form', async () => {
    vi.mocked(setHoursSettingsAction).mockResolvedValue({ ok: false, message: 'Not allowed.' });
    const user = userEvent.setup();
    render(<HoursSettingsDialog enabled rounding={5} lowMinutes={120} emails={HOURS_NOTICES_ON} />);
    await user.click(screen.getByRole('button', { name: 'Edit Time and reserved hours' }));

    await user.click(screen.getByRole('button', { name: 'Save time settings' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Not allowed.');
  });
});
