/**
 * @file Tests for the dialog that adds or changes a bundle of reserved hours
 * on a company's Hours tab: its fields and what they start as, what the
 * balance becomes as they're typed, and what the actions get.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import { BUNDLE_NOTE_MAX_LENGTH, BUNDLE_REFERENCE_MAX_LENGTH } from '@/lib/input-rules';

import { addBundleAction, changeBundleAction } from './actions';
import BundleDialog from './bundle-dialog';

vi.mock('./actions', () => ({ addBundleAction: vi.fn(), changeBundleAction: vi.fn() }));

afterEach(() => {
  vi.mocked(addBundleAction).mockReset();
  vi.mocked(changeBundleAction).mockReset();
});

/** The company's ID. */
const COMPANY = '019abcde-0000-7000-8000-000000000001';

/** The bundle's ID. */
const BUNDLE = '019abcde-0000-7000-8000-000000000002';

/** Today, as the page gives it. */
const TODAY = '2026-12-09';

/** Five hours counted in November. */
const USAGE = [{ day: '2026-11-15', minutes: 300 }];

/** The entries the company would see: three in November, one on today. */
const SEEN = [
  { day: '2026-11-15', entries: 2 },
  { day: '2026-11-20', entries: 1 },
  { day: TODAY, entries: 1 },
];

/**
 * The fields the last call of an action was sent.
 *
 * @param action - The mocked action.
 * @returns The form's fields.
 */
const sent = (action: typeof addBundleAction) =>
  Object.fromEntries(defined(vi.mocked(action).mock.calls.at(-1), 'the last call')[1]);

/**
 * Sets a date field, as the browser's date picker does.
 *
 * @param field - The field.
 * @param value - The day, `YYYY-MM-DD`, or empty.
 */
const setDay = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });

/**
 * The line that says what the balance becomes.
 *
 * @param dialog - The dialog.
 * @returns Its text.
 */
const preview = (dialog: HTMLElement) =>
  within(dialog).getByText(/today|Fill in/, { selector: 'p' }).textContent;

/**
 * The line that says how many more entries the company sees, if there is one.
 *
 * @param dialog - The dialog.
 * @returns Its text, or `null`.
 */
const seen = (dialog: HTMLElement) =>
  within(dialog).queryByText(/gets to see/, { selector: 'p' })?.textContent ?? null;

