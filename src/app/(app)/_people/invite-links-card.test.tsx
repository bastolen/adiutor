/**
 * @file Tests for the "Invite links" card: who gets the button that creates
 * a link, and that the first link stays on screen when the card it's on
 * gets its list.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import translator from '@/lib/i18n/translator';
import { createPageUrl } from '@/lib/tables/page-url';
import { COMPANY_INVITE_LINKS_TABLE } from '@/lib/tables/tables';
import type { InviteLinkSummary } from '@/server/people/invite-links';

import { createInviteLinkAction } from './invitation-actions';
import InviteLinksCard from './invite-links-card';

vi.mock('./invitation-actions', () => ({
  createInviteLinkAction: vi.fn(),
  revokeInviteLinkAction: vi.fn(),
}));

/** The table's links in its default state, on a company's Members page. */
const TABLE = createPageUrl(
  '/companies/company-1/members',
  {},
  translator('en-US', 'tables'),
).table(COMPANY_INVITE_LINKS_TABLE, { sort: 'created', dir: 'desc', page: 1, size: 25 });

/** A link that still works. */
const LINK: InviteLinkSummary = {
  id: 'link-1',
  role: 'client',
  status: 'active',
  createdAt: new Date('2026-01-02T10:00:00Z'),
  expiresAt: new Date('2026-01-09T10:00:00Z'),
  usedByEmail: null,
};

/**
 * The card with some links.
 *
 * @param links - The links.
 * @param canManage - Whether the reader may create and revoke links.
 * @returns The card.
 */
const card = (links: InviteLinkSummary[], canManage = true) => (
  <InviteLinksCard
    links={{ items: links, total: links.length, page: 1, size: 25 }}
    table={TABLE}
    canManage={canManage}
    companyId="company-1"
    roles={[{ value: 'client', label: 'Client' }]}
  />
);

describe('InviteLinksCard', () => {
  it('keeps showing the first link when the list with it arrives', async () => {
    vi.mocked(createInviteLinkAction).mockResolvedValue({
      ok: true,
      message: 'Invite link created.',
      data: { url: 'https://adiutor.test/invite/once' },
    });
    const user = userEvent.setup();
    const { rerender } = render(card([]));
    await user.click(screen.getByRole('button', { name: 'Create invite link' }));
    await user.click(screen.getByRole('button', { name: 'Create invite link' }));
    expect(await screen.findByRole('textbox', { name: 'Invite link' })).toBeVisible();

    rerender(card([LINK]));
    expect(screen.getByRole('textbox', { name: 'Invite link' })).toHaveValue(
      'https://adiutor.test/invite/once',
    );
  });

  it('has no button for someone who only reads the links', () => {
    render(card([LINK], false));
    expect(screen.getByRole('table')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Create invite link' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Revoke/ })).toBeNull();
  });
});
