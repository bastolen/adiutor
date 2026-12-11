/**
 * @file Tests for the Saved replies button and its dialog: the list in its
 * two groups, the search, the keyboard, putting a reply in, and Save as a
 * reply.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import afterFocusCleanup from '../../../../tests/ui/after-focus-cleanup';
import SavedRepliesDialog, {
  type SavedRepliesSource,
  type SavedReplyOptions,
} from './saved-replies-dialog';

/** A staff member's own reply and two shared ones. */
const REPLIES: SavedReplyOptions = {
  own: [
    {
      id: '019abcde-0000-7000-8000-000000000001',
      title: 'Printer reset',
      text: 'Hi Pat, turn it **off** and on again.',
      excerpt: 'Hi {{requester}}, turn it **off** and on again.',
    },
  ],
  shared: [
    {
      id: '019abcde-0000-7000-8000-000000000002',
      title: 'Welcome',
      text: 'Welcome to AD-142.',
      excerpt: 'Welcome to {{number}}.',
    },
    {
      id: '019abcde-0000-7000-8000-000000000003',
      title: 'Closing',
      text: 'We’re closing this request.',
      excerpt: 'We’re closing this request.',
    },
  ],
};

/**
 * Renders the button next to a stand-in for the text, which takes the focus
 * when a reply is put in, as the editor does.
 *
 * @param options - What to render with.
 * @param options.replies - What the list loads.
 * @param options.text - The field's text.
 * @param options.save - What Save as a reply does.
 * @returns The functions the dialog reports to.
 */
function renderDialog({
  replies = REPLIES,
  text = 'Some text',
  save = vi.fn<SavedRepliesSource['save']>(),
}: {
  replies?: SavedReplyOptions | null;
  text?: string;
  save?: SavedRepliesSource['save'];
} = {}) {
  const onInsert = vi.fn(() => screen.getByRole('textbox', { name: 'Text' }).focus());
  const load = vi.fn(() => Promise.resolve(replies));
  render(
    <>
      <textarea aria-label="Text" />
      <SavedRepliesDialog
        source={{ load, save }}
        text={text}
        disabled={false}
        onInsert={onInsert}
      />
    </>,
  );
  return { onInsert, load, save };
}