describe('BundleDialog', () => {
  it('adds a bundle from today, saying what the balance becomes as it is typed', async () => {
    vi.mocked(addBundleAction).mockResolvedValue({ ok: true, message: 'Bundle added.' });
    const user = userEvent.setup();
    render(
      <BundleDialog
        company={COMPANY}
        companyName="Adiutor Tests"
        today={TODAY}
        usage={USAGE}
        seenEntries={SEEN}
        others={[]}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Add bundle' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a bundle of reserved hours' });
    expect(within(dialog).getByLabelText('First day')).toHaveValue(TODAY);
    expect(within(dialog).getByLabelText('Last day')).toHaveValue('');
    expect(within(dialog).getByRole('textbox', { name: 'Reference' })).toHaveAttribute(
      'maxlength',
      String(BUNDLE_REFERENCE_MAX_LENGTH),
    );
    expect(within(dialog).getByRole('textbox', { name: 'Note' })).toHaveAttribute(
      'maxlength',
      String(BUNDLE_NOTE_MAX_LENGTH),
    );
    expect(preview(dialog)).toBe("Fill in the hours and the first day to see what's left today.");

    await user.type(within(dialog).getByRole('spinbutton', { name: 'Hours' }), '10');
    // Time worked before the bundle's first day never counts.
    expect(preview(dialog)).toBe('With this, Adiutor Tests has 10 h left today.');
    await user.type(within(dialog).getByRole('textbox', { name: 'Reference' }), 'INV-2026-12');
    await user.click(within(dialog).getByRole('button', { name: 'Add bundle' }));

    await waitFor(() => expect(addBundleAction).toHaveBeenCalledOnce());
    expect(sent(addBundleAction)).toEqual({
      company: COMPANY,
      hours: '10',
      minutes: '',
      startsOn: TODAY,
      endsOn: '',
      reference: 'INV-2026-12',
      note: '',
    });
  });

  it('takes the counted time since a first day in the past off, also going over', async () => {
    const user = userEvent.setup();
    render(
      <BundleDialog
        company={COMPANY}
        companyName="Adiutor Tests"
        today={TODAY}
        usage={USAGE}
        seenEntries={SEEN}
        others={[]}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Add bundle' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByRole('spinbutton', { name: 'Hours' }), '8');
    setDay(within(dialog).getByLabelText('First day'), '2026-11-01');
    expect(preview(dialog)).toBe('With this, Adiutor Tests has 3 h left today.');

    await user.clear(within(dialog).getByRole('spinbutton', { name: 'Hours' }));
    await user.type(within(dialog).getByRole('spinbutton', { name: 'Hours' }), '2');
    expect(preview(dialog)).toBe('With this, Adiutor Tests is 3 h over today.');
  });

  it('says there is no balance yet for a bundle that starts later', async () => {
    const user = userEvent.setup();
    render(
      <BundleDialog
        company={COMPANY}
        companyName="Adiutor Tests"
        today={TODAY}
        usage={[]}
        seenEntries={SEEN}
        others={[]}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Add bundle' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByRole('spinbutton', { name: 'Hours' }), '8');
    setDay(within(dialog).getByLabelText('First day'), '2027-01-01');

    expect(preview(dialog)).toBe("No bundle has started by today, so there's no balance yet.");
  });

  it('asks for a last day on or after the first', async () => {
    const user = userEvent.setup();
    render(
      <BundleDialog
        company={COMPANY}
        companyName="Adiutor Tests"
        today={TODAY}
        usage={[]}
        seenEntries={SEEN}
        others={[]}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Add bundle' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByRole('spinbutton', { name: 'Hours' }), '8');
    setDay(within(dialog).getByLabelText('Last day'), '2026-12-01');

    expect(preview(dialog)).toBe(
      "Choose a last day on or after the first day to see what's left today.",
    );
  });

  it('changes a bundle from what it holds, without counting it twice', async () => {
    vi.mocked(changeBundleAction).mockResolvedValue({ ok: true, message: 'Bundle changed.' });
    const user = userEvent.setup();
    render(
      <BundleDialog
        company={COMPANY}
        companyName="Adiutor Tests"
        today={TODAY}
        usage={USAGE}
        seenEntries={SEEN}
        others={[{ id: 'other', minutes: 120, startsOn: '2026-10-01', endsOn: null }]}
        bundle={{
          id: BUNDLE,
          version: 3,
          label: 'Change the bundle of 10 h from 1 Nov 2026',
          values: {
            minutes: 630,
            startsOn: '2026-11-01',
            endsOn: '2027-01-31',
            reference: 'INV-1',
            note: 'Reserved for the move.',
          },
        }}
      />,
    );

    await user.click(
      screen.getByRole('button', { name: 'Change the bundle of 10 h from 1 Nov 2026' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Change the bundle' });
    expect(within(dialog).getByRole('spinbutton', { name: 'Hours' })).toHaveValue(10);
    expect(within(dialog).getByRole('spinbutton', { name: 'Minutes' })).toHaveValue(30);
    expect(within(dialog).getByLabelText('First day')).toHaveValue('2026-11-01');
    expect(within(dialog).getByLabelText('Last day')).toHaveValue('2027-01-31');
    expect(within(dialog).getByRole('textbox', { name: 'Reference' })).toHaveValue('INV-1');
    expect(within(dialog).getByRole('textbox', { name: 'Note' })).toHaveValue(
      'Reserved for the move.',
    );
    // The other bundle ends later, so this one is used first: 10 h 30 min and 2 h, 5 h used.
    expect(preview(dialog)).toBe('With this, Adiutor Tests has 7 h 30 min left today.');

    await user.clear(within(dialog).getByRole('textbox', { name: 'Note' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(changeBundleAction).toHaveBeenCalledOnce());
    expect(sent(changeBundleAction)).toEqual({
      company: COMPANY,
      bundle: BUNDLE,
      version: '3',
      hours: '10',
      minutes: '30',
      startsOn: '2026-11-01',
      endsOn: '2027-01-31',
      reference: 'INV-1',
      note: '',
    });
  });

  it('sends the version it opened with, also after the page behind it was refreshed', async () => {
    vi.mocked(changeBundleAction).mockResolvedValue({ ok: false, message: 'Changed meanwhile.' });
    const user = userEvent.setup();
    /**
     * The dialog for a bundle of a given version.
     *
     * @param version - The version the page shows.
     * @returns The element.
     */
    const element = (version: number) => (
      <BundleDialog
        company={COMPANY}
        companyName="Adiutor Tests"
        today={TODAY}
        usage={USAGE}
        seenEntries={SEEN}
        others={[]}
        bundle={{
          id: BUNDLE,
          version,
          label: 'Change the bundle of 10 h from 1 Nov 2026',
          values: {
            minutes: 600,
            startsOn: '2026-11-01',
            endsOn: null,
            reference: null,
            note: null,
          },
        }}
      />
    );
    const { rerender } = render(element(3));

    await user.click(
      screen.getByRole('button', { name: 'Change the bundle of 10 h from 1 Nov 2026' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Change the bundle' });
    // A refused save refreshes the page behind the dialog, which now holds the newer version.
    rerender(element(4));
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(changeBundleAction).toHaveBeenCalledOnce());
    expect(sent(changeBundleAction)).toMatchObject({ version: '3' });

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    await user.click(
      screen.getByRole('button', { name: 'Change the bundle of 10 h from 1 Nov 2026' }),
    );
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(changeBundleAction).toHaveBeenCalledTimes(2));
    expect(sent(changeBundleAction)).toMatchObject({ version: '4' });
  });

  it('says how many more entries of time a first day in the past lets the company see', async () => {
    const user = userEvent.setup();
    render(
      <BundleDialog
        company={COMPANY}
        companyName="Adiutor Tests"
        today={TODAY}
        usage={USAGE}
        seenEntries={SEEN}
        others={[]}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Add bundle' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a bundle of reserved hours' });
    // From today, the company sees the one entry of today.
    expect(seen(dialog)).toBeNull();
    await user.type(within(dialog).getByRole('spinbutton', { name: 'Hours' }), '10');
    expect(seen(dialog)).toBe(
      'With this, Adiutor Tests gets to see 1 more entry of time, worked from Wed, Dec 9, 2026 on.',
    );
    setDay(within(dialog).getByLabelText('First day'), '2026-11-16');
    expect(seen(dialog)).toBe(
      'With this, Adiutor Tests gets to see 2 more entries of time, worked from Mon, Nov 16, 2026 on.',
    );
    setDay(within(dialog).getByLabelText('First day'), '2026-12-10');
    expect(seen(dialog)).toBeNull();
    expect(within(dialog).getByRole('textbox', { name: 'Reference' })).toHaveAccessibleDescription(
      'Such as an order number. Adiutor Tests’s Admins see it.'.replace('’', "'"),
    );
  });

  it('counts only the entries a bundle moved earlier than the first day so far', async () => {
    const user = userEvent.setup();
    render(
      <BundleDialog
        company={COMPANY}
        companyName="Adiutor Tests"
        today={TODAY}
        usage={USAGE}
        seenEntries={SEEN}
        others={[{ id: 'other', minutes: 120, startsOn: '2026-11-18', endsOn: null }]}
        bundle={{
          id: BUNDLE,
          version: 1,
          label: 'Change the bundle of 2 h from 9 Dec 2026',
          values: {
            minutes: 120,
            startsOn: TODAY,
            endsOn: null,
            reference: null,
            note: null,
          },
        }}
      />,
    );

    await user.click(
      screen.getByRole('button', { name: 'Change the bundle of 2 h from 9 Dec 2026' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Change the bundle' });
    // The other bundle already shows the company everything from 18 November.
    expect(seen(dialog)).toBeNull();
    setDay(within(dialog).getByLabelText('First day'), '2026-11-01');
    expect(seen(dialog)).toBe(
      'With this, Adiutor Tests gets to see 2 more entries of time, worked from Sun, Nov 1, 2026 on.',
    );
  });
});
