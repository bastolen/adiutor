/**
 * @file Tests for the card of saved replies (a staff member's own, or the
 * shared ones) and the dialog that adds or edits one.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import translator from '@/lib/i18n/translator';
import { REQUEST_TEXT_MAX_LENGTH, SAVED_REPLY_TITLE_MAX_LENGTH } from '@/lib/input-rules';
import { createPageUrl } from '@/lib/tables/page-url';
import type { Paged } from '@/lib/tables/table-state';
import { OWN_SAVED_REPLIES_TABLE, SHARED_REPLIES_TABLE } from '@/lib/tables/tables';
import type { SavedReplyView } from '@/server/requests';

import SavedRepliesCard from './saved-replies-card';
import { addSavedReplyAction, updateSavedReplyAction } from './saved-reply-actions';

vi.mock('./saved-reply-actions', () => ({
  addSavedReplyAction: vi.fn(),
  updateSavedReplyAction: vi.fn(),
  removeSavedReplyAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(addSavedReplyAction).mockReset();
  vi.mocked(updateSavedReplyAction).mockReset();
});

/** The tables' links in their default state. */
const url = createPageUrl('/admin/settings/requests', {}, translator('en-US', 'tables'));
const SHARED = url.table(SHARED_REPLIES_TABLE, { sort: 'title', dir: 'asc', page: 1, size: 25 });
const OWN = url.table(OWN_SAVED_REPLIES_TABLE, { sort: 'title', dir: 'asc', page: 1, size: 25 });

/** One reply, in a page of one. */
const ONE: Paged<SavedReplyView> = {
  items: [
    {
      id: '019abcde-0000-7000-8000-000000000001',
      title: 'Printer reset',
      body: 'Hi {{requester}},\n\nTurn it **off** and on again.',
      addedAt: new Date('2026-12-01T09:00:00Z'),
    },
  ],
  total: 1,
  page: 1,
  size: 25,
};

/** No replies. */
const NONE: Paged<SavedReplyView> = { items: [], total: 0, page: 1, size: 25 };

/**
 * What an action was sent, the last time it ran.
 *
 * @param action - The action.
 * @returns The form's fields.
 */
function sent(action: typeof addSavedReplyAction) {
  return Object.fromEntries(defined(vi.mocked(action).mock.calls.at(-1), 'the last call')[1]);
}

describe('SavedRepliesCard', () => {
  it('lists each reply with an excerpt of its text, Edit and Remove', () => {
    render(<SavedRepliesCard shared replies={ONE} table={SHARED} />);

    const card = screen.getByRole('region', { name: 'Shared replies' });
    expect(card).toHaveAttribute('id', 'shared-replies');
    const [row] = within(card).getAllByRole('row').slice(1);
    expect(defined(row, 'the row')).toHaveTextContent(
      'Printer resetHi {{requester}}, Turn it **off** and on again.',
    );
    expect(within(card).getByRole('button', { name: 'Edit Printer reset' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Remove Printer reset' })).toBeInTheDocument();
  });

  it('says there are none, still offering to add one', () => {
    render(<SavedRepliesCard shared={false} replies={NONE} table={OWN} />);

    const card = screen.getByRole('region', { name: 'Saved replies' });
    expect(card).toHaveAttribute('id', 'saved-replies');
    expect(within(card).getByText('No saved replies')).toBeInTheDocument();
    expect(within(card).queryByRole('table')).not.toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Add reply' })).toBeInTheDocument();
  });

  it('adds a shared reply with its title and text', async () => {
    vi.mocked(addSavedReplyAction).mockResolvedValue({ ok: true, message: 'Reply added.' });
    const user = userEvent.setup();
    render(<SavedRepliesCard shared replies={NONE} table={SHARED} />);

    await user.click(screen.getByRole('button', { name: 'Add reply' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a shared reply' });
    const title = within(dialog).getByRole('textbox', { name: 'Title' });
    expect(title).toHaveAttribute('maxlength', String(SAVED_REPLY_TITLE_MAX_LENGTH));
    await user.type(title, 'Welcome');
    const text = within(dialog).getByRole('textbox', { name: 'Text' });
    expect(text).toHaveAttribute('maxlength', String(REQUEST_TEXT_MAX_LENGTH));
    await user.type(text, 'Hi');
    await user.click(within(dialog).getByRole('button', { name: 'Add reply' }));

    await waitFor(() => expect(addSavedReplyAction).toHaveBeenCalledOnce());
    expect(sent(addSavedReplyAction)).toEqual({ shared: 'yes', title: 'Welcome', body: 'Hi' });
  });

  it('edits one of the staff member’s own replies, starting from what it holds', async () => {
    vi.mocked(updateSavedReplyAction).mockResolvedValue({ ok: true, message: 'Reply saved.' });
    const user = userEvent.setup();
    render(<SavedRepliesCard shared={false} replies={ONE} table={OWN} />);

    await user.click(screen.getByRole('button', { name: 'Edit Printer reset' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit Printer reset' });
    expect(within(dialog).getByRole('textbox', { name: 'Title' })).toHaveValue('Printer reset');
    await user.click(within(dialog).getByRole('button', { name: 'Save reply' }));

    await waitFor(() => expect(updateSavedReplyAction).toHaveBeenCalledOnce());
    expect(sent(updateSavedReplyAction)).toEqual({
      reply: '019abcde-0000-7000-8000-000000000001',
      shared: '',
      title: 'Printer reset',
      body: 'Hi {{requester}},\n\nTurn it **off** and on again.',
    });
  });
});
