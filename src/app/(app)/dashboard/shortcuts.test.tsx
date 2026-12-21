/**
 * @file Tests for the shortcuts on the dashboard: a tile for Requests for who
 * gets it, one for the requests assigned to the staff who work on them, one for
 * the overdue requests for the staff, Projects and My tasks for who gets them, then one
 * for each of the user's staff sections, named by its title and followed by
 * its description (which sections each role gets is tested in
 * `staff-sections.test.ts`).
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import Shortcuts, { firstTileSpan, wideColumns } from './shortcuts';

describe('Shortcuts', () => {
  it('shows a tile for the requests, then one for each section', () => {
    render(<Shortcuts requests sections={['users', 'companies', 'settings', 'logs']} />);

    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
      '/admin/users',
      '/admin/companies',
      '/admin/settings',
      '/admin/logs',
    ]);
    // Each tile is named by its title, followed by its description.
    expect(screen.getByRole('link', { name: /^Requests/ })).toHaveTextContent(
      'What was asked, and where it stands.',
    );
    expect(screen.getByRole('link', { name: /^Users/ })).toHaveTextContent(
      'Staff and the people of each company.',
    );
    expect(screen.getByRole('link', { name: /^Companies/ })).toHaveTextContent(
      'View and manage every company.',
    );
    expect(screen.getByRole('link', { name: /^Settings/ })).toHaveTextContent(
      'Manage the staff, languages, time zone, request types and webhooks.',
    );
    expect(screen.getByRole('link', { name: /^Logs/ })).toHaveTextContent(
      'The audit log, the errors people ran into and the background jobs.',
    );
  });

  it('shows the staff who work on requests what is assigned to them, after Requests', () => {
    render(<Shortcuts requests sections={['users']} assigned={3} />);

    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
      '/requests?assignee=me',
      '/admin/users',
    ]);
    expect(screen.getByRole('link', { name: /^Assigned to you/ })).toHaveTextContent(
      '3 active requests are assigned to you.',
    );
  });

  it('words one assigned request', () => {
    render(<Shortcuts requests sections={[]} assigned={1} />);

    expect(screen.getByRole('link', { name: /^Assigned to you/ })).toHaveTextContent(
      '1 active request is assigned to you.',
    );
  });

  it('leaves out Assigned to you, Overdue and My tasks while they count nothing', () => {
    render(
      <Shortcuts requests sections={['users']} assigned={0} overdue={0} projects myTasks={0} />,
    );

    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
      '/projects',
      '/admin/users',
    ]);
  });

  it('starts with the next tile for someone without Requests, which then fills the last row', () => {
    // Finance on a new installation: Users alone, then with Companies and Reports.
    const { rerender } = render(<Shortcuts sections={['users']} />);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/admin/users',
    ]);
    expect(screen.getByRole('listitem')).toHaveClass('sm:col-span-2');

    rerender(<Shortcuts sections={['users', 'companies', 'reports']} />);
    const [first, ...others] = screen.getAllByRole('listitem');
    expect(first).toHaveClass('sm:col-span-2');
    others.forEach((tile) => expect(tile.className).toBe(''));
  });

  it('shows nothing, not an empty list, to someone who gets no tile', () => {
    const { container } = render(<Shortcuts sections={[]} layout="rows" myTasks={0} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('shows the staff how many requests are overdue, linking to them, after Assigned to you', () => {
    render(<Shortcuts requests sections={['users']} assigned={3} overdue={2} />);

    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
      '/requests?assignee=me',
      '/requests?deadline=overdue',
      '/admin/users',
    ]);
    expect(screen.getByRole('link', { name: /^Overdue/ })).toHaveTextContent(
      '2 requests have a deadline that has passed.',
    );
  });

  it.each([
    ['Assigned to you', 3, 'text-foreground'],
    ['Overdue', 1200, 'text-danger'],
  ])('shows the number of %s large: %i', (title, count, colour) => {
    // The other tile's number is another one, so neither can show the other's.
    const other = count + 7;
    render(
      <Shortcuts
        requests
        sections={[]}
        assigned={title === 'Overdue' ? other : count}
        overdue={title === 'Overdue' ? count : other}
      />,
    );

    const tile = screen.getByRole('link', { name: new RegExp(`^${title}`) });
    const figure = within(tile).getByText(count.toLocaleString('en-US'), { exact: true });
    expect(figure).toHaveClass(colour);
    // The sentence says the number too, so the tile is still named by its title and sentence only.
    expect(figure).toHaveAttribute('aria-hidden', 'true');
    expect(tile).toHaveAccessibleName(
      expect.stringMatching(/(you|you right now|passed|overdue)\.$/),
    );
  });

  it('shows the staff how many open requests wait to be picked up, on Requests', () => {
    render(<Shortcuts requests sections={['users']} openRequests={4} />);

    const tile = screen.getByRole('link', { name: /^Requests/ });
    expect(tile).toHaveAttribute('href', '/requests');
    expect(tile).toHaveTextContent('4 open requests are waiting to be picked up.');
    // The number is large, and plain: open requests aren't a bad sign.
    const figure = within(tile).getByText('4');
    expect(figure).toHaveAttribute('aria-hidden', 'true');
    expect(figure).not.toHaveClass('text-danger');
  });

  it.each([
    [1, '1 open request is waiting to be picked up.'],
    [0, 'No requests are waiting to be picked up.'],
  ])('words %i open requests', (openRequests, description) => {
    render(<Shortcuts requests sections={[]} openRequests={openRequests} />);

    expect(screen.getByRole('link', { name: /^Requests/ })).toHaveTextContent(description);
  });

  it('shows no number on the other tiles', () => {
    render(<Shortcuts requests sections={['users', 'reports']} />);

    screen.getAllByRole('link').forEach((tile) => expect(tile).not.toHaveTextContent(/\d/));
  });

  it('shows the Projects tile after the request tiles, only when asked to', () => {
    const { rerender } = render(
      <Shortcuts requests sections={['users']} assigned={2} overdue={1} />,
    );
    expect(screen.queryByRole('link', { name: /^Projects/ })).not.toBeInTheDocument();

    rerender(<Shortcuts requests sections={['users']} assigned={2} overdue={1} projects />);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
      '/requests?assignee=me',
      '/requests?deadline=overdue',
      '/projects',
      '/admin/users',
    ]);
    expect(screen.getByRole('link', { name: /^Projects/ })).toHaveTextContent(
      'The projects you take part in, and their tasks.',
    );
  });

  it('shows a company user the Projects tile after Requests, as a row', () => {
    render(<Shortcuts requests sections={[]} layout="rows" projects />);

    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
      '/projects',
    ]);
    expect(screen.getByRole('list').className).not.toMatch(/grid-cols-/);
  });

  it('shows My tasks after Projects with the open tasks assigned, only when asked to', () => {
    const { rerender } = render(<Shortcuts requests sections={['users']} projects />);
    expect(screen.queryByRole('link', { name: /^My tasks/ })).not.toBeInTheDocument();

    rerender(<Shortcuts requests sections={['users']} projects myTasks={3} />);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
      '/projects',
      '/tasks',
      '/admin/users',
    ]);
    const tile = screen.getByRole('link', { name: /^My tasks/ });
    expect(tile).toHaveTextContent('3 open tasks are assigned to you.');
    // The number is large and plain, hidden from screen readers: the sentence says it.
    const figure = within(tile).getByText('3', { exact: true });
    expect(figure).toHaveAttribute('aria-hidden', 'true');
    expect(figure).toHaveClass('text-foreground');
  });

  it('words one open task', () => {
    render(<Shortcuts requests sections={[]} projects myTasks={1} />);

    expect(screen.getByRole('link', { name: /^My tasks/ })).toHaveTextContent(
      '1 open task is assigned to you.',
    );
  });

  it('shows a company user My tasks as a row, its number in the sentence only', () => {
    render(<Shortcuts requests sections={[]} layout="rows" projects myTasks={2} />);

    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
      '/projects',
      '/tasks',
    ]);
    const tile = screen.getByRole('link', { name: /^My tasks/ });
    expect(tile).toHaveAccessibleName(/^My tasks ?2 open tasks are assigned to you\.$/);
    expect(within(tile).queryByText('2', { exact: true })).not.toBeInTheDocument();
  });

  it('counts the Projects tile when Requests fills the last row', () => {
    // Requests, Projects and four sections: six tiles, so Requests spans one of two columns.
    const { rerender } = render(
      <Shortcuts requests sections={['users', 'companies', 'reports', 'settings']} projects />,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    expect(screen.getAllByRole('listitem')[0]).not.toHaveClass('sm:col-span-2');
    expect(screen.getByRole('list')).toHaveClass('2xl:grid-cols-3');

    // Without Projects there are five, and Requests spans two columns.
    rerender(<Shortcuts requests sections={['users', 'companies', 'reports', 'settings']} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    expect(screen.getAllByRole('listitem')[0]).toHaveClass('sm:col-span-2');
  });

  it('leaves out the sections the user may not see', () => {
    render(<Shortcuts requests sections={['users', 'companies', 'logs']} />);

    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
      '/admin/users',
      '/admin/companies',
      '/admin/logs',
    ]);
  });

  it('shows company users, who have no staff sections, the requests only, as a row', () => {
    render(<Shortcuts requests sections={[]} layout="rows" />);

    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/requests',
    ]);
    expect(screen.getByRole('link')).toHaveAccessibleName(
      /^Requests ?What was asked, and where it stands\.$/,
    );
    expect(screen.getByRole('list').className).not.toMatch(/grid-cols-/);
  });

  it('words the requests tile so that no staff section is mistaken for it', () => {
    render(<Shortcuts requests sections={[]} openRequests={2} />);

    // Other tests find the staff sections' links by these words.
    expect(screen.getByRole('link')).not.toHaveTextContent(/users|companies|settings|staff|logs/i);
  });

  it('uses two columns, and four once the page has its full width', () => {
    render(
      <Shortcuts
        requests
        sections={['users', 'companies', 'reports', 'settings', 'logs']}
        assigned={2}
      />,
    );

    const list = screen.getByRole('list');
    expect(list).toHaveClass('sm:grid-cols-2');
    expect(list).toHaveClass('2xl:grid-cols-4');
    expect(list.className.match(/grid-cols-/g)).toHaveLength(2);
  });

  it('uses three columns at full width where four would stretch Requests', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(wideColumns)).toEqual([3, 3, 4, 4, 3, 3, 4, 4]);
    expect([1, 2, 5, 6].map((count) => firstTileSpan(count, 3))).toEqual([3, 2, 2, 1]);

    render(<Shortcuts requests sections={['users', 'companies', 'reports', 'settings']} />);

    expect(screen.getByRole('list')).toHaveClass('2xl:grid-cols-3');
    // Five tiles: Requests spans two of the three, beside one, then three.
    expect(screen.getAllByRole('listitem')[0]).toHaveClass('sm:col-span-2', '2xl:col-span-2');
  });

  it('makes Requests as wide as the last row would leave empty', () => {
    expect([5, 6, 7, 8].map((count) => firstTileSpan(count, 2))).toEqual([2, 1, 2, 1]);
    expect([5, 6, 7, 8].map((count) => firstTileSpan(count, 4))).toEqual([4, 3, 2, 1]);
  });

  it('widens the Requests tile with an odd number of tiles, and only it', () => {
    render(
      <Shortcuts
        requests
        sections={['users', 'companies', 'reports', 'settings', 'logs']}
        assigned={2}
      />,
    );

    const [requests, ...others] = screen.getAllByRole('listitem');
    expect(requests).toHaveClass('sm:col-span-2', '2xl:col-span-2');
    others.forEach((tile) => expect(tile.className).toBe(''));
    expect(screen.getByRole('list')).toHaveClass('2xl:grid-cols-4');
  });

  it('leaves the tiles as they are once they fill every row', () => {
    render(
      <Shortcuts
        requests
        sections={['users', 'companies', 'reports', 'settings', 'logs']}
        assigned={2}
        overdue={1}
      />,
    );

    expect(screen.getAllByRole('listitem')[0]).not.toHaveClass('sm:col-span-2');
  });

  it('widens nothing as rows', () => {
    render(<Shortcuts requests sections={[]} layout="rows" />);

    expect(screen.getByRole('listitem').className).toBe('');
  });
});
