/**
 * @file Tests for the form that comments on a task: what it sends, that a
 * sent comment empties the field and a refused one keeps it.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import renderInLocale from '../../../../../tests/i18n/render';
import { commentOnTaskAction } from './actions';
import CommentForm from './comment-form';

vi.mock('./actions', () => ({ commentOnTaskAction: vi.fn() }));

afterEach(() => {
  vi.mocked(commentOnTaskAction).mockReset();
});

describe('CommentForm', () => {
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

  it.each([
    ['nl-NL', 'Je opmerking', 'Opmerking plaatsen'],
    ['es-ES', 'Tu comentario', 'Añadir comentario'],
  ] as const)('speaks the reader’s language: %s', (locale, label, submit) => {
    renderInLocale(locale, <CommentForm task="WR-12" />);

    expect(screen.getByRole('textbox', { name: label })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: submit })).toBeInTheDocument();
  });
});
