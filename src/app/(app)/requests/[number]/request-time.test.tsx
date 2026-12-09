/**
 * @file Tests for the Time card of a request's page: nothing logged yet, the
 * total in its three wordings, each entry with its rounded time, what was
 * done, who and the day (and the time as typed when rounding changed it),
 * the badge for time that doesn't count, five entries until "Show all", and
 * Log time only for those who may log.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type {
  RequestDetail,
  RequestPerson,
  RequestTimeView,
  TimeEntryView,
} from '@/server/requests';

import RequestTime from './request-time';

vi.mock('./actions', () => ({ logTimeAction: vi.fn() }));

/** Two staff members, one without a name. */
const SAM: RequestPerson = {
  userId: null,
  name: 'Sam Support',
  side: 'staff',
  isViewer: false,
  picture: null,
};
const NAMELESS: RequestPerson = { ...SAM, name: null };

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
    description: `Did thing ${n}.`,
    ...entry,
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
  time: RequestTimeView,
  workers: Parameters<typeof RequestTime>[0]['workers'] = [],
) {
  render(await RequestTime({ detail: detailOf(), time, workers }));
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
});
