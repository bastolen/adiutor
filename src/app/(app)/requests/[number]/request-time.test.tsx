/**
 * @file Tests for the Time card of a request's page: nothing logged yet, the
 * total in its three wordings, each entry with its rounded time, what was
 * done, who and the day (and the time as typed when rounding changed it),
 * the badge for time that doesn't count, five entries until "Show all",
 * Log time only for those who may log, Change and Remove only on the time
 * the reader may correct, and the "Changed" mark with how the time was
 * logged and changed.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import type {
  CompanyTimeEntryView,
  CompanyTimeView,
  RequestDetail,
  RequestPerson,
  RequestTimeView,
  TimeEntryView,
  TimeVersionView,
} from '@/server/requests';

import RequestTime from './request-time';

vi.mock('./actions', () => ({
  logTimeAction: vi.fn(),
  changeTimeAction: vi.fn(),
  removeTimeAction: vi.fn(),
}));

/** Two staff members, one without a name. */
const SAM: RequestPerson = {
  userId: null,
  name: 'Sam Support',
  side: 'staff',
  isViewer: false,
  picture: null,
};
const NAMELESS: RequestPerson = { ...SAM, name: null };
/** A staff Admin. */
const ALEX: RequestPerson = { ...SAM, name: 'Alex Admin' };

/**
 * An entry of logged time: 20 minutes typed and rounded up to 30, counting.
 *
 * @param n - Which one, for its ID and what was done.
 * @param entry - What differs.
 * @returns The entry.
 */
function entryOf(n: number, entry: Partial<TimeEntryView> = {}): TimeEntryView {
  return {
    id: `019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6c${String(n).padStart(2, '0')}`,
    day: '2026-12-08',
    worker: SAM,
    minutes: 30,
    roundedMinutes: 30,
    rounding: 15,
    counts: true,
    shown: false,
    description: `Did thing ${n}.`,
    version: 1,
    mayChange: false,
    ...entry,
  };
}

/**
 * A version of logged time, as a change left it.
 *
 * @param version - What differs.
 * @returns The version.
 */
function versionOf(version: Partial<TimeVersionView> = {}): TimeVersionView {
  return {
    change: 'changed',
    by: ALEX,
    at: new Date('2026-12-08T14:30:00Z'),
    day: '2026-12-08',
    worker: SAM,
    minutes: 30,
    roundedMinutes: 30,
    counts: true,
    shown: false,
    description: 'Did thing 1.',
    ...version,
  };
}

/**
 * The time on a request, with totals worked out from its entries.
 *
 * @param entries - Its entries.
 * @param time - What differs.
 * @returns The time.
 */
function timeOf(entries: TimeEntryView[], time: Partial<RequestTimeView> = {}): RequestTimeView {
  return {
    audience: 'staff',
    entries,
    count: entries.length,
    totalMinutes: entries.reduce((sum, { roundedMinutes }) => sum + roundedMinutes, 0),
    countedMinutes: entries
      .filter(({ counts }) => counts)
      .reduce((sum, { roundedMinutes }) => sum + roundedMinutes, 0),
    mayLog: true,
    mayLogForOthers: false,
    countsByDefault: true,
    mayCount: true,
    rounding: 15,
    dayZone: 'Europe/Amsterdam',
    balance: null,
    ...time,
  };
}

/**
 * The request, with only what the card reads.
 *
 * @returns The request.
 */
function detailOf(): RequestDetail {
  return {
    number: 142,
    company: {
      id: 'c',
      name: 'Adiutor Tests Alpha',
      slug: 'adiutor-tests-alpha',
      deactivated: false,
    },
    staffName: 'Adiutor Tests',
  } as RequestDetail;
}

/**
 * Renders the card, which is an async server component.
 *
 * @param time - The request's time.
 * @param workers - Who time may be logged for.
 */
async function renderCard(
  time: RequestTimeView | CompanyTimeView,
  workers: Parameters<typeof RequestTime>[0]['workers'] = [],
) {
  render(await RequestTime({ detail: detailOf(), time, workers }));
}

/**
 * An entry of time as someone at the company sees it: 30 minutes, counting.
 *
 * @param n - Which one, for its ID and what was done.
 * @param entry - What differs.
 * @returns The entry.
 */
