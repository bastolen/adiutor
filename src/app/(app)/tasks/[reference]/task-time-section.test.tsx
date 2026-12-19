/**
 * @file Tests for the Time section of a task's Description card: nothing
 * while no time is logged; how much there is, against the estimate and how
 * far over it, beside its name; each line with how long, who worked it, the
 * day, a mark when it was corrected and what was done; the first few lines
 * and "Show all"; "Log time" and each line's "⋯" menu (Change, Remove) only
 * for whoever may; the dialog that logs (with who worked it only for whoever
 * may log for others, and what it sends); and Dutch and Spanish.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import type { TaskTimeEntryView, TaskView } from '@/server/tasks';

import renderInLocale from '../../../../../tests/i18n/render';
import { TaskSections } from './task-sections';
import type { TaskTimeWorker } from './task-time-fields';
import TaskTimeSection, { TIME_SHOWN } from './task-time-section';
import { changeTaskTimeAction, logTaskTimeAction, removeTaskTimeAction } from './time-actions';

vi.mock('./time-actions', () => ({
  logTaskTimeAction: vi.fn(),
  changeTaskTimeAction: vi.fn(),
  removeTaskTimeAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(logTaskTimeAction).mockReset();
  vi.mocked(changeTaskTimeAction).mockReset();
  vi.mocked(removeTaskTimeAction).mockReset();
});

/**
 * One entry of time.
 *
 * @param id - Its ID.
 * @param entry - What differs from an hour and a half by Sam on 12 December.
 * @returns The entry.
 */
function entryOf(id: string, entry: Partial<TaskTimeEntryView> = {}): TaskTimeEntryView {
  return {
    id,
    version: 1,
    worker: { userId: null, name: 'Sam Support', staff: true, isViewer: false, picture: null },
    day: '2026-12-12',
    minutes: 90,
    description: 'Drew the banner',
    changed: false,
    mayChange: false,
    ...entry,
  };
}

/** Two entries: the latest day first. */
const ENTRIES = [
  entryOf('t2', { minutes: 110, description: 'Picked the photos', day: '2026-12-14' }),
  entryOf('t1'),
];

/**
 * A task as its page loads it.
 *
 * @param time - What differs from two entries, 3 h 20 min in all, and nothing to log with.
 * @param estimateMinutes - Its estimate, or `null`.
 * @returns The task.
 */
function taskOf(time: Partial<TaskView['time']> = {}, estimateMinutes: number | null = null) {
  const entries = time.entries ?? ENTRIES;
  return {
    reference: 'WR-12',
    estimateMinutes,
    time: {
      entries,
      totalMinutes: entries.reduce((sum, { minutes }) => sum + minutes, 0),
      mayLog: false,
      mayLogForOthers: false,
      ...time,
    },
  } as TaskView;
}

/**
 * The section, as the page has it inside `TaskSections`.
 *
 * @param task - The task.
 * @param workers - Who else the reader may log time for.
 * @param logs - Whether the page offers "Log time" (not once the task is full).
 * @returns The element.
 */
const section = (task: TaskView, workers: TaskTimeWorker[] = [], logs = true): ReactElement => (
  <TaskSections>
    <TaskTimeSection task={task} workers={workers} logs={logs} />
  </TaskSections>
);

