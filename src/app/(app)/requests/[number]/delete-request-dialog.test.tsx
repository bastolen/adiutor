/**
 * @file Tests for the "Delete request" dialog on a request's page: what it
 * says goes and stays, what it sends, and a refusal.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import { deleteRequestAction } from './actions';
import DeleteRequestDialog from './delete-request-dialog';

vi.mock('./actions', () => ({ deleteRequestAction: vi.fn() }));

afterEach(() => {
  vi.mocked(deleteRequestAction).mockReset();
});

describe('DeleteRequestDialog', () => {
  it('says what goes, and sends the number typed', async () => {
    const user = userEvent.setup();
    vi.mocked(deleteRequestAction).mockResolvedValue({ ok: true });
    render(
      <DeleteRequestDialog request={142} reference="AD-142" hasTime={false} hasTasks={false} />,
    );

    await user.click(screen.getByRole('button', { name: 'Delete request…' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete AD-142 for good?' });
    expect(dialog).toHaveTextContent("This can't be undone.");
    // Nothing about time on a request without any.
    expect(dialog).not.toHaveTextContent('time logged');
    expect(dialog).not.toHaveTextContent('task');
    const field = screen.getByRole('textbox', { name: "This request's number" });
    expect(field).toHaveAccessibleDescription('Type AD-142 to confirm.');
    expect(field).toBeRequired();
    await user.type(field, 'AD-142');
    await user.click(screen.getByRole('button', { name: 'Delete for good' }));

    const [, data] = defined(vi.mocked(deleteRequestAction).mock.calls.at(-1), 'the last call');
    expect(data.get('request')).toBe('142');
    expect(data.get('confirmNumber')).toBe('AD-142');
  });

  it('says that logged time stays in the totals, and a task keeps the text it was given', async () => {
    const user = userEvent.setup();
    render(<DeleteRequestDialog request={142} reference="AD-142" hasTime hasTasks />);

    await user.click(screen.getByRole('button', { name: 'Delete request…' }));

    expect(screen.getByRole('dialog')).toHaveTextContent(
      'The time logged on it stays in the hours report, and in any balance it counts in, without saying what it was for.',
    );
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'A task made from it keeps the title and description it was given.',
    );
  });

  it('keeps the dialog open with the reason when it’s refused', async () => {
    const user = userEvent.setup();
    vi.mocked(deleteRequestAction).mockResolvedValue({
      ok: false,
      message: "That isn't this request's number. Check it and try again.",
    });
    render(
      <DeleteRequestDialog request={142} reference="AD-142" hasTime={false} hasTasks={false} />,
    );

    await user.click(screen.getByRole('button', { name: 'Delete request…' }));
    await user.type(screen.getByRole('textbox'), '12');
    await user.click(screen.getByRole('button', { name: 'Delete for good' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("isn't this request's number");
    expect(screen.getByRole('textbox')).toHaveValue('12');
  });
});
