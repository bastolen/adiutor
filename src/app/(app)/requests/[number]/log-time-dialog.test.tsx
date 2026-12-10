/**
 * @file Tests for the staff's "Log time" dialog on a request's page: its
 * fields and what they start as, who worked it for staff Admins and Managers,
 * the line that internal requests' time never counts, and what the action gets.
 * Only `Date` is faked, so the day is known and the user's events keep their
 * real timers.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import { TIME_DESCRIPTION_MAX_LENGTH } from '@/lib/input-rules';

import { logTimeAction } from './actions';
import LogTimeDialog from './log-time-dialog';

vi.mock('./actions', () => ({ logTimeAction: vi.fn() }));

/** Adiutor's default time zone in these tests. */
const ZONE = 'Europe/Amsterdam';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // Midday on December 9 in Amsterdam.
  vi.setSystemTime(new Date('2026-12-09T11:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(logTimeAction).mockReset();
});

/** Today in {@link ZONE}, at the faked moment. */
const TODAY = '2026-12-09';

/** The viewer and a colleague, for the staff who may log time for others. */
const WORKERS = [
  { id: '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a01', name: 'Sam Support', isViewer: true },
  { id: '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a02', name: 'Morgan Manager', isViewer: false },
  { id: '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a03', name: null, isViewer: false },
] as const;

/**
 * What the action was sent last.
 *
 * @returns The form's fields.
 */
const sent = () =>
  Object.fromEntries(defined(vi.mocked(logTimeAction).mock.calls.at(-1), 'the last call')[1]);

/**
 * Renders the dialog's button, with props that differ from a staff member's own, counting time.
 *
 * @param props - What differs.
 */
function renderDialog(props: Partial<React.ComponentProps<typeof LogTimeDialog>> = {}) {
  render(
    <LogTimeDialog
      request={142}
      timeZone={ZONE}
      rounding={15}
      countsByDefault
      company="Adiutor Tests Alpha"
      workers={[]}
      {...props}
    />,
  );
}

/**
 * Opens the dialog.
 *
 * @param user - The user who clicks.
 * @returns The dialog.
 */
async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Log time' }));
  return screen.getByRole('dialog', { name: 'Log time' });
}

