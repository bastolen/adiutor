/**
 * @file Tests for the form that comments on a task: what it sends, that a
 * sent comment empties the field and a refused one keeps it, whom it offers
 * at "@", and its files while people can attach them.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import MarkdownField from '@/components/ui/markdown/markdown-field';
import { defined } from '@/lib/defined';

import renderInLocale from '../../../../../tests/i18n/render';
import { taskMentionChoicesAction } from '../../_tasks/mention-actions';
import { commentOnTaskAction } from './actions';
import CommentForm from './comment-form';

vi.mock('./actions', () => ({ commentOnTaskAction: vi.fn() }));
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
  vi.mocked(commentOnTaskAction).mockReset();
});

describe('CommentForm', () => {
  it('offers files only while people can attach them', () => {
    const { unmount } = renderInLocale('en-US', <CommentForm task="WR-12" />);
    expect(screen.queryByRole('button', { name: 'Attach files' })).toBeNull();
    unmount();

    renderInLocale('en-US', <CommentForm task="WR-12" attaching={{ maxFileMb: 10 }} />);
    expect(screen.getByRole('button', { name: 'Attach files' })).toBeInTheDocument();
  });

  it('sends the comment for the task, then empties the field', async () => {
    vi.mocked(commentOnTaskAction).mockResolvedValue({ ok: true, message: 'Comment added.' });
    const user = userEvent.setup();
    renderInLocale('en-US', <CommentForm task="WR-12" />);

    const field = screen.getByRole('textbox', { name: 'Your comment' });
    expect(field).toBeRequired();
    await user.type(field, 'On it.');
    await user.click(screen.getByRole('button', { name: 'Add comment' }));

    await waitFor(() => expect(commentOnTaskAction).toHaveBeenCalledOnce());
    expect(
      Object.fromEntries(defined(vi.mocked(commentOnTaskAction).mock.calls[0], 'the call')[1]),
    ).toEqual({ task: 'WR-12', text: 'On it.' });
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Your comment' })).toHaveValue(''),
    );
  });

  it('says why a comment was refused, and keeps what was typed', async () => {
    vi.mocked(commentOnTaskAction).mockResolvedValue({
      ok: false,
      message: 'This project is archived. Restore it to change it.',
    });
    const user = userEvent.setup();
    renderInLocale('en-US', <CommentForm task="WR-12" />);

    await user.type(screen.getByRole('textbox', { name: 'Your comment' }), 'On it.');
    await user.click(screen.getByRole('button', { name: 'Add comment' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('This project is archived.');
    expect(screen.getByRole('textbox', { name: 'Your comment' })).toHaveValue('On it.');
  });

  it('offers the people the comment can mention in its task', async () => {
    const people = [{ key: 'key-of-sam', name: 'Sam Support', label: 'Adiutor Tests' }];
    vi.mocked(taskMentionChoicesAction).mockResolvedValue(people);
    renderInLocale('en-US', <CommentForm task="WR-12" />);

    expect(await loadFieldMentions()).toEqual(people);
    expect(taskMentionChoicesAction).toHaveBeenCalledWith({ task: 'WR-12' });
  });

  it.each([
    ['nl-NL', 'Je opmerking', 'Opmerking plaatsen'],
    ['es-ES', 'Tu comentario', 'Añadir comentario'],
  ] as const)('speaks the reader’s language: %s', (locale, label, submit) => {
    renderInLocale(locale, <CommentForm task="WR-12" />);

    expect(screen.getByRole('textbox', { name: label })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: submit })).toBeInTheDocument();
  });
});
