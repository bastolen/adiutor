/**
 * @file Tests for the "Emails about new requests" card on the Preferences
 * tab: it says whether the staff member gets them and offers the switch the
 * other way.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import NewRequestEmailsCard from './new-request-emails-card';

/** Mocked server action. */
const { newRequestEmailsAction } = vi.hoisted(() => ({
  newRequestEmailsAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock('../actions', () => ({ newRequestEmailsAction }));

describe('NewRequestEmailsCard', () => {
  it('says they are off, what they are, and turns them on', async () => {
    const user = userEvent.setup();
    const { container } = render(<NewRequestEmailsCard on={false} />);

    expect(screen.getByRole('heading', { name: 'Emails about new requests' })).toBeInTheDocument();
    expect(screen.getByText('Off')).toBeInTheDocument();
    expect(screen.getByText(/each new request someone else raises/)).toBeInTheDocument();
    // The emails' footers link to this card.
    expect(container.querySelector('#new-request-emails')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Turn on' }));

    const formData = defined(newRequestEmailsAction.mock.calls[0], 'the first call')[1] as FormData;
    expect(formData.get('on')).toBe('true');
  });

  it('says they are on, and turns them off', () => {
    render(<NewRequestEmailsCard on />);

    expect(screen.getByText('On')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Turn off' })).toBeInTheDocument();
  });
});
