/**
 * @file Tests for the form that gives a company an SLA.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import { setCompanySlaAction } from './actions';
import SlaChoiceForm from './sla-choice-form';

vi.mock('./actions', () => ({ setCompanySlaAction: vi.fn() }));

/** The company's ID. */
const COMPANY = '019abcde-0000-7000-8000-000000000001';

/** Two SLAs to choose from. */
const CHOICES = [
  { id: '019abcde-0000-7000-8000-000000000011', name: 'Priority' },
  { id: '019abcde-0000-7000-8000-000000000012', name: 'Standard' },
];

describe('SlaChoiceForm', () => {
  it('offers No SLA and every SLA, starting on the company’s own', async () => {
    const user = userEvent.setup();
    render(
      <SlaChoiceForm companyId={COMPANY} current={CHOICES[1]?.id ?? null} choices={CHOICES} />,
    );

    const select = screen.getByRole('combobox', { name: 'SLA' });
    expect(select).toHaveTextContent('Standard');
    await user.click(select);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'No SLA',
      'Priority',
      'Standard',
    ]);
  });

  it('sends the company and the chosen SLA, or none', async () => {
    vi.mocked(setCompanySlaAction).mockResolvedValue({ ok: true, message: 'SLA saved.' });
    const user = userEvent.setup();
    render(<SlaChoiceForm companyId={COMPANY} current={null} choices={CHOICES} />);

    expect(screen.getByRole('combobox', { name: 'SLA' })).toHaveTextContent('No SLA');
    await user.click(screen.getByRole('combobox', { name: 'SLA' }));
    await user.click(screen.getByRole('option', { name: 'Priority' }));
    await user.click(screen.getByRole('button', { name: 'Save SLA' }));

    await waitFor(() => expect(setCompanySlaAction).toHaveBeenCalledOnce());
    const [, formData] = defined(vi.mocked(setCompanySlaAction).mock.calls.at(-1), 'the call');
    expect(formData.get('company')).toBe(COMPANY);
    expect(formData.get('sla')).toBe(CHOICES[0]?.id);
  });
});
