/**
 * @file Tests for the "Emails about reserved hours" card on the Preferences
 * tab: it says what the emails are for the staff and for a company's Admin,
 * whether they're on, and offers the switch the other way.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import HoursEmailsCard from './hours-emails-card';

/** Mocked server action. */
const { hoursEmailsAction } = vi.hoisted(() => ({
  hoursEmailsAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock('../actions', () => ({ hoursEmailsAction }));

describe('HoursEmailsCard', () => {
  it('tells a company’s Admin they are on, and turns them off', async () => {
    const user = userEvent.setup();
    const { container } = render(<HoursEmailsCard audience="company" on />);

    expect(
      screen.getByRole('heading', { name: 'Emails about reserved hours' }),
    ).toBeInTheDocument();
    expect(screen.getByText('On')).toBeInTheDocument();
    expect(screen.getByText(/your company’s reserved hours run low/)).toBeInTheDocument();
    // The emails' footers link to this card.
    expect(container.querySelector('#hours-emails')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Turn off' }));

    const formData = defined(hoursEmailsAction.mock.calls[0], 'the first call')[1] as FormData;
    expect(formData.get('on')).toBe('false');
  });

  it('tells the staff they are off, about every company, and offers to turn them on', () => {
    render(<HoursEmailsCard audience="staff" on={false} />);

    expect(screen.getByText('Off')).toBeInTheDocument();
    expect(screen.getByText(/every company’s reserved hours/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Turn on' })).toBeInTheDocument();
  });
});
