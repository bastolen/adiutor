/**
 * @file Tests for what a request list says when it has nothing to show:
 * nothing matches a search or a filter, nothing is active, or (under All,
 * which leaves nothing out) there are no requests yet, and whether it then
 * offers to raise one; its filter menus; what the staff see of who each
 * request is assigned to; and a long status that wraps in its column.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Permission } from '@/lib/authz/permissions';
import type { Actor } from '@/server/actor';
import { getStaffPermissionsInCompanies } from '@/server/authz';
import {
  getRequestSettings,
  listAssignableStaff,
  listRequestCompanies,
  listRequests,
  listRequestTypes,
  listTags,
  type RequestListItem,
} from '@/server/requests';
import { slasInUse } from '@/server/slas';

import { testLocale } from '../../../../tests/i18n/next-intl-mocks';
import renderInLocale from '../../../../tests/i18n/render';
import RequestList from './request-list';

vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
// The viewer's staff permissions: none by default, as for someone at a company.
vi.mock('@/server/authz', async () => (await import('../../../../tests/authz-mock')).default());
vi.mock('@/server/slas', () => ({ slasInUse: vi.fn() }));
vi.mock('@/server/requests', () => ({
  getRequestSettings: vi.fn(),
  listAssignableStaff: vi.fn(),
  listRequestCompanies: vi.fn(),
  listRequests: vi.fn(),
  listRequestTypes: vi.fn(),
  listTags: vi.fn(),
}));

/** What a staff member who works on requests may do in every company. */
const STAFF_WORK = new Set<Permission>([
  'requests:view',
  'requests:contribute',
  'requests:manage',
  'requests:view-internal',
]);

/** Someone at a company; the mocked services decide what they see and may do. */
const viewer = { id: 'client-1' } as Actor;

/**
 * Makes the viewer a member of one company without any requests to show.
 *
 * @param canRaise - Whether they may raise a request there (a Client) or not (a Watcher).
 */
function inOneCompany(canRaise: boolean): void {
  vi.mocked(listRequestCompanies).mockResolvedValue([
    {
      id: 'company',
      name: 'Adiutor Tests',
      slug: 'adiutor-tests',
      canRaise,
    },
  ]);
}

/**
 * Renders the list on `/requests`, which is an async server component.
 *
 * @param searchParams - The page's query parameters.
 */
async function renderList(searchParams: Record<string, string> = {}) {
  render(await RequestList({ path: '/requests', searchParams, actor: viewer }));
}

/**
 * The link that raises a request, when the empty list offers it.
 *
 * @returns The link, or `null`.
 */
const newRequest = () => screen.queryByRole('link', { name: 'New request' });

beforeEach(() => {
  vi.mocked(slasInUse).mockResolvedValue(true);
  vi.mocked(getStaffPermissionsInCompanies).mockReturnValue(new Set());
  vi.mocked(listAssignableStaff).mockResolvedValue([]);
  vi.mocked(listTags).mockResolvedValue([]);
  vi.mocked(listRequestTypes).mockResolvedValue([
    {
      key: 'bug',
      name: 'Bug',
      description: 'Something doesn’t work.',
      startingPriority: null,
      timeCounts: null,
      archived: false,
    },
    {
      key: 'printers',
      name: 'Printers',
      description: 'A printer acts up.',
      startingPriority: null,
      timeCounts: null,
      archived: true,
    },
  ]);
  vi.mocked(getRequestSettings).mockResolvedValue({ prefix: 'AD', staffName: 'Adiutor Tests' });
  vi.mocked(listRequests).mockResolvedValue({ items: [], total: 0, page: 1, size: 25 });
  inOneCompany(true);
});

