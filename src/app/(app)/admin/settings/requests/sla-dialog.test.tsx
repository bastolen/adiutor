/**
 * @file Tests for the dialog that adds or edits an SLA.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import { SLA_NAME_MAX_LENGTH } from '@/lib/input-rules';

import { addSlaAction, updateSlaAction } from './actions';
import SlaDialog, { type SlaDialogType } from './sla-dialog';

vi.mock('./actions', () => ({ addSlaAction: vi.fn(), updateSlaAction: vi.fn() }));

afterEach(() => {
  vi.mocked(addSlaAction).mockReset();
  vi.mocked(updateSlaAction).mockReset();
});

/** Two active types and two archived ones. */
const TYPES: SlaDialogType[] = [
  { key: 'hotfix', name: 'Hotfix', archived: false },
  { key: 'bug', name: 'Bug', archived: false },
  { key: 'printers', name: 'Printers', archived: true },
  { key: 'constructor', name: 'Constructor', archived: true },
];

/** The SLA's ID. */
const ID = '019abcde-0000-7000-8000-000000000001';

/**
 * The fields the last call of an action was sent.
 *
 * @param action - The mocked action.
 * @returns The form's data.
 */
const sent = (action: typeof addSlaAction) =>
  defined(vi.mocked(action).mock.calls.at(-1), 'the last call')[1];

describe('SlaDialog', () => {
  it('adds an SLA with its name and the times of the types that are not archived', async () => {
    vi.mocked(addSlaAction).mockResolvedValue({ ok: true, message: 'SLA added.' });
    const user = userEvent.setup();
    render(<SlaDialog types={TYPES} />);

    await user.click(screen.getByRole('button', { name: 'Add SLA' }));
    const dialog = screen.getByRole('dialog', { name: 'Add an SLA' });
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveAttribute('maxlength', String(SLA_NAME_MAX_LENGTH));
    expect(within(dialog).getByRole('group', { name: 'Hotfix' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('group', { name: /Printers/ })).not.toBeInTheDocument();
    await user.type(name, 'Priority');
    const bug = within(dialog).getByRole('group', { name: 'Bug' });
    await user.type(
      within(within(bug).getByRole('group', { name: 'Response time' })).getByRole('spinbutton', {
        name: 'Hours',
      }),
      '4',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Add SLA' }));

    await waitFor(() => expect(addSlaAction).toHaveBeenCalledOnce());
    const formData = sent(addSlaAction);
    expect(formData.get('name')).toBe('Priority');
    expect(formData.getAll('types')).toEqual(['hotfix', 'bug']);
    expect(formData.get('counting.bug')).toBe('all_days');
    expect(formData.get('responseHours.bug')).toBe('4');
    expect(formData.get('responseMinutes.bug')).toBe('');
  });

  it('edits an SLA with its times in hours and minutes, and an archived type it has times for', async () => {
    vi.mocked(updateSlaAction).mockResolvedValue({ ok: true, message: 'SLA saved.' });
    const user = userEvent.setup();
    render(
      <SlaDialog
        sla={{
          id: ID,
          name: 'Standard',
          archived: false,
          targets: {
            hotfix: { counting: 'all_days', responseMinutes: 30, resolutionMinutes: 240 },
            printers: { counting: 'business_hours', responseMinutes: null, resolutionMinutes: 90 },
          },
        }}
        types={TYPES}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Edit Standard' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit Standard' });
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Standard');
    const hotfix = within(dialog).getByRole('group', { name: 'Hotfix' });
    expect(within(hotfix).getByRole('combobox', { name: 'Counted on' })).toHaveTextContent(
      'All days',
    );
    const response = within(hotfix).getByRole('group', { name: 'Response time' });
    expect(within(response).getByRole('spinbutton', { name: 'Hours' })).toHaveValue(0);
    expect(within(response).getByRole('spinbutton', { name: 'Minutes' })).toHaveValue(30);
    expect(
      within(within(hotfix).getByRole('group', { name: 'Resolution time' })).getByRole(
        'spinbutton',
        { name: 'Hours' },
      ),
    ).toHaveValue(4);
    // An archived type with times shows, one without doesn't (whatever its key).
    const printers = within(dialog).getByRole('group', { name: 'Printers (archived type)' });
    expect(within(printers).getByRole('combobox', { name: 'Counted on' })).toHaveTextContent(
      'Business hours',
    );
    expect(within(dialog).queryByRole('group', { name: /Constructor/ })).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Save SLA' }));
    await waitFor(() => expect(updateSlaAction).toHaveBeenCalledOnce());
    const formData = sent(updateSlaAction);
    expect(formData.get('sla')).toBe(ID);
    expect(formData.getAll('types')).toEqual(['hotfix', 'bug', 'printers']);
    expect(formData.get('resolutionHours.printers')).toBe('1');
    expect(formData.get('resolutionMinutes.printers')).toBe('30');
  });

  it('shows an archived SLA’s times with the fields off and sends only its name', async () => {
    vi.mocked(updateSlaAction).mockResolvedValue({ ok: true, message: 'SLA saved.' });
    const user = userEvent.setup();
    render(
      <SlaDialog
        sla={{
          id: ID,
          name: 'Old',
          archived: true,
          targets: {
            hotfix: { counting: 'all_days', responseMinutes: 60, resolutionMinutes: null },
          },
        }}
        types={TYPES}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Edit Old' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit Old' });
    expect(dialog).toHaveTextContent('its times stay as they are until you restore it');
    for (const field of within(dialog).getAllByRole('spinbutton')) {
      expect(field).toBeDisabled();
    }
    await user.click(within(dialog).getByRole('button', { name: 'Save SLA' }));

    await waitFor(() => expect(updateSlaAction).toHaveBeenCalledOnce());
    expect(sent(updateSlaAction).getAll('types')).toEqual([]);
    expect(sent(updateSlaAction).get('name')).toBe('Old');
  });
});