function companyEntryOf(
  n: number,
  entry: Partial<CompanyTimeEntryView> = {},
): CompanyTimeEntryView {
  return {
    id: `019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6d${String(n).padStart(2, '0')}`,
    day: '2026-12-08',
    worker: SAM,
    minutes: 30,
    counts: true,
    description: `Did thing ${n}.`,
    ...entry,
  };
}

/**
 * The time someone at the company sees, with what counts worked out from its entries.
 *
 * @param entries - Its entries.
 * @returns The time.
 */
function companyTimeOf(entries: CompanyTimeEntryView[]): CompanyTimeView {
  return {
    audience: 'company',
    entries,
    count: entries.length,
    countedMinutes: entries
      .filter(({ counts }) => counts)
      .reduce((sum, { minutes }) => sum + minutes, 0),
  };
}

describe('RequestTime', () => {
  it('says so when no time was logged, with Log time for those who may log', async () => {
    await renderCard(timeOf([]));

    expect(screen.getByRole('heading', { name: 'Time' })).toBeInTheDocument();
    expect(screen.getByText('No time logged yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log time' })).toBeInTheDocument();
  });

  it('offers no Log time to those who may only read', async () => {
    await renderCard(timeOf([entryOf(1)], { mayLog: false }));

    expect(screen.queryByRole('button', { name: 'Log time' })).not.toBeInTheDocument();
  });

  it('says all of the time counts when it does', async () => {
    await renderCard(timeOf([entryOf(1), entryOf(2, { roundedMinutes: 90, minutes: 90 })]));

    expect(screen.getByText('2 h logged, all of it counting.')).toBeInTheDocument();
  });

  it('says how much of the time counts when some of it does not', async () => {
    await renderCard(timeOf([entryOf(1), entryOf(2, { counts: false })]));

    expect(screen.getByText('1 h logged, of which 30 min counts.')).toBeInTheDocument();
  });

  it('says none of the time counts when none of it does', async () => {
    await renderCard(timeOf([entryOf(1, { counts: false })]));

    expect(screen.getByText('30 min logged, none of it counting.')).toBeInTheDocument();
  });

  it('says time on an internal request never counts', async () => {
    await renderCard(timeOf([entryOf(1, { counts: false })], { mayCount: false }));

    expect(
      screen.getByText('30 min logged. Time on internal requests never counts.'),
    ).toBeInTheDocument();
  });

  it('says what the company has left of its reserved hours, with a link to its Hours tab', async () => {
    await renderCard(timeOf([entryOf(1)], { balance: { left: 1080, level: 'enough' } }));

    const link = screen.getByRole('link', { name: 'reserved hours' });
    expect(link).toHaveAttribute('href', '/companies/adiutor-tests-alpha/hours');
    expect(link.closest('p')).toHaveTextContent(
      'Adiutor Tests Alpha has 18 h of reserved hours left.',
    );
  });

  it.each([
    [
      'low',
      { left: 60, level: 'low' as const },
      'Adiutor Tests Alpha has 1 h of reserved hours left, which is low.',
    ],
    [
      'over',
      { left: -90, level: 'usedUp' as const },
      'Adiutor Tests Alpha has used 1 h 30 min more than its reserved hours.',
    ],
    [
      'used up',
      { left: 0, level: 'usedUp' as const },
      'Adiutor Tests Alpha has no reserved hours left.',
    ],
    [
      'not started',
      { left: 0, level: 'none' as const },
      "Adiutor Tests Alpha's reserved hours haven't started yet.",
    ],
  ])(
    'says so when the reserved hours are %s, also before any time',
    async (_case, balance, text) => {
      await renderCard(timeOf([], { balance }));

      expect(screen.getByRole('link', { name: 'reserved hours' }).closest('p')).toHaveTextContent(
        text,
      );
    },
  );

  it('says nothing of reserved hours to those who may not read them', async () => {
    await renderCard(timeOf([entryOf(1)]));

    expect(screen.queryByRole('link', { name: 'reserved hours' })).not.toBeInTheDocument();
  });

  it('warns in Log time once the reserved hours are used up, and only then', async () => {
    const user = userEvent.setup();
    await renderCard(timeOf([], { balance: { left: 0, level: 'usedUp' } }));

    await user.click(screen.getByRole('button', { name: 'Log time' }));

    expect(within(screen.getByRole('dialog')).getByRole('status')).toHaveTextContent(
      'Adiutor Tests Alpha has no reserved hours left. The time is logged all the same.',
    );
  });

  it('does not warn in Log time while hours are left', async () => {
    const user = userEvent.setup();
    await renderCard(timeOf([], { balance: { left: 30, level: 'low' } }));

    await user.click(screen.getByRole('button', { name: 'Log time' }));

    expect(within(screen.getByRole('dialog')).queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows each entry with its rounded time, what was done, who worked it and the day', async () => {
    await renderCard(
      timeOf([
        entryOf(1),
        entryOf(2, { worker: NAMELESS, day: '2026-11-30', roundedMinutes: 120 }),
      ]),
    );

    const items = within(screen.getByRole('list', { name: 'Logged time' })).getAllByRole(
      'listitem',
    );
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('30 min');
    expect(items[0]).toHaveTextContent('Did thing 1.');
    expect(items[0]).toHaveTextContent('Sam Support, Tue, Dec 8, 2026');
    // Someone without a name is named by their side.
    expect(items[1]).toHaveTextContent('2 h');
    expect(items[1]).toHaveTextContent('Adiutor Tests, Mon, Nov 30, 2026');
  });

  it('shows the time as typed only where rounding changed it', async () => {
    await renderCard(timeOf([entryOf(1), entryOf(2, { minutes: 20 })]));

    expect(screen.getAllByText(/^Typed as /)).toHaveLength(1);
    expect(screen.getByText('Typed as 20 min')).toBeInTheDocument();
  });

  it('marks the time that does not count on a company request only', async () => {
    await renderCard(timeOf([entryOf(1), entryOf(2, { counts: false })]));

    expect(screen.getAllByText('Not counted')).toHaveLength(1);
    expect(screen.getByText('Not counted').closest('li')).toHaveTextContent('Did thing 2.');
  });

  it('marks the time shown to the company although it does not count', async () => {
    await renderCard(timeOf([entryOf(1), entryOf(2, { counts: false, shown: true })]));

    expect(screen.getAllByText('Shown to Adiutor Tests Alpha')).toHaveLength(1);
    expect(screen.getByText('Shown to Adiutor Tests Alpha').closest('li')).toHaveTextContent(
      'Did thing 2.',
    );
  });

  it('marks nothing as not counted on an internal request', async () => {
    await renderCard(timeOf([entryOf(1, { counts: false })], { mayCount: false }));

    expect(screen.queryByText('Not counted')).not.toBeInTheDocument();
  });

  it('shows five entries, then all of them when asked', async () => {
    await renderCard(timeOf([1, 2, 3, 4, 5, 6, 7].map((n) => entryOf(n))));

    expect(
      within(screen.getByRole('list', { name: 'Logged time' })).getAllByRole('listitem'),
    ).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Show all 7' })).toBeInTheDocument();
  });

  it('shows no Show all for five entries or fewer', async () => {
    await renderCard(timeOf([1, 2, 3, 4, 5].map((n) => entryOf(n))));

    expect(screen.queryByRole('button', { name: /^Show all/ })).not.toBeInTheDocument();
  });

  it('offers Change and Remove only on the time the reader may correct, saying which time', async () => {
    await renderCard(timeOf([entryOf(1, { mayChange: true }), entryOf(2)]));

    const [own, other] = within(screen.getByRole('list', { name: 'Logged time' })).getAllByRole(
      'listitem',
    );
    expect(
      within(defined(own, 'the own time')).getByRole('button', {
        name: 'Change 30 min by Sam Support on Tue, Dec 8, 2026',
      }),
    ).toBeInTheDocument();
    expect(
      within(defined(own, 'the own time')).getByRole('button', {
        name: 'Remove 30 min by Sam Support on Tue, Dec 8, 2026',
      }),
    ).toBeInTheDocument();
    expect(within(defined(other, 'the other time')).queryByRole('button')).not.toBeInTheDocument();
  });

  it('asks before removing time', async () => {
    const user = userEvent.setup();
    await renderCard(timeOf([entryOf(1, { mayChange: true })]));

    await user.click(
      screen.getByRole('button', { name: 'Remove 30 min by Sam Support on Tue, Dec 8, 2026' }),
    );

    const dialog = screen.getByRole('alertdialog', { name: 'Remove logged time?' });
    expect(dialog).toHaveTextContent(
      '30 min by Sam Support on Tue, Dec 8, 2026 no longer shows or counts.',
    );
    expect(within(dialog).getByRole('button', { name: 'Remove time' })).toBeInTheDocument();
  });

  it('marks nothing as changed on time that was never changed', async () => {
    await renderCard(timeOf([entryOf(1)]));

    expect(screen.queryByText('Changed')).not.toBeInTheDocument();
  });

  it('marks changed time, and shows how it was logged and changed, newest first', async () => {
    const user = userEvent.setup();
    await renderCard(
      timeOf([
        entryOf(1, {
          version: 2,
          versions: [
            versionOf(),
            versionOf({
              change: 'logged',
              by: SAM,
              at: new Date('2026-12-08T09:00:00Z'),
              minutes: 20,
              roundedMinutes: 30,
              counts: false,
              description: 'Did a thing.',
            }),
          ],
        }),
      ]),
    );

    await user.click(screen.getByRole('button', { name: 'Changed' }));

    const dialog = screen.getByRole('dialog', { name: 'Changes to this time' });
    expect(dialog).toHaveClass('max-w-xl');
    const versions = within(dialog).getAllByRole('listitem');
    expect(versions).toHaveLength(2);
    expect(versions[0]).toHaveTextContent('Alex Admin changed it on');
    expect(versions[0]).toHaveTextContent('Current');
    expect(versions[0]).toHaveTextContent('Did thing 1.');
    expect(versions[1]).toHaveTextContent('Sam Support logged it on');
    expect(versions[1]).not.toHaveTextContent('Current');
    expect(versions[1]).toHaveTextContent('Did a thing.');
    expect(versions[1]).toHaveTextContent('Not counted');
    expect(versions[1]).toHaveTextContent('Typed as 20 min');
  });

  describe('for someone at the company', () => {
    it('says how much is taken off the reserved hours, and shows each entry without controls', async () => {
      await renderCard(
        companyTimeOf([companyEntryOf(1), companyEntryOf(2, { minutes: 90, day: '2026-11-30' })]),
      );

      expect(screen.getByRole('heading', { name: 'Time' })).toBeInTheDocument();
      expect(
        screen.getByText(
          "The time worked on this request, the latest day first. Time that counts is taken off Adiutor Tests Alpha's reserved hours.",
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText("2 h of it is taken off Adiutor Tests Alpha's reserved hours."),
      ).toBeInTheDocument();
      const items = within(screen.getByRole('list', { name: 'Logged time' })).getAllByRole(
        'listitem',
      );
      expect(items[1]).toHaveTextContent('1 h 30 min');
      expect(items[1]).toHaveTextContent('Did thing 2.');
      expect(items[1]).toHaveTextContent('Sam Support, Mon, Nov 30, 2026');
      expect(screen.queryByRole('button')).not.toBeInTheDocument();
      expect(screen.queryByText(/^Typed as /)).not.toBeInTheDocument();
    });

    it('marks the time that does not count, and leaves it out of the total', async () => {
      await renderCard(
        companyTimeOf([companyEntryOf(1), companyEntryOf(2, { counts: false, minutes: 20 })]),
      );

      expect(
        screen.getByText("30 min of it is taken off Adiutor Tests Alpha's reserved hours."),
      ).toBeInTheDocument();
      expect(screen.getAllByText('Not counted')).toHaveLength(1);
      expect(screen.getByText('Not counted').closest('li')).toHaveTextContent('20 min');
    });

    it('says none of it is taken off when none of it counts', async () => {
      await renderCard(companyTimeOf([companyEntryOf(1, { counts: false })]));

      expect(
        screen.getByText("None of it is taken off Adiutor Tests Alpha's reserved hours."),
      ).toBeInTheDocument();
    });
  });
});
