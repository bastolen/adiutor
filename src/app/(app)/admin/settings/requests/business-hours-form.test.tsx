/**
 * @file Tests for the business hours form on the Requests tab of Settings.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import { setBusinessHoursAction } from './actions';
import BusinessHoursForm from './business-hours-form';

vi.mock('./actions', () => ({ setBusinessHoursAction: vi.fn() }));

describe('BusinessHoursForm', () => {
  it('shows the times and a checkbox per day, Monday first, the working days ticked', () => {
    render(<BusinessHoursForm hours={{ opensAt: 510, closesAt: 1020, workingDays: [1, 2, 6] }} />);

    expect(screen.getByLabelText('Opens at')).toHaveValue('08:30');
    expect(screen.getByLabelText('Closes at')).toHaveValue('17:00');
    const days = screen.getAllByRole('checkbox');
    expect(days.map((day) => day.getAttribute('value'))).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
    ]);
    expect(screen.getByRole('checkbox', { name: 'Monday' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Saturday' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Friday' })).not.toBeChecked();
    expect(screen.getByRole('group', { name: 'Working days' })).toHaveAccessibleDescription(
      'The days that count as working days.',
    );
  });

  it('sends the times and the ticked days', async () => {
    vi.mocked(setBusinessHoursAction).mockResolvedValue({ ok: true, message: 'Saved.' });
    const user = userEvent.setup();
    render(<BusinessHoursForm hours={{ opensAt: 540, closesAt: 1020, workingDays: [1, 2] }} />);

    await user.click(screen.getByRole('checkbox', { name: 'Tuesday' }));
    await user.click(screen.getByRole('checkbox', { name: 'Wednesday' }));
    await user.click(screen.getByRole('button', { name: 'Save business hours' }));

    await waitFor(() => expect(setBusinessHoursAction).toHaveBeenCalledOnce());
    const [, formData] = defined(vi.mocked(setBusinessHoursAction).mock.calls.at(-1), 'the call');
    expect(formData.get('opensAt')).toBe('09:00');
    expect(formData.get('closesAt')).toBe('17:00');
    expect(formData.getAll('workingDays')).toEqual(['1', '3']);
  });
});
