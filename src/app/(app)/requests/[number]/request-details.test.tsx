/**
 * @file Tests for the Details card of a request's page.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RequestDeadlineView } from '@/server/requests';

import { testLocale } from '../../../../../tests/i18n/next-intl-mocks';
import RequestDetails from './request-details';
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
async function renderDetails(props: Parameters<typeof RequestDetails>[0]) {
  render(await RequestDetails(props));
}

describe('RequestDetails', () => {
  it('shows what a company user may know about the request, without a priority', async () => {
    await renderDetails({ detail: detailOf() });

    expect(screen.getByRole('heading', { level: 2, name: 'Details' })).toBeInTheDocument();
    expect(valueOf('Status')).toHaveTextContent('Open');
    expect(valueOf('Type')).toHaveTextContent('Bug');
    expect(
      within(valueOf('Company')).getByRole('link', { name: 'Adiutor Tests Alpha' }),
    ).toHaveAttribute('href', '/companies/adiutor-tests-alpha');
    expect(valueOf('Raised by')).toHaveTextContent('Casey Client');
    expect(valueOf('Raised by')).toHaveTextContent('You');
    expect(screen.queryByText('Priority')).not.toBeInTheDocument();
    // A company user's request carries no tags, so there's no row for them.
    expect(screen.queryByText('Tags')).not.toBeInTheDocument();
  });

  it('names an internal request Internal in the Company row, without a link to a company', async () => {
    await renderDetails({ detail: detailOf({ company: null, audience: 'staff' }) });

    expect(valueOf('Company')).toHaveTextContent('Internal');
    expect(within(valueOf('Company')).queryByRole('link')).not.toBeInTheDocument();
  });

  it('lists everyone it is assigned to, without the staff label, to everyone on the request', async () => {
    await renderDetails({
      detail: detailOf({
        assignees: [
          { userId: null, name: 'Morgan Manager', side: 'staff', isViewer: false, picture: null },
          { userId: null, name: 'Sam Support', side: 'staff', isViewer: false, picture: null },
        ],
      }),
    });

    const people = within(valueOf('Assigned to')).getAllByRole('listitem');
    // Each with their avatar; only staff are assigned, so nothing labels them as such.
    expect(people.map((item) => item.textContent)).toEqual(['MMMorgan Manager', 'SSSam Support']);
    expect(within(people[0] ?? document.body).getByText('MM')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    // Company users get no IDs, so no names link to a user's page.
    expect(within(valueOf('Assigned to')).queryByRole('link')).not.toBeInTheDocument();
  });

  it('says nobody is assigned yet', async () => {
    await renderDetails({ detail: detailOf() });

    expect(valueOf('Assigned to')).toHaveTextContent('Not assigned yet');
    expect(within(valueOf('Assigned to')).queryByRole('list')).not.toBeInTheDocument();
  });

  it('links the staff to the page of each person assigned, with the buttons that change them', async () => {
    await renderDetails({
      detail: detailOf({
        audience: 'staff',
        assignees: [
          { userId: 'sam-id', name: 'Sam Support', side: 'staff', isViewer: false, picture: null },
        ],
      }),
      assignToMe: <button type="button">Assign to me</button>,
      changeAssignees: <button type="button">Change assignees</button>,
    });

    expect(
      within(valueOf('Assigned to')).getByRole('link', { name: 'Sam Support' }),
    ).toHaveAttribute('href', '/admin/users/sam-id');
    expect(
      within(valueOf('Assigned to'))
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Change assignees', 'Assign to me']);
  });

  it('shows a reader at the company the subscribers from their company as avatars, with their names behind them', async () => {
    const user = userEvent.setup();
    await renderDetails({
      detail: detailOf({
        subscribers: [
          { userId: null, name: 'Casey Client', side: 'company', isViewer: true, picture: null },
          { userId: null, name: 'Wim Watcher', side: 'company', isViewer: false, picture: null },
        ],
        subscribed: true,
      }),
    });

    // Avatars only, each with the name on hover; the names are behind the button.
    const button = within(valueOf('Subscribers')).getByRole('button', {
      name: 'Show the 2 subscribers',
    });
    expect([...button.querySelectorAll('[title]')].map((avatar) => avatar.textContent)).toEqual([
      'CC',
      'WW',
    ]);
    expect(valueOf('Subscribers')).not.toHaveTextContent('Casey Client');

    await user.click(button);

    const people = within(screen.getByRole('dialog', { name: 'Subscribers' })).getAllByRole(
      'listitem',
    );
    expect(people).toHaveLength(2);
    expect(people[0]).toHaveTextContent('Casey Client');
    expect(people[0]).toHaveTextContent('You');
    expect(people[1]).toHaveTextContent('Wim Watcher');
    expect(within(screen.getByRole('dialog')).queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows the staff every subscriber by name, with a link each and no label for the staff', async () => {
    const user = userEvent.setup();
    await renderDetails({
      detail: detailOf({
        audience: 'staff',
        permissions: new Set(['requests:view', 'requests:view-internal']),
        subscribers: [
          {
            userId: 'casey',
            name: 'Casey Client',
            side: 'company',
            isViewer: false,
            picture: null,
          },
          { userId: 'fenna', name: 'Fenna Finance', side: 'staff', isViewer: false, picture: null },
        ],
      }),
    });

    await user.click(screen.getByRole('button', { name: 'Show the 2 subscribers' }));

    const panel = screen.getByRole('dialog', { name: 'Subscribers' });
    expect(within(panel).getByRole('link', { name: 'Fenna Finance' })).toHaveAttribute(
      'href',
      '/admin/users/fenna',
    );
    expect(within(panel).getByRole('link', { name: 'Casey Client' })).toHaveAttribute(
      'href',
      '/admin/users/casey',
    );
    // Names only: nothing labels who is on the staff.
    expect(panel).not.toHaveTextContent('Adiutor Tests');
  });

  it('shows at most four avatars, then how many more subscribers there are', async () => {
    const user = userEvent.setup();
    const names = ['Anna Admin', 'Bo Baker', 'Casey Client', 'Dee Doe', 'Eli East', 'Fay Field'];
    await renderDetails({
      detail: detailOf({
        subscribers: names.map((name) => ({
          userId: null,
          name,
          side: 'company' as const,
          isViewer: false,
          picture: null,
        })),
      }),
    });

    const button = within(valueOf('Subscribers')).getByRole('button', {
      name: 'Show the 6 subscribers',
    });
    expect([...button.querySelectorAll('[title]')].map((avatar) => avatar.textContent)).toEqual([
      'AA',
      'BB',
      'CC',
      'DD',
    ]);
    expect(button).toHaveTextContent('+2');

    // Everyone is behind it, also the ones without an avatar in the row.
    await user.click(button);
    expect(
      within(screen.getByRole('dialog', { name: 'Subscribers' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent?.replace(/^[A-Z]{2}/, '')),
    ).toEqual(names);
  });

  it('says one subscriber as one', async () => {
    await renderDetails({
      detail: detailOf({
        subscribers: [
          { userId: null, name: 'Casey Client', side: 'company', isViewer: false, picture: null },
        ],
      }),
    });

    expect(screen.getByRole('button', { name: 'Show the 1 subscriber' })).toBeInTheDocument();
  });

  it('says nobody is subscribed: at the company to its readers, at all to the staff', async () => {
    await renderDetails({ detail: detailOf() });
    expect(valueOf('Subscribers')).toHaveTextContent('Nobody at Adiutor Tests Alpha yet');
    expect(within(valueOf('Subscribers')).queryByRole('list')).not.toBeInTheDocument();
  });

  it('says nobody at all is subscribed to the staff, with the buttons that change it', async () => {
    await renderDetails({
      detail: detailOf({
        audience: 'staff',
        permissions: new Set(['requests:view', 'requests:view-internal']),
      }),
      subscription: <button type="button">Subscribe</button>,
      changeSubscribers: <button type="button">Change subscribers</button>,
    });

    expect(valueOf('Subscribers')).toHaveTextContent('Nobody yet');
    expect(valueOf('Subscribers')).not.toHaveTextContent('Adiutor Tests Alpha');
    expect(
      within(valueOf('Subscribers'))
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Change subscribers', 'Subscribe']);
  });

  it('shows the staff the priority, under its own name', async () => {
    await renderDetails({ detail: detailOf({ priority: 'high', audience: 'staff' }) });

    expect(valueOf('Priority')).toHaveTextContent('High');
    expect(valueOf('Priority')).not.toHaveTextContent('High priority');
  });

  it('shows the staff the request’s tags as badges, with their button', async () => {
    await renderDetails({
      detail: detailOf({
        audience: 'staff',
        tags: [
          { key: 'billing', name: 'Billing', tone: 'blue', archived: false },
          { key: 'legacy', name: 'Legacy', tone: 'grey', archived: true },
        ],
      }),
      changeTags: <button type="button">Change tags</button>,
    });

    const tags = within(valueOf('Tags')).getByRole('list', { name: 'Tags' });
    expect(
      within(tags)
        .getAllByRole('listitem')
        .map((tag) => tag.textContent),
    ).toEqual(['Billing', 'Legacy']);
    expect(within(tags).getByText('Billing').parentElement).toHaveClass('bg-tag-blue-soft');
    expect(
      within(valueOf('Tags')).getByRole('button', { name: 'Change tags' }),
    ).toBeInTheDocument();
  });

  it('tells the staff a request has no tags', async () => {
    await renderDetails({ detail: detailOf({ audience: 'staff', tags: [] }) });

    expect(valueOf('Tags')).toHaveTextContent('No tags');
    expect(within(valueOf('Tags')).queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows a done request’s rating to every reader, with its comment and who gave it', async () => {
    await renderDetails({
      detail: detailOf({
        status: 'done',
        audience: 'staff',
        ratingsOn: true,
        rating: {
          stars: 4,
          comment: 'Quick and clear.',
          ratedAt: new Date('2026-11-13T10:00:00Z'),
          by: {
            userId: null,
            name: 'Casey Client',
            side: 'company',
            isViewer: false,
            picture: null,
          },
        },
      }),
    });

    expect(within(valueOf('Rating')).getByRole('img', { name: '4 of 5 stars' })).toBeVisible();
    expect(valueOf('Rating')).toHaveTextContent('Quick and clear.');
    expect(valueOf('Rating')).toHaveTextContent('By Casey Client');
  });

  it('offers a request without a rating to whoever may rate it, and hides it from the rest', async () => {
    const { unmount } = render(
      await RequestDetails({
        detail: detailOf({ status: 'done', ratingsOn: true }),
        ratingControls: <button type="button">Rate this request</button>,
      }),
    );

    expect(valueOf('Rating')).toHaveTextContent('Not rated yet');
    expect(
      within(valueOf('Rating')).getByRole('button', { name: 'Rate this request' }),
    ).toBeVisible();
    unmount();

    await renderDetails({ detail: detailOf({ status: 'done', ratingsOn: true }) });
    expect(screen.queryByText('Rating', { selector: 'dt' })).not.toBeInTheDocument();
  });

  it('says a request was reopened, next to its status', async () => {
    await renderDetails({ detail: detailOf({ reopenedAt: new Date('2026-11-13T10:00:00Z') }) });

    expect(valueOf('Status')).toHaveTextContent('Open');
    expect(valueOf('Status')).toHaveTextContent('Reopened');
  });

  it('words a waiting request for whoever reads it', async () => {
    await renderDetails({ detail: detailOf({ status: 'waiting', audience: 'follower' }) });

    expect(valueOf('Status')).toHaveTextContent('Waiting for your company');
  });

  it('says who raised a request for someone', async () => {
    await renderDetails({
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

    // The Client reads the page.
    expect(valueOf('Raised by')).toHaveTextContent('Casey Client');
    expect(valueOf('Raised by')).toHaveTextContent('Sam Support raised this for you');
  });

  it('puts the staff’s status select in place of the status', async () => {
    await renderDetails({
      detail: detailOf({ reopenedAt: new Date('2026-11-13T10:00:00Z') }),
      statusControl: <button type="button">Pick a status</button>,
    });

    expect(
      within(valueOf('Status')).getByRole('button', { name: 'Pick a status' }),
    ).toBeInTheDocument();
    // The select says the status itself; "Reopened" still stands next to it.
    expect(valueOf('Status')).toHaveTextContent('Reopened');
    expect(valueOf('Status')).not.toHaveTextContent('Open');
  });

  it('puts Edit with the heading, before the details, and what closes the request after them', async () => {
    await renderDetails({
      detail: detailOf(),
      editDetails: <button type="button">Edit details</button>,
      editFields: <button type="button">Edit fields</button>,
      controls: <button type="button">Mark as done</button>,
    });

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Edit details',
      'Edit fields',
      'Mark as done',
    ]);
    // None of them is in the list, which holds names and values only.
    const list = screen.getByText('Status', { selector: 'dt' }).closest('dl');
    expect(within(list ?? document.body).queryByRole('button')).not.toBeInTheDocument();
  });

  it('has no button and no footer for someone who may change nothing', async () => {
    // What a page passes for a reader of a deactivated company's request.
    await renderDetails({
      detail: detailOf(),
      editDetails: false,
      assignToMe: false,
      changeAssignees: false,
      subscription: false,
      changeSubscribers: false,
      changeTags: null,
      editFields: false,
      controls: false,
    });

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    // The card holds its heading and its list only.
    expect(screen.getByRole('region', { name: 'Details' }).children).toHaveLength(2);
  });

  it('shows the status when a page has no control to put in its place', async () => {
    // What a page passes for someone who doesn't work on requests.
    await renderDetails({
      detail: detailOf({ status: 'done' }),
      statusControl: false,
      controls: false,
    });

    expect(valueOf('Status')).toHaveTextContent('Done');
  });

  it.each([
    ['nl-NL', ['Gegevens', 'Ingediend door'], ['Abonnees', 'Nog niemand bij Adiutor Tests Alpha']],
    ['es-ES', ['Datos', 'Creada por'], ['Suscriptores', 'Nadie de Adiutor Tests Alpha todavía']],
  ] as const)('speaks %s', async (locale, details, subscribing) => {
    const [heading, raisedBy] = details;
    const [subscribers, nobody] = subscribing;
    testLocale.current = locale;
    await renderDetails({ detail: detailOf() });

    expect(screen.getByRole('heading', { level: 2, name: heading })).toBeInTheDocument();
    expect(valueOf(raisedBy)).toHaveTextContent('Casey Client');
    expect(valueOf(subscribers)).toHaveTextContent(nobody);
  });
});

describe('the deadlines in RequestDetails', () => {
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

  it.each([
    ['due_soon', 'Due soonDue Nov 13, 2026, 1:00 PM'],
    ['overdue', 'OverdueDue Nov 13, 2026, 1:00 PM'],
  ] as const)('shows a deadline that’s %s right under the status', async (status, text) => {
    await renderDetails({
      detail: detailOf({
        deadlines: {
          slaName: 'Standard',
          deadlines: [
            { ...RESPONSE, status },
            { ...RESPONSE, kind: 'resolution' },
          ],
        },
      }),
    });

    expect(valueOf('Response')).toHaveTextContent(text);
    const terms = [...document.querySelectorAll('dt')].map((term) => term.textContent);
    expect(terms.slice(0, 3)).toEqual(['Status', 'Response', 'Assigned to']);
    expect(terms).not.toContain('Resolution');
    expect(terms).not.toContain('SLA');
  });

  it.each(['on_track', 'paused', 'met', 'missed', 'ended'] as const)(
    'leaves a deadline that’s %s to the dates card',
    async (status) => {
      await renderDetails({
        detail: detailOf({
          deadlines: { slaName: 'Standard', deadlines: [{ ...RESPONSE, status }] },
        }),
      });

      expect(screen.queryByText('Response', { selector: 'dt' })).not.toBeInTheDocument();
    },
  );
});

describe('the custom fields in RequestDetails', () => {
  it('shows the fields placed in Details as rows, and leaves the Fields card’s out', async () => {
    await renderDetails({
      detail: detailOf({
        fields: [
          {
            key: 'version',
            name: 'Version',
            description: '',
            kind: 'short_text',
            filledBy: 'company',
            multiple: false,
            placement: 'details',
            value: { kind: 'short_text', value: '2.1' },
            written: '2.1',
            chosen: [],
            options: [],
            editable: false,
          },
          {
            key: 'environment',
            name: 'Environment',
            description: '',
            kind: 'choice',
            filledBy: 'company',
            multiple: false,
            placement: 'details',
            value: null,
            written: null,
            chosen: [],
            options: [],
            editable: false,
          },
          {
            key: 'notes',
            name: 'Notes',
            description: '',
            kind: 'long_text',
            filledBy: 'company',
            multiple: false,
            placement: 'card',
            value: { kind: 'long_text', value: 'Longer.' },
            written: 'Longer.',
            chosen: [],
            options: [],
            editable: false,
          },
        ],
      }),
    });

    expect(valueOf('Version')).toHaveTextContent('2.1');
    expect(valueOf('Environment')).toHaveTextContent('Not filled in');
    expect(screen.queryByText('Notes', { selector: 'dt' })).not.toBeInTheDocument();
  });
});