describe('LogTimeDialog', () => {
  it('works out today when it opens, so a page kept alive past midnight offers the new day', async () => {
    const user = userEvent.setup();
    // Ten to midnight in Amsterdam, when the page was shown.
    vi.setSystemTime(new Date('2026-12-09T22:50:00Z'));
    renderDialog();
    // Ten past midnight, when the dialog opens.
    vi.setSystemTime(new Date('2026-12-09T23:10:00Z'));

    const dialog = await openDialog(user);

    const day = within(dialog).getByLabelText('Day');
    expect(day).toHaveValue('2026-12-10');
    expect(day).toHaveAttribute('max', '2026-12-10');
  });

  it('starts on today, which is also the latest day, and says what the time is rounded up to', async () => {
    const user = userEvent.setup();
    renderDialog();

    const dialog = await openDialog(user);

    const day = within(dialog).getByLabelText('Day');
    expect(day).toHaveValue(TODAY);
    expect(day).toHaveAttribute('max', TODAY);
    expect(within(dialog).getByRole('group', { name: 'Time worked' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Hours')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Minutes')).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'What was done' })).toHaveAttribute(
      'maxlength',
      String(TIME_DESCRIPTION_MAX_LENGTH),
    );
    expect(dialog).toHaveTextContent('The time is rounded up to 15 minutes.');
  });

  it('says the time is logged to the minute without rounding', async () => {
    const user = userEvent.setup();
    renderDialog({ rounding: 1 });

    expect(await openDialog(user)).toHaveTextContent('The time is logged to the minute.');
  });

  it('ticks Counts as the request’s type says', async () => {
    const user = userEvent.setup();
    renderDialog({ countsByDefault: false });

    const dialog = await openDialog(user);

    expect(within(dialog).getByRole('checkbox', { name: 'Counts' })).not.toBeChecked();
  });

  it('offers no choice of who worked to staff who log their own time', async () => {
    const user = userEvent.setup();
    renderDialog();

    const dialog = await openDialog(user);

    expect(within(dialog).queryByRole('combobox', { name: 'Who worked' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: 'Counts' })).toBeChecked();
  });

  it('logs the time for its request, the day, the time and whether it counts', async () => {
    vi.mocked(logTimeAction).mockResolvedValue({ ok: true, message: 'Time logged.' });
    const user = userEvent.setup();
    renderDialog();

    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText('Hours'), '1');
    await user.type(within(dialog).getByLabelText('Minutes'), '20');
    await user.type(within(dialog).getByRole('textbox', { name: 'What was done' }), 'Fixed it.');
    await user.click(within(dialog).getByRole('button', { name: 'Log time' }));

    // It closes only once the action has returned and React has rendered the result.
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(logTimeAction).toHaveBeenCalledOnce();
    expect(sent()).toEqual({
      request: '142',
      day: TODAY,
      hours: '1',
      minutes: '20',
      description: 'Fixed it.',
      counts: 'yes',
    });
  });

  it('sends no Counts when it is unticked', async () => {
    vi.mocked(logTimeAction).mockResolvedValue({ ok: true, message: 'Time logged.' });
    const user = userEvent.setup();
    renderDialog();

    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText('Minutes'), '5');
    await user.type(within(dialog).getByRole('textbox', { name: 'What was done' }), 'Looked.');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Counts' }));
    await user.click(within(dialog).getByRole('button', { name: 'Log time' }));

    await waitFor(() => expect(logTimeAction).toHaveBeenCalledOnce());
    expect(sent()).not.toHaveProperty('counts');
  });

  it('lets staff Admins and Managers choose who worked, themselves to begin with', async () => {
    vi.mocked(logTimeAction).mockResolvedValue({ ok: true, message: 'Time logged.' });
    const user = userEvent.setup();
    renderDialog({ workers: WORKERS });

    const dialog = await openDialog(user);
    const worker = within(dialog).getByRole('combobox', { name: 'Who worked' });
    expect(worker).toHaveTextContent('You');
    await user.click(worker);
    expect(screen.getByRole('option', { name: 'You' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Morgan Manager' })).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: 'A staff member without a name' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'Morgan Manager' }));
    await user.type(within(dialog).getByLabelText('Minutes'), '30');
    await user.type(within(dialog).getByRole('textbox', { name: 'What was done' }), 'Called.');
    await user.click(within(dialog).getByRole('button', { name: 'Log time' }));

    await waitFor(() => expect(logTimeAction).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({ worker: WORKERS[1].id, minutes: '30' });
  });

  it('sends the viewer as the one who worked when the choice is left alone', async () => {
    vi.mocked(logTimeAction).mockResolvedValue({ ok: true, message: 'Time logged.' });
    const user = userEvent.setup();
    renderDialog({ workers: WORKERS });

    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText('Minutes'), '30');
    await user.type(within(dialog).getByRole('textbox', { name: 'What was done' }), 'Called.');
    await user.click(within(dialog).getByRole('button', { name: 'Log time' }));

    await waitFor(() => expect(logTimeAction).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({ worker: WORKERS[0].id });
  });

  it('says time on an internal request never counts, instead of asking', async () => {
    const user = userEvent.setup();
    renderDialog({ company: null, countsByDefault: false });

    const dialog = await openDialog(user);

    expect(within(dialog).queryByRole('checkbox', { name: 'Counts' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox', { name: /^Show to/ })).not.toBeInTheDocument();
    expect(dialog).toHaveTextContent('Time on internal requests never counts.');
    expect(dialog).toHaveAccessibleDescription(
      'The time is rounded up to 15 minutes. Only the staff see it.',
    );
  });

  it('says the company sees the time that counts and the time shown to it', async () => {
    const user = userEvent.setup();
    renderDialog();

    const dialog = await openDialog(user);

    expect(dialog).toHaveAccessibleDescription(
      'The time is rounded up to 15 minutes. Adiutor Tests Alpha sees time that counts, and time you show to it, from the first day of its reserved hours.',
    );
  });

  it('offers to show the company time only while it does not count, and sends it', async () => {
    vi.mocked(logTimeAction).mockResolvedValue({ ok: true, message: 'Time logged.' });
    const user = userEvent.setup();
    renderDialog();

    const dialog = await openDialog(user);
    const shown = { name: 'Show to Adiutor Tests Alpha' };
    expect(within(dialog).queryByRole('checkbox', shown)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Counts' }));
    expect(within(dialog).getByRole('checkbox', shown)).not.toBeChecked();
    await user.click(within(dialog).getByRole('checkbox', shown));
    await user.type(within(dialog).getByLabelText('Minutes'), '10');
    await user.type(within(dialog).getByRole('textbox', { name: 'What was done' }), 'Showed.');
    await user.click(within(dialog).getByRole('button', { name: 'Log time' }));

    await waitFor(() => expect(logTimeAction).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({ shown: 'yes' });
    expect(sent()).not.toHaveProperty('counts');
  });

  it('sends no Show to the company once the time counts again', async () => {
    vi.mocked(logTimeAction).mockResolvedValue({ ok: true, message: 'Time logged.' });
    const user = userEvent.setup();
    renderDialog({ countsByDefault: false });

    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole('checkbox', { name: 'Show to Adiutor Tests Alpha' }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Counts' }));
    expect(
      within(dialog).queryByRole('checkbox', { name: 'Show to Adiutor Tests Alpha' }),
    ).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Minutes'), '10');
    await user.type(within(dialog).getByRole('textbox', { name: 'What was done' }), 'Counted.');
    await user.click(within(dialog).getByRole('button', { name: 'Log time' }));

    await waitFor(() => expect(logTimeAction).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({ counts: 'yes' });
    expect(sent()).not.toHaveProperty('shown');
  });

  it('keeps the dialog open, with what was typed, when the time is refused', async () => {
    vi.mocked(logTimeAction).mockResolvedValue({ ok: false, message: 'That day is yet to come.' });
    const user = userEvent.setup();
    renderDialog();

    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText('Minutes'), '5');
    await user.type(within(dialog).getByRole('textbox', { name: 'What was done' }), 'Kept.');
    await user.click(within(dialog).getByRole('button', { name: 'Log time' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('That day is yet to come.');
    expect(within(dialog).getByRole('textbox', { name: 'What was done' })).toHaveValue('Kept.');
  });
});
