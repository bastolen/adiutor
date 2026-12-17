/**
 * @file Tests for a request's files under its text: who removed a file shown
 * by name with the mark of a staff member signed in as them, and the removal
 * sending the request's number.
 */
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { RequestAttachmentView, RequestPerson } from '@/server/requests';

import renderInLocale from '../../../../tests/i18n/render';
import RequestAttachmentList, { shownRequestAttachments } from './request-attachment-list';

/** The names of the two sides. */
const NAMES = { company: 'Adiutor Tests', staff: 'Adiutor' };

/** The staff member who removed a file. */
const SAM: RequestPerson = {
  userId: null,
  name: 'Sam Support',
  side: 'staff',
  isViewer: false,
  picture: null,
};

/** A screenshot, and a log that was removed. */
const FILES: RequestAttachmentView[] = [
  {
    id: '0197a3b2-7c41-7e2a-9f10-5b6c7d8e9f3a',
    name: 'error.png',
    size: 240_000,
    preview: true,
    removed: null,
  },
  {
    id: '0197a3b2-7c41-7e2a-9f10-5b6c7d8e9f3b',
    name: 'password.txt',
    size: 15,
    preview: false,
    removed: { by: SAM, at: new Date('2026-11-26T10:00:00Z'), signedInAs: { staffName: 'Ada' } },
  },
];

describe('RequestAttachmentList', () => {
  it('maps a request’s files to the list’s, naming who removed one', () => {
    const shown = shownRequestAttachments(FILES, NAMES);
    expect(shown?.[0]).toEqual({
      id: FILES[0]?.id,
      name: 'error.png',
      size: 240_000,
      preview: true,
      removed: null,
    });
    expect(shown?.[1]?.removed?.by).toBe('Sam Support');
    expect(shownRequestAttachments(undefined, NAMES)).toBeUndefined();
  });

  it('says who removed a file, with the staff member signed in as them', () => {
    renderInLocale('en-US', <RequestAttachmentList attachments={FILES} names={NAMES} />);
    const list = screen.getByRole('list', { name: '2 attachments' });
    expect(within(list).getByText('Removed by Sam Support')).toBeInTheDocument();
    expect(within(list).getByText(/Ada/)).toBeInTheDocument();
  });

  it('removes a file with the request’s number', async () => {
    const action = vi.fn().mockResolvedValue({ ok: true, message: 'error.png removed.' });
    const user = userEvent.setup();
    renderInLocale(
      'en-US',
      <RequestAttachmentList
        attachments={FILES}
        names={NAMES}
        removal={{ request: 142, action }}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Remove error.png' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Remove error.png?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove file' }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    const sent = Object.fromEntries(action.mock.calls[0]?.[1] as FormData);
    expect(sent).toMatchObject({ request: '142', attachment: FILES[0]?.id });
  });
});
