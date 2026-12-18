/**
 * @file Tests for the "Change" dialog of logged time on a request's page: it
 * opens with the time as it is and says the rounding stays, sends the time's
 * ID and version with the fields, and lets staff Admins and Managers give the
 * time to a colleague, keeping someone who is no longer among the choices.
 * Only `Date` is faked, so the day is known and the user's events keep their
 * real timers.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import { KEEP_TIME_WORKER } from '@/lib/requests';

import { changeTimeAction } from './actions';
import ChangeTimeDialog from './change-time-dialog';

vi.mock('./actions', () => ({ changeTimeAction: vi.fn() }));

/** The logged time's ID. */
const TIME_ID = '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6b01';

/** The viewer and a colleague, for the staff who may give time to others. */
const WORKERS = [
  { id: '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a01', name: 'Alex Admin', isViewer: true },
  { id: '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a02', name: 'Sam Support', isViewer: false },
] as const;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // Midday on December 9 in Amsterdam.
  vi.setSystemTime(new Date('2026-12-09T11:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(changeTimeAction).mockReset();
});

/**
 * What the action was sent last.
 *
 * @returns The form's fields.
 */
const sent = () =>
  Object.fromEntries(defined(vi.mocked(changeTimeAction).mock.calls.at(-1), 'the last call')[1]);

/**
 * The dialog's button for 1 h 15 min of Sam's that doesn't count, with props that differ.
 *
 * @param props - What differs.
 * @returns The element.
 */
function dialogElement(props: Partial<React.ComponentProps<typeof ChangeTimeDialog>> = {}) {
  return (
    <ChangeTimeDialog
      request={142}
      time={TIME_ID}
      version={2}
      label="Change 1 h 15 min by Sam Support on Mon, Dec 7, 2026"
      timeZone="Europe/Amsterdam"
      rounding={15}
      company="Adiutor Tests Alpha"
      workers={[]}
      values={{
        worker: WORKERS[1].id,
        day: '2026-12-07',
        minutes: 75,
        description: 'Looked into it.',
        counts: false,
        shown: true,
      }}
      {...props}
    />
  );
}

/**
 * Renders the dialog's button, with props that differ.
 *
 * @param props - What differs.
 * @returns A function that renders it again with other props, as the refreshed page does.
 */
function renderDialog(props: Partial<React.ComponentProps<typeof ChangeTimeDialog>> = {}) {
  const { rerender } = render(dialogElement(props));
  return (next: Partial<React.ComponentProps<typeof ChangeTimeDialog>>) =>
    rerender(dialogElement({ ...props, ...next }));
}

/**
 * Opens the dialog.
 *
 * @param user - The user who clicks.
 * @returns The dialog.
 */
async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    screen.getByRole('button', { name: 'Change 1 h 15 min by Sam Support on Mon, Dec 7, 2026' }),
  );
  return screen.getByRole('dialog', { name: 'Change logged time' });
}

describe('ChangeTimeDialog', () => {
  it('opens with the time as it is, and says the rounding stays', async () => {
    const user = userEvent.setup();
    renderDialog();

    const dialog = await openDialog(user);

    expect(within(dialog).getByLabelText('Day')).toHaveValue('2026-12-07');
    expect(within(dialog).getByLabelText('Day')).toHaveAttribute('max', '2026-12-09');
    expect(within(dialog).getByLabelText('Hours')).toHaveValue(1);
    expect(within(dialog).getByLabelText('Minutes')).toHaveValue(15);
    expect(within(dialog).getByRole('textbox', { name: 'What was done' })).toHaveValue(
      'Looked into it.',
    );
    expect(within(dialog).getByRole('checkbox', { name: 'Counts' })).not.toBeChecked();
    expect(
      within(dialog).getByRole('checkbox', { name: 'Show to Adiutor Tests Alpha' }),
    ).toBeChecked();
    expect(dialog).toHaveTextContent(
      'The time stays rounded up to 15 minutes, as when it was logged.',
    );
    expect(within(dialog).queryByRole('combobox', { name: 'Who worked' })).not.toBeInTheDocument();
  });

  it('sends the time, its version and the fields', async () => {
    vi.mocked(changeTimeAction).mockResolvedValue({ ok: true, message: 'Time changed.' });
    const user = userEvent.setup();
    renderDialog();

    const dialog = await openDialog(user);
    const minutes = within(dialog).getByLabelText('Minutes');
    await user.clear(minutes);
    await user.type(minutes, '45');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Counts' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    // It closes only once the action has returned and React has rendered the result.
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(changeTimeAction).toHaveBeenCalledOnce();
    expect(sent()).toEqual({
      request: '142',
      time: TIME_ID,
      version: '2',
      day: '2026-12-07',
      hours: '1',
      minutes: '45',
      description: 'Looked into it.',
      counts: 'yes',
    });
  });

  it('sends the version it opened with, also after the page behind it was refreshed', async () => {
    vi.mocked(changeTimeAction).mockResolvedValue({ ok: false, message: 'Changed meanwhile.' });
    const user = userEvent.setup();
    const showAgain = renderDialog({ version: 2 });

    const dialog = await openDialog(user);
    // A refused save refreshes the page behind the dialog, which now holds the newer version.
    showAgain({ version: 3 });
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(changeTimeAction).toHaveBeenCalledOnce());
    expect(sent().version).toBe('2');

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    const reopened = await openDialog(user);
    await user.click(within(reopened).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(changeTimeAction).toHaveBeenCalledTimes(2));
    expect(sent().version).toBe('3');
  });

  it('keeps the time shown to the company while it still does not count', async () => {
    vi.mocked(changeTimeAction).mockResolvedValue({ ok: true, message: 'Time changed.' });
    const user = userEvent.setup();
    renderDialog();

    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(changeTimeAction).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({ shown: 'yes' });
    expect(sent()).not.toHaveProperty('counts');
  });

  it('lets staff Admins and Managers give the time to a colleague, whoever worked it to begin with', async () => {
    vi.mocked(changeTimeAction).mockResolvedValue({ ok: true, message: 'Time changed.' });
    const user = userEvent.setup();
    renderDialog({ workers: WORKERS });

    const dialog = await openDialog(user);
    const worker = within(dialog).getByRole('combobox', { name: 'Who worked' });
    expect(worker).toHaveTextContent('Sam Support');
    await user.click(worker);
    await user.click(screen.getByRole('option', { name: 'You' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(changeTimeAction).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({ worker: WORKERS[0].id });
  });

  it('keeps someone who is no longer among the choices, sending no one new', async () => {
    vi.mocked(changeTimeAction).mockResolvedValue({ ok: true, message: 'Time changed.' });
    const user = userEvent.setup();
    renderDialog({
      workers: WORKERS,
      values: {
        worker: KEEP_TIME_WORKER,
        keptWorker: 'Pat Former',
        day: '2026-12-07',
        minutes: 75,
        description: 'Looked into it.',
        counts: true,
        shown: false,
      },
    });

    const dialog = await openDialog(user);
    const worker = within(dialog).getByRole('combobox', { name: 'Who worked' });
    expect(worker).toHaveTextContent('Pat Former');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(changeTimeAction).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({ worker: KEEP_TIME_WORKER });
  });
});