describe('SavedRepliesDialog', () => {
  it('lists the staff member’s own replies, then the shared ones', async () => {
    const user = userEvent.setup();
    const { load } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'Saved replies' }));
    const dialog = screen.getByRole('dialog', { name: 'Saved replies' });
    const own = await within(dialog).findByRole('group', { name: 'Your replies' });
    expect(
      within(own)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Printer resetHi {{requester}}, turn it **off** and on again.']);
    const shared = within(dialog).getByRole('group', { name: 'Shared replies' });
    expect(within(shared).getAllByRole('option')).toHaveLength(2);
    expect(load).toHaveBeenCalledOnce();
  });

  it('searches the titles and the texts, case and accents aside', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Saved replies' }));
    const search = await screen.findByRole('combobox', { name: 'Search replies' });
    await user.type(search, 'WELCOME');
    expect(screen.getAllByRole('option').map((option) => option.id)).toHaveLength(1);
    expect(screen.queryByRole('group', { name: 'Your replies' })).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'clösing');
    expect(screen.getByRole('option')).toHaveTextContent('Closing');

    await user.clear(search);
    await user.type(search, 'nothing like it');
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    expect(screen.getByText('No reply matches your search.')).toBeInTheDocument();
  });

  it('puts the reply the arrow keys are on in with Enter, and the text gets the focus', async () => {
    const user = userEvent.setup();
    const { onInsert } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'Saved replies' }));
    const search = await screen.findByRole('combobox', { name: 'Search replies' });
    expect(search).toHaveFocus();
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}');
    const second = screen.getAllByRole('option')[1];
    expect(second).toHaveAttribute('aria-selected', 'true');
    expect(search).toHaveAttribute('aria-activedescendant', second?.id);
    await user.keyboard('{Enter}');

    await waitFor(() => expect(onInsert).toHaveBeenCalledExactlyOnceWith('Welcome to AD-142.'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await afterFocusCleanup();
    expect(screen.getByRole('textbox', { name: 'Text' })).toHaveFocus();
  });

  it('puts a clicked reply in', async () => {
    const user = userEvent.setup();
    const { onInsert } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'Saved replies' }));
    await user.click(await screen.findByRole('option', { name: /^Closing/ }));

    await waitFor(() =>
      expect(onInsert).toHaveBeenCalledExactlyOnceWith('We’re closing this request.'),
    );
  });

  it('gives the button the focus back when it closes without a choice', async () => {
    const user = userEvent.setup();
    const { onInsert } = renderDialog();
    const button = screen.getByRole('button', { name: 'Saved replies' });

    await user.click(button);
    await screen.findByRole('combobox', { name: 'Search replies' });
    await user.keyboard('{Escape}');

    await waitFor(() => expect(button).toHaveFocus());
    expect(onInsert).not.toHaveBeenCalled();
  });

  it('says there are none yet, and how to save one', async () => {
    const user = userEvent.setup();
    renderDialog({ replies: { own: [], shared: [] } });

    await user.click(screen.getByRole('button', { name: 'Saved replies' }));

    expect(await screen.findByText('No saved replies yet')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('says so when the replies can’t be loaded', async () => {
    const user = userEvent.setup();
    renderDialog({ replies: null });

    await user.click(screen.getByRole('button', { name: 'Saved replies' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t be loaded');
  });

  it('saves the field’s text as a reply, and closes', async () => {
    const user = userEvent.setup();
    const save = vi.fn<SavedRepliesSource['save']>(() =>
      Promise.resolve({ ok: true, message: 'Reply added.' }),
    );
    renderDialog({ text: 'Hi {{requester}}', save });

    await user.click(screen.getByRole('button', { name: 'Saved replies' }));
    await user.click(await screen.findByRole('button', { name: 'Save as a reply' }));
    const dialog = screen.getByRole('dialog', { name: 'Save as a reply' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Greeting');
    await user.click(within(dialog).getByRole('button', { name: 'Save reply' }));

    await waitFor(() =>
      expect(save).toHaveBeenCalledExactlyOnceWith('Greeting', 'Hi {{requester}}'),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps the form with what was refused, inside the dialog', async () => {
    const user = userEvent.setup();
    const save = vi.fn<SavedRepliesSource['save']>(() =>
      Promise.resolve({ ok: false, message: 'Enter a title.' }),
    );
    renderDialog({ save });

    await user.click(screen.getByRole('button', { name: 'Saved replies' }));
    await user.click(await screen.findByRole('button', { name: 'Save as a reply' }));
    await user.click(screen.getByRole('button', { name: 'Save reply' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a title.');
    expect(screen.getByRole('dialog', { name: 'Save as a reply' })).toBeInTheDocument();
  });

  it('can’t save an empty text', async () => {
    const user = userEvent.setup();
    renderDialog({ text: '  ' });

    await user.click(screen.getByRole('button', { name: 'Saved replies' }));

    expect(await screen.findByRole('button', { name: 'Save as a reply' })).toBeDisabled();
  });
});

describe('SavedRepliesDialog: where the focus goes', () => {
  it('gives the title the focus in Save as a reply, and the search back after Back', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Saved replies' }));
    await user.click(await screen.findByRole('button', { name: 'Save as a reply' }));
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Back' }));

    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Search replies' })).toHaveFocus(),
    );
  });

  it('gives Save as a reply the focus after Back when there are no replies to search', async () => {
    const user = userEvent.setup();
    renderDialog({ replies: { own: [], shared: [] } });

    await user.click(screen.getByRole('button', { name: 'Saved replies' }));
    await user.click(await screen.findByRole('button', { name: 'Save as a reply' }));
    await user.click(screen.getByRole('button', { name: 'Back' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save as a reply' })).toHaveFocus(),
    );
  });

  it('says the list is closed while nothing matches', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByRole('button', { name: 'Saved replies' }));
    const search = await screen.findByRole('combobox', { name: 'Search replies' });
    expect(search).toHaveAttribute('aria-expanded', 'true');
    await user.type(search, 'nothing like it');

    expect(search).toHaveAttribute('aria-expanded', 'false');
    expect(search).not.toHaveAttribute('aria-controls');
  });
});
