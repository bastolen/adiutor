/**
 * @file What the tests of the cards next to a request share: a request as its
 * page loads it, and the value a card shows beside or below a name.
 */
import { screen } from '@testing-library/react';

import type { RequestDetail } from '@/server/requests';

/**
 * A request as its page loads it.
 *
 * @param detail - What differs from an open bug a Client raised, as a Client sees it.
 * @returns The request.
 */
export function detailOf(detail: Partial<RequestDetail> = {}): RequestDetail {
  return {
    id: '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b',
    number: 142,
    prefix: 'AD',
    title: 'The printer is broken',
    description: { text: 'It prints blank pages.', format: 'plain' },
    files: [],
    type: 'bug',
    typeName: 'Bug',
    status: 'open',
    reopenedAt: null,
    priority: null,
    tags: null,
    fields: [],
    links: null,
    mergedInto: null,
    via: null,
    ratingsOn: false,
    rating: null,
    raisedBy: {
      userId: null,
      name: 'Casey Client',
      side: 'company',
      isViewer: true,
      picture: null,
    },
    assignees: [],
    subscribers: [],
    subscribed: false,
    createdAt: new Date('2026-11-13T09:00:00Z'),
    firstResponseAt: null,
    deadlines: { slaName: null, deadlines: [] },
    lastActivityAt: new Date('2026-11-13T11:55:00Z'),
    company: {
      id: 'company',
      name: 'Adiutor Tests Alpha',
      slug: 'adiutor-tests-alpha',
      deactivated: false,
    },
    permissions: new Set(),
    audience: 'contributor',
    staffName: 'Adiutor Tests',
    activity: { order: 'oldest', groups: null },
    entries: [],
    earlierEntries: 0,
    earlierChunks: 0,
    time: null,
    ...detail,
  };
}

/**
 * The value shown for a detail.
 *
 * @param term - The detail's name, e.g. "Status".
 * @returns The element with its value.
 */
export function valueOf(term: string): HTMLElement {
  const name = screen.getByText(term, { selector: 'dt' });
  const value = name.nextElementSibling;
  if (!(value instanceof HTMLElement)) {
    throw new Error(`"${term}" has no value`);
  }
  return value;
}
