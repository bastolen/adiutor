/**
 * @file Tests for a task's editable description or comment: the Edit button,
 * the editor it opens with the text, saving with the right action and
 * cancelling, and where focus goes.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import renderInLocale from '../../../../../tests/i18n/render';
import { editTaskCommentAction, editTaskDescriptionAction } from './actions';
import EditableTaskText from './editable-task-text';

vi.mock('./actions', () => ({
  editTaskCommentAction: vi.fn(),
  editTaskDescriptionAction: vi.fn(),
}));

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
  it('shows the text with an Edit button named for what it edits', () => {
    renderEditable();

    expect(screen.getByText('On it.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit comment' })).toBeInTheDocument();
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
