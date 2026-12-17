/**
 * @file Tests for a task's editable description or comment: the Edit button,
 * the editor it opens with the text and whom it offers at "@", saving with
 * the right action and cancelling, and where focus goes.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import MarkdownField from '@/components/ui/markdown/markdown-field';
import { defined } from '@/lib/defined';

import renderInLocale from '../../../../../tests/i18n/render';
import { taskMentionChoicesAction } from '../../_tasks/mention-actions';
import { editTaskCommentAction, editTaskDescriptionAction } from './actions';
import EditableTaskText from './editable-task-text';

vi.mock('./actions', () => ({
  editTaskCommentAction: vi.fn(),
  editTaskDescriptionAction: vi.fn(),
}));
// The list of people at "@" is asked from the server, which isn't here.
vi.mock('../../_tasks/mention-actions', () => ({ taskMentionChoicesAction: vi.fn() }));
// The field itself, watched for what it's given.
vi.mock(import('@/components/ui/markdown/markdown-field'), async (importOriginal) => {
  const actual = await importOriginal();
  return { default: vi.fn(actual.default) };
});

/**
 * Asks the Markdown field for the people its text can mention, as its editor
 * does when someone types "@".
 *
 * @returns What the field's loader gave.
 */
async function loadFieldMentions() {
  const props = defined(vi.mocked(MarkdownField).mock.lastCall, 'the field')[0];
  return defined(props.mentions, 'the field’s mentions')();
}

afterEach(() => {
  vi.mocked(editTaskCommentAction).mockReset();
  vi.mocked(editTaskDescriptionAction).mockReset();
});

/**
 * Renders a text its reader may edit.
 *
 * @param comment - The comment's ID, or `null` for the description.
 */
function renderEditable(comment: string | null = 'comment-1') {
  renderInLocale(
    'en-US',
    <EditableTaskText task="WR-12" comment={comment} edit={{ markdown: 'On it.', edits: 2 }}>
      <p>On it.</p>
    </EditableTaskText>,
  );
}