describe('TaskTimeSection', () => {
  it('shows nothing while no time is logged, whoever reads it', () => {
    const { container, rerender } = render(section(taskOf({ entries: [] })));
    expect(container).toBeEmptyDOMElement();
    rerender(section(taskOf({ entries: [], mayLog: true })));
    expect(container).toBeEmptyDOMElement();
  });

  it('says how much time is logged beside its name, with each line calm', () => {
    render(section(taskOf()));

    const group = screen.getByRole('group', { name: 'Time' });
    const heading = within(group).getByRole('button', { name: /^Time/ });
    expect(heading).toHaveAttribute('aria-expanded', 'true');
    expect(heading).toHaveTextContent('3 h 20 min logged');
    const [latest, earlier] = within(
      screen.getByRole('list', { name: 'Logged time' }),
    ).getAllByRole('listitem');
    expect(latest).toHaveTextContent('1 h 50 min');
    expect(latest).toHaveTextContent('Sam Support');
    expect(latest).toHaveTextContent('Mon, Dec 14, 2026');
    expect(latest).toHaveTextContent('Picked the photos');
    expect(earlier).toHaveTextContent('1 h 30 min');
    expect(earlier).toHaveTextContent('Sat, Dec 12, 2026');
    expect(earlier).not.toHaveTextContent('Changed');
    // Nothing to log and nothing to change: only the fold.
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it.each([
    [300, '3 h 20 min of 5 h estimated'],
    [60, '3 h 20 min of 1 h estimated, 2 h 20 min over'],
  ])('says how it stands against an estimate of %i minutes', (estimate, note) => {
    render(section(taskOf({}, estimate)));

    expect(screen.getByRole('button', { name: /^Time/ })).toHaveTextContent(note);
  });

  it('marks time that was corrected', () => {
    render(section(taskOf({ entries: [entryOf('t1', { changed: true })] })));

    expect(screen.getByRole('listitem')).toHaveTextContent('Changed');
  });

  it('shows the first few lines, then the rest when asked', async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: TIME_SHOWN + 2 }, (_, index) =>
      entryOf(`t${index}`, { description: `Line ${index}` }),
    );
    render(section(taskOf({ entries: many })));

    expect(screen.getAllByRole('listitem')).toHaveLength(TIME_SHOWN);
    await user.click(screen.getByRole('button', { name: `Show all ${many.length}` }));
    expect(screen.getAllByRole('listitem')).toHaveLength(many.length);
  });

  it('gives a menu only to the lines that may be changed', async () => {
    const user = userEvent.setup();
    render(
      section(
        taskOf({
          entries: [entryOf('t2', { mayChange: true }), entryOf('t1')],
        }),
      ),
    );

    const menus = screen.getAllByRole('button', { name: /^Actions for/ });
    expect(menus).toHaveLength(1);
    expect(menus[0]).toHaveAccessibleName(
      'Actions for 1 h 30 min by Sam Support on Sat, Dec 12, 2026',
    );
    await user.click(defined(menus[0], 'the menu'));
    expect(screen.getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual([
      'Change…',
      'Remove…',
    ]);
  });

  it('changes a line in a dialog that starts from it and sends its version', async () => {
    vi.mocked(changeTaskTimeAction).mockResolvedValue({ ok: true, message: 'Time changed.' });
    const user = userEvent.setup();
    render(section(taskOf({ entries: [entryOf('t1', { version: 3, mayChange: true })] })));

    const menu = screen.getByRole('button', { name: /^Actions for/ });
    await user.click(menu);
    await user.click(screen.getByRole('menuitem', { name: 'Change…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change logged time' });
    expect(within(dialog).getByLabelText('Day')).toHaveValue('2026-12-12');
    expect(within(dialog).getByRole('spinbutton', { name: 'Hours' })).toHaveValue(1);
    expect(within(dialog).getByRole('spinbutton', { name: 'Minutes' })).toHaveValue(30);
    expect(within(dialog).getByRole('textbox', { name: /What was done/ })).toHaveValue(
      'Drew the banner',
    );
    // The worker never changes.
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(changeTaskTimeAction).toHaveBeenCalledOnce());
    const [, data] = defined(vi.mocked(changeTaskTimeAction).mock.calls.at(-1), 'the call');
    expect(Object.fromEntries(data)).toEqual({
      task: 'WR-12',
      time: 't1',
      version: '3',
      day: '2026-12-12',
      hours: '1',
      minutes: '30',
      description: 'Drew the banner',
    });
  });

  it('keeps sending the version the dialog opened with after the page shows a newer one', async () => {
    vi.mocked(changeTaskTimeAction).mockResolvedValue({ ok: false, message: 'Changed meanwhile.' });
    const user = userEvent.setup();
    const { rerender } = render(
      section(taskOf({ entries: [entryOf('t1', { version: 3, mayChange: true })] })),
    );

    await user.click(screen.getByRole('button', { name: /^Actions for/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Change…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Change logged time' });
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(changeTaskTimeAction).toHaveBeenCalledOnce());

    // The refusal refreshed the page behind the dialog: the entry is at version 4 now.
    rerender(section(taskOf({ entries: [entryOf('t1', { version: 4, mayChange: true })] })));
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(changeTaskTimeAction).toHaveBeenCalledTimes(2));
    const versions = vi
      .mocked(changeTaskTimeAction)
      .mock.calls.map(([, data]) => Object.fromEntries(data).version);
    expect(versions).toEqual(['3', '3']);
  });

  it('offers no Log time once the task holds as many entries as it may', () => {
    render(section(taskOf({ mayLog: true }), [], false));

    expect(screen.queryByRole('button', { name: 'Log time' })).not.toBeInTheDocument();
  });

  it('asks before it removes a line, and sends its version', async () => {
    vi.mocked(removeTaskTimeAction).mockResolvedValue({ ok: true, message: 'Time removed.' });
    const user = userEvent.setup();
    render(section(taskOf({ entries: [entryOf('t1', { version: 2, mayChange: true })] })));

    await user.click(screen.getByRole('button', { name: /^Actions for/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Remove…' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove logged time?' });
    expect(dialog).toHaveTextContent('1 h 30 min by Sam Support on Sat, Dec 12, 2026');
    expect(removeTaskTimeAction).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Remove time' }));

    await waitFor(() => expect(removeTaskTimeAction).toHaveBeenCalledOnce());
    const [, data] = defined(vi.mocked(removeTaskTimeAction).mock.calls.at(-1), 'the call');
    expect(Object.fromEntries(data)).toEqual({ task: 'WR-12', time: 't1', version: '2' });
  });

  it('says why a removal was refused once its confirmation has closed', async () => {
    vi.mocked(removeTaskTimeAction).mockResolvedValue({ ok: false, message: 'Changed meanwhile.' });
    const user = userEvent.setup();
    render(section(taskOf({ entries: [entryOf('t1', { version: 2, mayChange: true })] })));

    await user.click(screen.getByRole('button', { name: /^Actions for/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Remove…' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove logged time?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove time' }));

    // Beside the line's menu button, with no dialog open: so the words may not name one.
    expect(await screen.findByRole('alert')).toHaveTextContent('Changed meanwhile.');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('logs time from Log time, who worked it only for whoever may log for others', async () => {
    vi.mocked(logTaskTimeAction).mockResolvedValue({ ok: true, message: 'Time logged.' });
    const user = userEvent.setup();
    const { rerender } = render(section(taskOf({ mayLog: true })));

    const log = screen.getByRole('button', { name: 'Log time' });
    await user.click(log);
    const dialog = await screen.findByRole('dialog', { name: 'Log time' });
    // Their own time only: no choice of who.
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText('Day')).toHaveAttribute('max');
    await user.type(within(dialog).getByRole('spinbutton', { name: 'Hours' }), '2');
    await user.type(within(dialog).getByRole('textbox', { name: /What was done/ }), 'Reviewed it');
    await user.click(within(dialog).getByRole('button', { name: 'Log time' }));

    await waitFor(() => expect(logTaskTimeAction).toHaveBeenCalledOnce());
    const [, data] = defined(vi.mocked(logTaskTimeAction).mock.calls.at(-1), 'the call');
    expect(Object.fromEntries(data)).toMatchObject({
      task: 'WR-12',
      hours: '2',
      minutes: '',
      description: 'Reviewed it',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(log).toHaveFocus());

    rerender(
      section(taskOf({ mayLog: true, mayLogForOthers: true }), [
        { key: 'pat-key', name: 'Pat Client', isViewer: false },
        { key: 'casey-key', name: 'Casey Client', isViewer: true },
      ]),
    );
    await user.click(screen.getByRole('button', { name: 'Log time' }));
    const again = await screen.findByRole('dialog', { name: 'Log time' });
    const who = within(again).getByRole('combobox', { name: 'Who worked' });
    expect(who).toHaveTextContent('You');
    await user.click(who);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'You',
      'Pat Client',
    ]);
    // "You" is the reader's own key, which logs their own time; choosing Pat sends Pat's.
    await user.click(screen.getByRole('option', { name: 'Pat Client' }));
    await user.type(within(again).getByRole('spinbutton', { name: 'Hours' }), '1');
    await user.type(within(again).getByRole('textbox', { name: /What was done/ }), 'Helped out');
    await user.click(within(again).getByRole('button', { name: 'Log time' }));
    await waitFor(() => expect(logTaskTimeAction).toHaveBeenCalledTimes(2));
    const [, forPat] = defined(vi.mocked(logTaskTimeAction).mock.calls.at(-1), 'the call');
    expect(Object.fromEntries(forPat)).toMatchObject({
      worker: 'pat-key',
      description: 'Helped out',
    });
  });

  it('refuses nothing quietly: a refusal stays in the dialog, with what was typed', async () => {
    vi.mocked(logTaskTimeAction).mockResolvedValue({ ok: false, message: 'Enter a time.' });
    const user = userEvent.setup();
    render(section(taskOf({ mayLog: true })));

    await user.click(screen.getByRole('button', { name: 'Log time' }));
    const dialog = await screen.findByRole('dialog', { name: 'Log time' });
    await user.type(within(dialog).getByRole('textbox', { name: /What was done/ }), 'Reviewed it');
    await user.click(within(dialog).getByRole('button', { name: 'Log time' }));

    expect(await within(dialog).findByText('Enter a time.')).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: /What was done/ })).toHaveValue(
      'Reviewed it',
    );
  });

  it.each([
    ['nl-NL', 'Tijd', '3 u 20 min van 5 u geschat'],
    ['es-ES', 'Tiempo', '3 h 20 min de una estimación de 5 h'],
  ] as const)('speaks %s', (locale, title, note) => {
    renderInLocale(locale, section(taskOf({}, 300)));

    const heading = within(screen.getByRole('group', { name: title })).getByRole('button', {
      name: new RegExp(`^${title}`),
    });
    expect(heading).toHaveTextContent(note);
  });
});
