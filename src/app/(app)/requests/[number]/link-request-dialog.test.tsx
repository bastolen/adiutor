/**
 * @file Tests for the "Link a request" dialog on a request's page: what it
 * says and what it sends.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import { changeLinkAction } from './actions';
import LinkRequestDialog from './link-request-dialog';

vi.mock('./actions', () => ({ changeLinkAction: vi.fn() }));

afterEach(() => {
  vi.mocked(changeLinkAction).mockReset();
});

describe('LinkRequestDialog', () => {
  it('sends the number typed, to link it to the request', async () => {
    const user = userEvent.setup();
    vi.mocked(changeLinkAction).mockResolvedValue({ ok: true, message: 'Request linked.' });
    render(<LinkRequestDialog request={142} example="AD-12" />);

    await user.click(screen.getByRole('button', { name: 'Link a request' }));
    const dialog = screen.getByRole('dialog', { name: 'Link a related request' });
    expect(dialog).toHaveTextContent(
      'Both requests show the link, and their history says who made it. Only the staff see links. A request can be linked to at most 20 others.',
    );
    const field = screen.getByRole('textbox', { name: 'Request number' });
    expect(field).toHaveAccessibleDescription('For example AD-12.');
    await user.type(field, 'AD-150');
    await user.click(screen.getByRole('button', { name: 'Link request' }));

    const [, data] = defined(vi.mocked(changeLinkAction).mock.calls.at(-1), 'the last call');
    expect(Object.fromEntries(data)).toEqual({ request: '142', link: 'yes', other: 'AD-150' });
  });
});
