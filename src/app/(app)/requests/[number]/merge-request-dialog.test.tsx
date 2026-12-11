/**
 * @file Tests for the "Merge into another request" dialog on a request's
 * page: what it says and what it sends.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import { mergeRequestAction } from './actions';
import MergeRequestDialog from './merge-request-dialog';

vi.mock('./actions', () => ({ mergeRequestAction: vi.fn() }));

afterEach(() => {
  vi.mocked(mergeRequestAction).mockReset();
});

describe('MergeRequestDialog', () => {
  it('says what a merge does and sends the number typed', async () => {
    const user = userEvent.setup();
    vi.mocked(mergeRequestAction).mockResolvedValue({ ok: true, message: 'Request merged.' });
    render(<MergeRequestDialog request={142} example="AD-12" />);

    await user.click(screen.getByRole('button', { name: 'Merge into another request…' }));
    const dialog = screen.getByRole('dialog', { name: 'Merge into another request' });
    expect(dialog).toHaveTextContent(
      'For a request that repeats another one. This request is cancelled and points to that one; its replies and files stay here, and the people on it are subscribed to that one. Reopening it ends the merge.',
    );
    const field = screen.getByRole('textbox', { name: 'Number of the request it repeats' });
    expect(field).toHaveAccessibleDescription('For example AD-12.');
    await user.type(field, 'AD-12');
    await user.click(screen.getByRole('button', { name: 'Merge request' }));

    const [, data] = defined(vi.mocked(mergeRequestAction).mock.calls.at(-1), 'the last call');
    expect(Object.fromEntries(data)).toEqual({ request: '142', into: 'AD-12' });
  });

  it('shows a refusal inside the dialog', async () => {
    const user = userEvent.setup();
    vi.mocked(mergeRequestAction).mockResolvedValue({
      ok: false,
      message: 'This request is done or cancelled by now, so it can’t be merged. Reopen it first.',
    });
    render(<MergeRequestDialog request={142} example="AD-12" />);

    await user.click(screen.getByRole('button', { name: 'Merge into another request…' }));
    await user.type(
      screen.getByRole('textbox', { name: 'Number of the request it repeats' }),
      '12',
    );
    await user.click(screen.getByRole('button', { name: 'Merge request' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This request is done or cancelled by now',
    );
    expect(screen.getByRole('dialog', { name: 'Merge into another request' })).toBeInTheDocument();
  });
});
