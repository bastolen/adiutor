/**
 * @file Tests for the Dates and deadlines card of a request's page, called
 * Dates on a request without deadlines.
 */
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RequestDeadlineView } from '@/server/requests';

import { testLocale } from '../../../../../tests/i18n/next-intl-mocks';
import RequestDates from './request-dates';
import { detailOf, valueOf } from './test-helpers';

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-11-13T12:00:00Z'), toFake: ['Date'] });
  return () => vi.useRealTimers();
});

/**
 * Renders the card, which is an async server component.
 *
 * @param props - Its props.
 */
async function renderDates(props: Parameters<typeof RequestDates>[0]) {
  render(await RequestDates(props));
}

describe('RequestDates', () => {
  it('says when the request was raised and last had activity, without any control', async () => {
    await renderDates({ detail: detailOf() });

    // Without deadlines, the card's title names none.
    expect(screen.getByRole('heading', { level: 2, name: 'Dates' })).toBeInTheDocument();
    expect(valueOf('Raised')).toHaveTextContent('Nov 13, 2026, 9:00 AM');
    expect(valueOf('Last activity')).toHaveTextContent('5 minutes ago');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says how long the staff took to reply first, with the moment itself on hover', async () => {
    await renderDates({
      detail: detailOf({ firstResponseAt: new Date('2026-11-13T11:00:00Z') }),
    });

    const response = within(valueOf('First response')).getByText('2 hours after it was raised');
    expect(response).toHaveAttribute('title', 'Nov 13, 2026, 11:00 AM');
    expect(response).toHaveAttribute('datetime', '2026-11-13T11:00:00.000Z');
  });

  it('says the staff have not replied yet', async () => {
    await renderDates({ detail: detailOf() });

    expect(valueOf('First response')).toHaveTextContent('Not yet');
  });

  it('has no first response for a request the staff raised themselves', async () => {
    await renderDates({
      detail: detailOf({
        raisedBy: {
          userId: null,
          name: 'Sam Support',
          side: 'staff',
          isViewer: false,
          picture: null,
        },
      }),
    });

    expect(screen.queryByText('First response')).not.toBeInTheDocument();
  });

  it('has a first response for a request the staff raised for someone', async () => {
    await renderDates({
      detail: detailOf({
        raisedOnBehalf: {
          userId: null,
          name: 'Sam Support',
          side: 'staff',
          isViewer: false,
          picture: null,
        },
      }),
    });

    expect(valueOf('First response')).toHaveTextContent('Not yet');
  });

  it.each([
    ['nl-NL', 'Datums', 'Eerste reactie', '2 uur na het indienen'],
    ['es-ES', 'Fechas', 'Primera respuesta', '2 horas después de crearla'],
  ] as const)('speaks %s', async (locale, heading, firstResponse, after) => {
    testLocale.current = locale;
    await renderDates({
      detail: detailOf({ firstResponseAt: new Date('2026-11-13T11:00:00Z') }),
    });

    expect(screen.getByRole('heading', { level: 2, name: heading })).toBeInTheDocument();
    expect(valueOf(firstResponse)).toHaveTextContent(after);
  });
});

describe('the deadlines in RequestDates', () => {
  /** A deadline as the service gives it: a 4-hour response on all days, running. */
  const RESPONSE: RequestDeadlineView = {
    kind: 'response',
    status: 'on_track',
    dueAt: new Date('2026-11-13T13:00:00Z'),
    remainingSeconds: null,
    targetMinutes: 240,
    counting: 'all_days',
    decidedAt: null,
  };

  it('names the SLA and says when a running deadline is due, with a label once it gets close', async () => {
    await renderDates({
      detail: detailOf({
        deadlines: {
          slaName: 'Standard',
          deadlines: [
            RESPONSE,
            {
              ...RESPONSE,
              kind: 'resolution',
              status: 'due_soon',
              dueAt: new Date('2026-11-13T14:00:00Z'),
            },
          ],
        },
      }),
    });

    expect(
      screen.getByRole('heading', { level: 2, name: 'Dates and deadlines' }),
    ).toBeInTheDocument();
    expect(valueOf('SLA')).toHaveTextContent('Standard');
    expect(valueOf('Response')).toHaveTextContent('Due Nov 13, 2026, 1:00 PM');
    expect(valueOf('Response')).not.toHaveTextContent('Due soon');
    expect(valueOf('Resolution')).toHaveTextContent('Due soonDue Nov 13, 2026, 2:00 PM');
  });

  it('says how much counted time a paused deadline has left or is over, and how met and missed ones went', async () => {
    await renderDates({
      detail: detailOf({
        deadlines: {
          slaName: 'Standard',
          deadlines: [
            { ...RESPONSE, status: 'met', dueAt: null, remainingSeconds: 2 * 3600 + 40 * 60 },
            {
              ...RESPONSE,
              kind: 'resolution',
              status: 'paused',
              dueAt: null,
              remainingSeconds: 90 * 60,
            },
          ],
        },
      }),
    });
    expect(valueOf('Response')).toHaveTextContent('Met in 1 h 20 min');
    expect(valueOf('Resolution')).toHaveTextContent('Paused1 h 30 min left');
  });

  it('says how far over a missed or paused deadline went, and when one no longer applies', async () => {
    await renderDates({
      detail: detailOf({
        deadlines: {
          slaName: 'Standard',
          deadlines: [
            { ...RESPONSE, status: 'missed', dueAt: null, remainingSeconds: -45 * 60 },
            { ...RESPONSE, kind: 'resolution', status: 'ended', dueAt: null },
          ],
        },
      }),
    });
    expect(valueOf('Response')).toHaveTextContent('Missed45 min over');
    expect(valueOf('Resolution')).toHaveTextContent('No longer applies');
  });

  it('shows no SLA or deadline rows for a request without deadlines', async () => {
    await renderDates({ detail: detailOf() });

    expect(screen.queryByText('SLA', { selector: 'dt' })).not.toBeInTheDocument();
    expect(screen.queryByText('Response', { selector: 'dt' })).not.toBeInTheDocument();
  });
});
