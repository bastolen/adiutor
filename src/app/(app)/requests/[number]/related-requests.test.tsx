/**
 * @file Tests for the Related requests card of a request's page: each linked
 * request by its number (a link to its page), title, company and status,
 * nothing for a reader who can't link and sees no links, "No related
 * requests yet." for one who can, and Link a request and Remove only for the
 * staff who work on requests.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { LinkedRequestView, RequestDetail } from '@/server/requests';

import RelatedRequests from './related-requests';

vi.mock('./actions', () => ({ changeLinkAction: vi.fn() }));

/** The request whose page it is. */
const DETAIL = { number: 142, prefix: 'AD' } as RequestDetail;

/** Two linked requests: one of a company, one internal. */
const LINKS: LinkedRequestView[] = [
  {
    number: 12,
    title: 'The printer is broken',
    status: 'in_progress',
    company: 'Adiutor Tests',
    companyId: '019b0000-0000-7000-8000-000000000001',
  },
  {
    number: 150,
    title: 'Replace the office printers',
    status: 'done',
    company: null,
    companyId: null,
  },
];

/**
 * Renders the card.
 *
 * @param links - The linked requests.
 * @param manages - Whether the reader may link and unlink.
 */
async function renderCard(links: readonly LinkedRequestView[], manages: boolean) {
  const card = await RelatedRequests({ detail: DETAIL, links, manages });
  if (card) {
    render(card);
  }
  return card;
}

describe('RelatedRequests', () => {
  it('lists each linked request by its number, title, company and status', async () => {
    await renderCard(LINKS, true);

    const items = within(screen.getByRole('list', { name: 'Related requests' })).getAllByRole(
      'listitem',
    );
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('AD-12 The printer is broken');
    expect(items[0]).toHaveTextContent('Adiutor Tests');
    expect(items[0]).toHaveTextContent('In progress');
    expect(items[1]).toHaveTextContent('Internal');
    expect(items[1]).toHaveTextContent('Done');
    expect(screen.getByRole('link', { name: 'AD-12' })).toHaveAttribute('href', '/requests/AD-12');
    expect(screen.getByRole('button', { name: 'Remove the link to AD-150' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Link a request' })).toBeInTheDocument();
  });

  it('offers no controls to a reader who can’t link, such as Finance', async () => {
    await renderCard(LINKS, false);

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says there are none to whoever can link, and shows nothing to whoever can’t', async () => {
    await renderCard([], true);
    expect(screen.getByText('No related requests yet.')).toBeInTheDocument();

    expect(await RelatedRequests({ detail: DETAIL, links: [], manages: false })).toBeNull();
  });
});