describe('EditableTaskText', () => {
  it('offers to add files while people can attach them, counting the files the text has', async () => {
    const user = userEvent.setup();
    renderInLocale(
      'en-US',
      <EditableTaskText
        task="WR-12"
        comment={null}
        edit={{ markdown: 'On it.', edits: 0 }}
        attaching={{ maxFileMb: 10 }}
        attached={3}
      >
        <p>On it.</p>
      </EditableTaskText>,
    );

    await user.click(screen.getByRole('button', { name: 'Edit description' }));
    expect(screen.getByRole('button', { name: 'Attach files' })).toBeInTheDocument();
    expect(
      screen.getByText('You can also drop or paste files: up to 7 of at most 10 MB each.'),
    ).toBeInTheDocument();
  });

  it('offers no files for a text that has as many as it may, nor while attaching is off', async () => {
    const user = userEvent.setup();
    const { unmount } = renderInLocale(
      'en-US',
      <EditableTaskText
        task="WR-12"
        comment="comment-1"
        edit={{ markdown: 'On it.', edits: 0 }}
        attaching={{ maxFileMb: 10 }}
        attached={10}
      >
        <p>On it.</p>
      </EditableTaskText>,
    );
    await user.click(screen.getByRole('button', { name: 'Edit comment' }));
    expect(screen.queryByRole('button', { name: 'Attach files' })).toBeNull();
    unmount();

    renderEditable();
    await user.click(screen.getByRole('button', { name: 'Edit comment' }));
    expect(screen.queryByRole('button', { name: 'Attach files' })).toBeNull();
  });

  it('shows the text with an Edit button named for what it edits', () => {
    renderEditable();

    expect(screen.getByText('On it.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit comment' })).toBeInTheDocument();
  });

  it('opens the editor with the text and its mentions, offering whom it can mention', async () => {
    vi.mocked(taskMentionChoicesAction).mockResolvedValue([]);
    const user = userEvent.setup();
    renderEditable();

    await user.click(screen.getByRole('button', { name: 'Edit comment' }));

    expect(vi.mocked(MarkdownField).mock.lastCall?.[0]).toMatchObject({
      defaultValue: 'On it.',
    });
    expect(await loadFieldMentions()).toEqual([]);
    expect(taskMentionChoicesAction).toHaveBeenCalledWith({ task: 'WR-12' });
  });

  it('saves a comment with its ID and how many edits it started from', async () => {
    vi.mocked(editTaskCommentAction).mockResolvedValue({ ok: true, message: 'Changes saved.' });
    const user = userEvent.setup();
    renderEditable();

    await user.click(screen.getByRole('button', { name: 'Edit comment' }));
    const field = screen.getByRole('textbox', { name: 'Comment' });
    expect(field).toHaveValue('On it.');
    expect(field).toHaveFocus();
    await user.type(field, ' Back tomorrow.');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(editTaskCommentAction).toHaveBeenCalledOnce());
    expect(
      Object.fromEntries(defined(vi.mocked(editTaskCommentAction).mock.calls[0], 'the call')[1]),
    ).toEqual({ task: 'WR-12', comment: 'comment-1', edits: '2', text: 'On it. Back tomorrow.' });
    expect(editTaskDescriptionAction).not.toHaveBeenCalled();
    // Back to the text, with focus on the button that opened the editor.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit comment' })).toHaveFocus());
  });

  it('saves the description, which may be emptied, without a comment', async () => {
    vi.mocked(editTaskDescriptionAction).mockResolvedValue({ ok: true, message: 'Changes saved.' });
    const user = userEvent.setup();
    renderEditable(null);

    await user.click(screen.getByRole('button', { name: 'Edit description' }));
    const field = screen.getByRole('textbox', { name: 'Description' });
    expect(field).not.toBeRequired();
    await user.clear(field);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(editTaskDescriptionAction).toHaveBeenCalledOnce());
    expect(
      Object.fromEntries(
        defined(vi.mocked(editTaskDescriptionAction).mock.calls[0], 'the call')[1],
      ),
    ).toEqual({ task: 'WR-12', edits: '2', text: '' });
  });

  it('keeps the editor open, with what was typed, when the save is refused', async () => {
    vi.mocked(editTaskCommentAction).mockResolvedValue({
      ok: false,
      message: 'Someone edited this text in the meantime. Check it and try again.',
    });
    const user = userEvent.setup();
    renderEditable();

    await user.click(screen.getByRole('button', { name: 'Edit comment' }));
    await user.type(screen.getByRole('textbox', { name: 'Comment' }), ' More.');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('edited this text in the meantime');
    expect(screen.getByRole('textbox', { name: 'Comment' })).toHaveValue('On it. More.');
  });

  it('keeps the count it opened with while the page behind it refreshes', async () => {
    vi.mocked(editTaskCommentAction).mockResolvedValue({ ok: false, message: 'Refused.' });
    /**
     * The text, with a button that stands for the page refreshing after a colleague's edit.
     *
     * @returns The harness.
     */
    function Refreshing() {
      const [edits, setEdits] = useState(2);
      return (
        <>
          <button type="button" onClick={() => setEdits(3)}>
            Refresh
          </button>
          <EditableTaskText task="WR-12" comment="comment-1" edit={{ markdown: 'On it.', edits }}>
            <p>On it.</p>
          </EditableTaskText>
        </>
      );
    }
    const user = userEvent.setup();
    renderInLocale('en-US', <Refreshing />);
    /**
     * How many edits the last save said it started from.
     *
     * @returns The count, as sent.
     */
    const sentEdits = () =>
      Object.fromEntries(defined(vi.mocked(editTaskCommentAction).mock.lastCall, 'the call')[1])
        .edits;

    await user.click(screen.getByRole('button', { name: 'Edit comment' }));
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(editTaskCommentAction).toHaveBeenCalledOnce());
    // Saving again is refused again, rather than replacing the edit the editor doesn't show.
    expect(sentEdits()).toBe('2');

    // Opened again, the editor starts from the text as it is now.
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit comment' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(editTaskCommentAction).toHaveBeenCalledTimes(2));
    expect(sentEdits()).toBe('3');
  });

  it('puts the text back on Cancel, without saving, and focus on the Edit button', async () => {
    const user = userEvent.setup();
    renderEditable();

    await user.click(screen.getByRole('button', { name: 'Edit comment' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByText('On it.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit comment' })).toHaveFocus();
    expect(editTaskCommentAction).not.toHaveBeenCalled();
  });

  it.each([
    ['nl-NL', 'Opmerking bewerken'],
    ['es-ES', 'Editar comentario'],
  ] as const)('names its button in the reader’s language: %s', (locale, name) => {
    renderInLocale(
      locale,
      <EditableTaskText task="WR-12" comment="comment-1" edit={{ markdown: 'Ok.', edits: 0 }}>
        <p>Ok.</p>
      </EditableTaskText>,
    );

    expect(screen.getByRole('button', { name })).toBeInTheDocument();
  });
});