describe('a request list without requests', () => {
  it('invites a first request under All, where nothing is left out', async () => {
    await renderList({ status: 'all' });

    expect(screen.getByText('No requests yet')).toBeInTheDocument();
    expect(screen.getByText('Raise the first request and it shows up here.')).toBeInTheDocument();
    expect(newRequest()).toHaveAttribute('href', '/requests/new');
    expect(screen.queryByText('No matching requests')).not.toBeInTheDocument();
  });

  it('says so without the invitation to someone who may not raise one', async () => {
    inOneCompany(false);

    await renderList({ status: 'all' });

    expect(screen.getByText('No requests yet')).toBeInTheDocument();
    expect(screen.getByText('Requests show up here once someone raises one.')).toBeInTheDocument();
    expect(newRequest()).not.toBeInTheDocument();
  });

  it('says nothing is active where the list starts, and invites a request there too', async () => {
    await renderList();

    expect(screen.getByText('No active requests')).toBeInTheDocument();
    expect(newRequest()).toBeInTheDocument();
  });

  it.each([
    ['the Waiting list', { status: 'waiting' }],
    ['the Closed list', { status: 'closed' }],
    ['All with a search', { status: 'all', q: 'printer' }],
    ['All with a type', { status: 'all', type: 'bug' }],
    ['the active list with a search', { q: 'printer' }],
  ])('says nothing matches on %s, without the invitation', async (_where, searchParams) => {
    await renderList(searchParams);

    expect(screen.getByText('No matching requests')).toBeInTheDocument();
    expect(screen.getByText('Nothing matches your search or filters.')).toBeInTheDocument();
    expect(screen.queryByText('No requests yet')).not.toBeInTheDocument();
    expect(newRequest()).not.toBeInTheDocument();
  });

  it('raises the first request in the company whose list it is', async () => {
    render(
      await RequestList({
        path: '/companies/adiutor-tests',
        searchParams: { status: 'all' },
        actor: viewer,
        company: 'adiutor-tests',
      }),
    );

    expect(newRequest()).toHaveAttribute('href', '/requests/new?company=adiutor-tests');
  });

  it('renders the header it is given before the list, from the companies, settings and filters it loaded', async () => {
    const renderHeader = vi.fn(
      ({ staffName, canRaise }: { staffName: string; canRaise: boolean }) => (
        <h1>{`${staffName} ${canRaise ? 'may' : 'may not'} raise`}</h1>
      ),
    );

    render(await RequestList({ path: '/requests', searchParams: {}, actor: viewer, renderHeader }));

    expect(renderHeader).toHaveBeenCalledExactlyOnceWith({
      staffName: 'Adiutor Tests',
      canRaise: true,
      // For the List | Board toggle, which keeps them.
      filters: expect.objectContaining({ status: 'active', search: '' }),
    });
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('Adiutor Tests may raise');
    expect(heading.compareDocumentPosition(screen.getByText('No active requests'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(listRequestCompanies).toHaveBeenCalledOnce();
    expect(getRequestSettings).toHaveBeenCalledOnce();
  });

  it('offers the type menu with "all" first, linking to the list with each value', async () => {
    await renderList({ status: 'all', type: 'bug' });

    await userEvent.click(screen.getByRole('button', { name: /Bug/ }));

    const options = screen.getAllByRole('menuitemradio');
    expect(options[0]).toHaveTextContent('All');
    expect(options[0]).toHaveAttribute('aria-checked', 'false');
    expect(options[0]).toHaveAttribute('href', '/requests?status=all');
    const bug = screen.getByRole('menuitemradio', { name: 'Bug' });
    expect(bug).toHaveAttribute('aria-checked', 'true');
    expect(bug).toHaveAttribute('href', '/requests?status=all&type=bug');
    // The staff's own types, archived ones too, for the requests that still have them.
    expect(screen.getByRole('menuitemradio', { name: 'Printers (archived)' })).toHaveAttribute(
      'href',
      '/requests?status=all&type=printers',
    );
    // The priority menu is for the staff only, and the company menu for several companies.
    expect(screen.queryByRole('button', { name: /priority/i })).not.toBeInTheDocument();
  });

  it('tells two companies with the same name apart in the company menu by their URL names', async () => {
    vi.mocked(listRequestCompanies).mockResolvedValue([
      { id: 'company-1', name: 'Adiutor Tests', slug: 'adiutor-tests', canRaise: true },
      { id: 'company-2', name: 'Adiutor Tests', slug: 'adiutor-tests-north', canRaise: true },
      {
        id: 'company-3',
        name: 'Adiutor Tests Paging',
        slug: 'adiutor-tests-paging',
        canRaise: true,
      },
    ]);
    await renderList({ status: 'all' });

    await userEvent.click(screen.getByRole('button', { name: /Company/ }));

    expect(screen.getAllByRole('menuitemradio').map((option) => option.textContent)).toEqual([
      'All',
      'Adiutor Tests (adiutor-tests)',
      'Adiutor Tests (adiutor-tests-north)',
      'Adiutor Tests Paging',
    ]);
    expect(
      screen.getByRole('menuitemradio', { name: 'Adiutor Tests (adiutor-tests-north)' }),
    ).toHaveAttribute('href', '/requests?status=all&company=adiutor-tests-north');
  });

  it('offers a company user no Internal choice in the company menu', async () => {
    vi.mocked(listRequestCompanies).mockResolvedValue([
      { id: 'company-1', name: 'Adiutor Tests', slug: 'adiutor-tests', canRaise: true },
      {
        id: 'company-2',
        name: 'Adiutor Tests Paging',
        slug: 'adiutor-tests-paging',
        canRaise: true,
      },
    ]);
    await renderList({ status: 'all' });

    await userEvent.click(screen.getByRole('button', { name: /Company/ }));

    expect(screen.getAllByRole('menuitemradio').map((option) => option.textContent)).toEqual([
      'All',
      'Adiutor Tests',
      'Adiutor Tests Paging',
    ]);
  });

  it.each([
    ['nl-NL', 'Nog geen verzoeken', 'Dien het eerste verzoek in en het staat hier.'],
    ['es-ES', 'Aún no hay solicitudes', 'Crea la primera solicitud y aparecerá aquí.'],
  ] as const)('speaks %s', async (locale, title, description) => {
    testLocale.current = locale;

    renderInLocale(
      locale,
      await RequestList({ path: '/requests', searchParams: { status: 'all' }, actor: viewer }),
    );

    const main = within(document.body);
    expect(main.getByText(title)).toBeInTheDocument();
    expect(main.getByText(description)).toBeInTheDocument();
  });
});

describe('a request list for the staff', () => {
  /** The staff member reading the list. */
  const sam = { id: 'sam' } as Actor;

  /**
   * A request in the list.
   *
   * @param title - Its title.
   * @param assignees - The names of the staff it's assigned to.
   * @returns The row.
   */
  const itemOf = (title: string, assignees: string[]): RequestListItem => ({
    id: title,
    number: 1,
    title,
    status: 'open',
    reopened: false,
    type: 'bug',
    typeName: 'Bug',
    priority: 'normal',
    company: { id: 'company', name: 'Adiutor Tests', slug: 'adiutor-tests' },
    assignees: assignees.map((name) => ({
      userId: name,
      name,
      side: 'staff',
      isViewer: false,
      picture: null,
    })),
    lastActivityAt: new Date('2026-11-13T09:00:00Z'),
    deadlineLabels: [],
    tags: [],
    audience: 'staff',
    found: null,
  });

  /**
   * Renders the list for Sam, who works on requests.
   *
   * @param searchParams - The page's query parameters.
   */
  const renderForStaff = async (searchParams: Record<string, string> = {}) => {
    render(await RequestList({ path: '/requests', searchParams, actor: sam }));
  };

  beforeEach(() => {
    vi.mocked(getStaffPermissionsInCompanies).mockReturnValue(STAFF_WORK);
    vi.mocked(listAssignableStaff).mockResolvedValue([
      { id: 'morgan', name: 'Morgan Manager' },
      { id: 'sam', name: 'Sam Support' },
      { id: 'nameless', name: null },
    ]);
  });

  it('shows who each request is assigned to as avatars, with the names on hover and as text', async () => {
    vi.mocked(listRequests).mockResolvedValue({
      items: [itemOf('Shared', ['Morgan Manager', 'Sam Support']), itemOf('Nobody', [])],
      total: 2,
      page: 1,
      size: 25,
    });

    await renderForStaff();

    expect(screen.getByRole('columnheader', { name: 'Assigned to' })).toBeInTheDocument();
    const [shared, nobody] = screen.getAllByRole('row').slice(1);
    // Request, Company (the staff choose between it and Internal), Status, Priority, then
    // Assigned to.
    const cell = within(shared ?? document.body).getAllByRole('cell')[4];
    // In the column (and under the title for a phone): an avatar per person, its name on hover.
    expect(
      [...(cell?.querySelectorAll('[title]') ?? [])].map((avatar) => avatar.getAttribute('title')),
    ).toEqual(['Morgan Manager', 'Sam Support']);
    // The avatars open the request too, but stay out of the keyboard's and screen readers' way.
    const avatarLink = cell?.querySelector('a');
    expect(avatarLink).toHaveAttribute('href', '/requests/AD-1');
    expect(avatarLink).toHaveAttribute('tabindex', '-1');
    expect(avatarLink).toHaveAttribute('aria-hidden', 'true');
    // Screen readers get the names as text.
    expect(cell).toHaveTextContent('Morgan Manager and Sam Support');
    expect(shared).toHaveTextContent('Assigned to Morgan Manager and Sam Support');
    expect(nobody).toHaveTextContent('Not assigned');
  });

  it('says where a search found a request outside its title', async () => {
    vi.mocked(listRequests).mockResolvedValue({
      items: [
        {
          ...itemOf('Printer', []),
          found: {
            place: 'note',
            author: {
              userId: 'morgan',
              name: 'Morgan Manager',
              side: 'staff',
              isViewer: false,
              picture: null,
            },
            excerpt: [
              { text: 'Ask the ', match: false },
              { text: 'vendor', match: true },
            ],
          },
        },
      ],
      total: 1,
      page: 1,
      size: 25,
    });

    await renderForStaff({ q: 'vendor' });

    const [row] = screen.getAllByRole('row').slice(1);
    expect(row).toHaveTextContent('In an internal note by Morgan Manager: Ask the vendor');
    expect(row?.querySelector('mark')).toHaveTextContent('vendor');
  });

  it('lets a long status wrap in its column, so the table fits a tablet', async () => {
    vi.mocked(listRequests).mockResolvedValue({
      items: [{ ...itemOf('Waiting', []), status: 'waiting' }],
      total: 1,
      page: 1,
      size: 25,
    });

    await renderForStaff({ status: 'all' });

    const [row] = screen.getAllByRole('row').slice(1);
    // Request, Company (the staff choose between it and Internal), then Status.
    const cell = within(row ?? document.body).getAllByRole('cell')[2];
    const status = within(cell ?? document.body).getByText('Waiting for the company');
    expect(status).not.toHaveClass('whitespace-nowrap');
    expect(status).toHaveClass('max-w-full');
  });

  it('labels the deadlines that ask for attention or stand still under the title, at every width', async () => {
    vi.mocked(listRequests).mockResolvedValue({
      items: [
        {
          ...itemOf('Late', []),
          deadlineLabels: [
            { kind: 'response', status: 'overdue' },
            { kind: 'resolution', status: 'due_soon' },
          ],
        },
        itemOf('On track', []),
      ],
      total: 2,
      page: 1,
      size: 25,
    });

    await renderForStaff();

    const [late, onTrack] = screen.getAllByRole('row').slice(1);
    const title = within(late ?? document.body).getAllByRole('cell')[0];
    const overdue = within(title ?? document.body).getByText('Response overdue');
    expect(within(title ?? document.body).getByText('Resolution due soon')).toBeInTheDocument();
    expect(overdue.closest('.md\\:hidden')).toBeNull();
    expect(onTrack).not.toHaveTextContent('overdue');
  });

  it('shows a request’s tags under its title with its deadlines, at every width', async () => {
    vi.mocked(listRequests).mockResolvedValue({
      items: [
        {
          ...itemOf('Tagged', []),
          deadlineLabels: [{ kind: 'response', status: 'overdue' }],
          tags: [
            { key: 'billing', name: 'Billing', tone: 'blue' },
            { key: 'urgent_fix', name: 'Urgent fix', tone: 'red' },
          ],
        },
        itemOf('Plain', []),
      ],
      total: 2,
      page: 1,
      size: 25,
    });

    await renderForStaff();

    const [tagged, plain] = screen.getAllByRole('row').slice(1);
    const title = within(tagged ?? document.body).getAllByRole('cell')[0];
    const billing = within(title ?? document.body).getByText('Billing');
    expect(within(title ?? document.body).getByText('Urgent fix')).toBeInTheDocument();
    // In the same row as the deadline, which shows at every width.
    expect(billing.closest('span.flex')).toBe(
      within(title ?? document.body)
        .getByText('Response overdue')
        .closest('span.flex'),
    );
    expect(billing.closest('.md\\:hidden')).toBeNull();
    expect(plain).not.toHaveTextContent('Billing');
  });

  describe('across companies', () => {
    beforeEach(() => {
      vi.mocked(listRequestCompanies).mockResolvedValue([
        { id: 'company', name: 'Adiutor Tests', slug: 'adiutor-tests', canRaise: true },
        {
          id: 'paging',
          name: 'Adiutor Tests Paging',
          slug: 'adiutor-tests-paging',
          canRaise: true,
        },
      ]);
      vi.mocked(listRequests).mockResolvedValue({
        items: [itemOf('Shared', [])],
        total: 1,
        page: 1,
        size: 25,
      });
    });

    it('gives the company a column of its own on a wide screen, and keeps it under the title until then', async () => {
      await renderForStaff();

      // From 1536px of screen, where a page has its full 1200px.
      expect(screen.getByRole('columnheader', { name: 'Company' })).toHaveClass(
        'hidden',
        '2xl:table-cell',
      );
      const [row] = screen.getAllByRole('row').slice(1);
      // Request, then Company.
      const [request, company] = within(row ?? document.body).getAllByRole('cell');
      expect(company).toHaveTextContent('Adiutor Tests');
      expect(company).toHaveClass('hidden', '2xl:table-cell');
      expect(within(request ?? document.body).getByText('Adiutor Tests')).toHaveClass('2xl:hidden');
    });

    it('names a request without a company Internal, in the company column and under the title', async () => {
      vi.mocked(listRequests).mockResolvedValue({
        items: [{ ...itemOf('Ours', []), company: null }],
        total: 1,
        page: 1,
        size: 25,
      });
      await renderForStaff();

      const [row] = screen.getAllByRole('row').slice(1);
      const [request, company] = within(row ?? document.body).getAllByRole('cell');
      expect(company).toHaveTextContent('Internal');
      expect(
        within(request ?? document.body)
          .getByText('Internal')
          .closest('.\\32xl\\:hidden'),
      ).not.toBeNull();
    });

    it('offers Internal in the company menu to the staff, first after All, and not to a company user', async () => {
      await renderForStaff({ status: 'all' });
      await userEvent.click(screen.getByRole('button', { name: /Company/ }));

      expect(screen.getAllByRole('menuitemradio').map((option) => option.textContent)).toEqual([
        'All',
        'Internal',
        'Adiutor Tests',
        'Adiutor Tests Paging',
      ]);
      expect(screen.getByRole('menuitemradio', { name: 'Internal' })).toHaveAttribute(
        'href',
        '/requests?status=all&company=_internal',
      );
    });

    it("names no company on one company's list", async () => {
      render(
        await RequestList({
          path: '/companies/adiutor-tests',
          searchParams: {},
          actor: sam,
          company: 'adiutor-tests',
        }),
      );

      expect(screen.queryByRole('columnheader', { name: 'Company' })).not.toBeInTheDocument();
      const [row] = screen.getAllByRole('row').slice(1);
      expect(row).not.toHaveTextContent('Adiutor Tests');
    });
  });

  it('filters by Me, Not assigned or a staff member, with "anyone" first', async () => {
    await renderForStaff({ status: 'all', assignee: 'morgan' });

    await userEvent.click(screen.getByRole('button', { name: /Assignee/ }));

    const options = screen.getAllByRole('menuitemradio');
    // Sam is "Me", so not again by name.
    expect(options.map((option) => option.textContent)).toEqual([
      'Anyone',
      'Me',
      'Not assigned',
      'Morgan Manager',
      'A staff member without a name',
    ]);
    expect(options[0]).toHaveAttribute('href', '/requests?status=all');
    expect(screen.getByRole('menuitemradio', { name: 'Me' })).toHaveAttribute(
      'href',
      '/requests?status=all&assignee=me',
    );
    expect(screen.getByRole('menuitemradio', { name: 'Morgan Manager' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(listRequests).toHaveBeenLastCalledWith(
      { name: 'app context' },
      sam,
      expect.objectContaining({ assignee: 'morgan' }),
    );
  });

  it('ignores an assignee the menu does not offer', async () => {
    await renderForStaff({ assignee: 'someone-else' });

    expect(listRequests).toHaveBeenLastCalledWith(
      { name: 'app context' },
      sam,
      expect.objectContaining({ assignee: undefined }),
    );
  });

  it('gives Finance, who can not be assigned, no "Me"', async () => {
    vi.mocked(getStaffPermissionsInCompanies).mockReturnValue(
      new Set<Permission>(['requests:view', 'requests:view-internal']),
    );

    await renderForStaff();
    await userEvent.click(screen.getByRole('button', { name: /Assignee/ }));

    expect(screen.queryByRole('menuitemradio', { name: 'Me' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: 'Sam Support' })).toBeInTheDocument();
  });

  it('gives company users no assignee column or filter', async () => {
    vi.mocked(getStaffPermissionsInCompanies).mockReturnValue(new Set());
    vi.mocked(listRequests).mockResolvedValue({
      items: [itemOf('Shared', ['Sam Support'])],
      total: 1,
      page: 1,
      size: 25,
    });

    await renderForStaff();

    expect(screen.queryByRole('columnheader', { name: 'Assigned to' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Assignee/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Deadline/ })).not.toBeInTheDocument();
    expect(listAssignableStaff).not.toHaveBeenCalled();
  });

  it('says what a report’s number counts, with the way back to every request', async () => {
    vi.mocked(listRequests).mockResolvedValue({ items: [], total: 0, page: 1, size: 25 });

    await renderForStaff({ status: 'all', outcome: 'response-missed', month: '2026-11' });

    expect(
      screen.getByText('Requests whose response deadline was missed in November 2026.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Show every request' })).toHaveAttribute(
      'href',
      '/requests?status=all',
    );
    expect(listRequests).toHaveBeenCalledWith(
      expect.anything(),
      sam,
      expect.objectContaining({ outcome: 'response-missed', month: '2026-11' }),
    );
  });

  describe('the Tags filter', () => {
    beforeEach(() => {
      vi.mocked(listRequests).mockResolvedValue({ items: [], total: 0, page: 1, size: 25 });
      vi.mocked(listTags).mockResolvedValue([
        { key: 'billing', name: 'Billing', tone: 'blue', archived: false },
        { key: 'urgent_fix', name: 'Urgent fix', tone: 'red', archived: false },
        { key: 'old', name: 'Old', tone: 'grey', archived: true },
      ]);
    });

    it('offers every tag as a checkbox that adds or takes it away, the archived last', async () => {
      await renderForStaff({ tags: 'billing' });

      await userEvent.click(screen.getByRole('button', { name: 'Tags: Billing' }));

      const options = screen.getAllByRole('menuitemcheckbox');
      expect(options.map((option) => option.textContent)).toEqual([
        'Billing',
        'Urgent fix',
        'Old (archived)',
      ]);
      expect(options.map((option) => option.getAttribute('aria-checked'))).toEqual([
        'true',
        'false',
        'false',
      ]);
      // Taking the only tag away leaves no parameter; adding one keeps the keys sorted.
      expect(options[0]).toHaveAttribute('href', '/requests');
      expect(decodeURIComponent(options[2]?.getAttribute('href') ?? '')).toBe(
        '/requests?tags=billing,old',
      );
      expect(screen.getByRole('menuitem', { name: 'Clear tags' })).toHaveAttribute(
        'href',
        '/requests',
      );
      expect(listRequests).toHaveBeenLastCalledWith(
        expect.anything(),
        sam,
        expect.objectContaining({ tags: ['billing'] }),
      );
    });

    it('says how many more are chosen, and offers no Clear link without a choice', async () => {
      await renderForStaff({ tags: 'urgent_fix,billing,gone' });
      expect(screen.getByRole('button', { name: 'Tags: Billing +1' })).toBeInTheDocument();

      cleanup();
      await renderForStaff();
      await userEvent.click(screen.getByRole('button', { name: 'Tags' }));
      expect(screen.queryByRole('menuitem', { name: 'Clear tags' })).not.toBeInTheDocument();
    });

    it('is not offered to someone at a company, nor without tags', async () => {
      vi.mocked(getStaffPermissionsInCompanies).mockReturnValue(new Set(['requests:view']));
      await renderForStaff({ tags: 'billing' });
      expect(screen.queryByRole('button', { name: /^Tags/ })).not.toBeInTheDocument();
      expect(listRequests).toHaveBeenLastCalledWith(
        expect.anything(),
        sam,
        expect.objectContaining({ tags: [] }),
      );

      cleanup();
      vi.mocked(getStaffPermissionsInCompanies).mockReturnValue(STAFF_WORK);
      vi.mocked(listTags).mockResolvedValue([]);
      await renderForStaff();
      expect(screen.queryByRole('button', { name: /^Tags/ })).not.toBeInTheDocument();
    });
  });

  it('lets the staff filter by an overdue deadline, which the list is loaded with', async () => {
    vi.mocked(listRequests).mockResolvedValue({ items: [], total: 0, page: 1, size: 25 });

    await renderForStaff({ deadline: 'overdue' });

    expect(screen.getByRole('button', { name: /^Deadline/ })).toBeInTheDocument();
    expect(listRequests).toHaveBeenCalledWith(
      expect.anything(),
      sam,
      expect.objectContaining({ deadline: 'overdue' }),
    );
  });

  it('offers the staff no Deadline filter while there is no SLA', async () => {
    vi.mocked(slasInUse).mockResolvedValue(false);
    vi.mocked(listRequests).mockResolvedValue({ items: [], total: 0, page: 1, size: 25 });

    await renderForStaff({ deadline: 'overdue' });

    expect(screen.queryByRole('button', { name: /^Deadline/ })).not.toBeInTheDocument();
    expect(listRequests).toHaveBeenCalledWith(
      expect.anything(),
      sam,
      expect.objectContaining({ deadline: undefined }),
    );
  });
});
