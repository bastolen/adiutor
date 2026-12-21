/**
 * @file Tests for the "Edited" mark after an edited text's time, and the
 * earlier versions it opens for the staff, which a staff Admin deletes for
 * good there.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import type { RequestText } from '@/server/requests';

import { deleteVersionAction } from './actions';
import EditedNote from './edited-note';

vi.mock('./actions', () => ({ deleteVersionAction: vi.fn() }));

// The texts are shown with Adiutor's own address, whose staff pages they don't link to.
vi.mock('@/lib/env', () => ({ appUrl: 'https://adiutor.dev' }));

/** The names of the two sides. */
const NAMES = { company: 'Adiutor Tests Alpha', staff: 'Adiutor Tests' };

/** Where the text is from. */
const SOURCE = {
  url: 'https://adiutor.test/requests/142',
  writer: 'Casey Client',
  at: new Date('2026-11-13T09:00:00Z'),
};

/**
 * Renders the note for a text.
 *
 * @param text - The text.
 * @param deleteFrom - The request's number, for a reader who may delete versions.
 */
function renderNote(text: RequestText, deleteFrom: number | null = null) {
  render(
    <p>
      <EditedNote
        text={text}
        id="description"
        source={SOURCE}
        names={NAMES}
        deleteFrom={deleteFrom}
      />
    </p>,
  );
}

describe('EditedNote', () => {
  it('says nothing about a text that was never edited', () => {
    renderNote({ text: 'As written.', format: 'markdown', editedAt: null });

    expect(screen.queryByText('Edited')).not.toBeInTheDocument();
  });

  it('marks an edited text, with when on hover, as text for the company', () => {
    renderNote({
      text: 'Changed.',
      format: 'markdown',
      editedAt: new Date('2026-11-14T10:30:00Z'),
    });

    expect(screen.getByText('Edited')).toHaveAttribute('title', 'Edited Nov 14, 2026, 10:30');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('opens the earlier versions for the staff, newest first, with who changed them', async () => {
    const user = userEvent.setup();
    renderNote({
      text: 'Third.',
      format: 'markdown',
      editedAt: new Date('2026-11-14T10:30:00Z'),
      versions: [
        {
          id: 'second',
          deleted: false,
          text: 'Second.',
          format: 'markdown',
          editedBy: {
            userId: 'sam',
            name: 'Sam Support',
            side: 'staff',
            isViewer: false,
            picture: null,
          },
          at: new Date('2026-11-14T10:30:00Z'),
        },
        {
          id: 'first',
          deleted: false,
          text: 'First.',
          format: 'plain',
          editedBy: { userId: null, name: null, side: 'company', isViewer: false, picture: null },
          at: new Date('2026-11-13T12:00:00Z'),
        },
      ],
    });

    await user.click(screen.getByRole('button', { name: 'Edited' }));

    const dialog = screen.getByRole('dialog', { name: 'Earlier versions' });
    // Wide, since a text can hold code and tables.
    expect(dialog).toHaveClass('max-w-3xl');
    const versions = [...dialog.querySelectorAll('li')].map((item) => item.textContent);
    expect(versions[0]).toContain('Sam Support changed this on Nov 14, 2026, 10:30.');
    expect(versions[0]).toContain('Second.');
    // Someone without a name, or whose account is gone, is named by their side.
    expect(versions[1]).toContain('Adiutor Tests Alpha changed this on Nov 13, 2026, 12:00.');
    expect(versions[1]).toContain('First.');
    // Every version is there: nothing says some aren't.
    expect(dialog).not.toHaveTextContent('older version');
  });

  it('says how many older versions there are besides the ones it shows', async () => {
    const user = userEvent.setup();
    renderNote({
      text: 'Third.',
      format: 'markdown',
      editedAt: new Date('2026-11-14T10:30:00Z'),
      versions: [
        {
          id: 'second',
          deleted: false,
          text: 'Second.',
          format: 'markdown',
          editedBy: { userId: null, name: null, side: 'company', isViewer: false, picture: null },
          at: new Date('2026-11-14T10:30:00Z'),
        },
      ],
      olderVersions: 31,
    });

    await user.click(screen.getByRole('button', { name: 'Edited' }));

    const dialog = screen.getByRole('dialog', { name: 'Earlier versions' });
    expect(dialog.querySelectorAll('li')).toHaveLength(1);
    expect(dialog).toHaveTextContent("31 older versions aren't shown.");
  });

  it('says when the last edit and a version were made while signed in as the editor', async () => {
    const user = userEvent.setup();
    const editedBy = {
      userId: null,
      name: 'Casey Client',
      side: 'company',
      isViewer: true,
    } as const;
    renderNote({
      text: 'Second.',
      format: 'markdown',
      editedAt: new Date('2026-11-14T10:30:00Z'),
      editedSignedInAs: { staffName: 'Ann Staff', editedBy: { ...editedBy, picture: null } },
      versions: [
        {
          id: 'first',
          deleted: false,
          text: 'First.',
          format: 'markdown',
          editedBy: { ...editedBy, picture: null },
          signedInAs: { staffName: null },
          at: new Date('2026-11-14T10:30:00Z'),
        },
      ],
    });

    expect(screen.getByText('Ann Staff made this edit while signed in as you')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edited' }));
    const dialog = screen.getByRole('dialog', { name: 'Earlier versions' });
    expect(dialog).toHaveTextContent('A staff member made this edit while signed in as you');
  });

  /** A text with one version that's there and one that was deleted. */
  const EDITED: RequestText = {
    text: 'Third.',
    format: 'markdown',
    editedAt: new Date('2026-11-14T10:30:00Z'),
    versions: [
      {
        id: 'second',
        deleted: false,
        text: 'My password is swordfish.',
        format: 'markdown',
        editedBy: { userId: null, name: null, side: 'company', isViewer: false, picture: null },
        at: new Date('2026-11-14T10:30:00Z'),
      },
      {
        id: 'first',
        deleted: true,
        text: '',
        format: 'markdown',
        editedBy: { userId: null, name: null, side: 'company', isViewer: false, picture: null },
        at: new Date('2026-11-13T12:00:00Z'),
      },
    ],
  };

  it('says which version was deleted, and offers most of the staff no way to delete one', async () => {
    const user = userEvent.setup();
    renderNote(EDITED);

    await user.click(screen.getByRole('button', { name: 'Edited' }));

    const versions = screen.getAllByRole('listitem');
    expect(versions[0]).not.toHaveTextContent('This version was deleted.');
    // Who changed it and when stays.
    expect(versions[1]).toHaveTextContent('changed this on Nov 13, 2026, 12:00.');
    expect(versions[1]).toHaveTextContent('This version was deleted.');
    expect(screen.queryByRole('button', { name: /^Delete/ })).not.toBeInTheDocument();
  });

  it('lets a staff Admin delete a version that’s still there, after a question', async () => {
    const user = userEvent.setup();
    vi.mocked(deleteVersionAction).mockResolvedValue({ ok: true });
    renderNote(EDITED, 142);

    await user.click(screen.getByRole('button', { name: 'Edited' }));
    // One button: the deleted version has none.
    await user.click(screen.getByRole('button', { name: /^Delete/ }));
    const question = screen.getByRole('alertdialog', {
      name: 'Delete this earlier version for good?',
    });
    expect(question).toHaveTextContent("this can't be undone");
    expect(deleteVersionAction).not.toHaveBeenCalled();
    await user.click(within(question).getByRole('button', { name: 'Delete for good' }));

    const [, data] = defined(vi.mocked(deleteVersionAction).mock.calls.at(-1), 'the last call');
    expect(data.get('request')).toBe('142');
    expect(data.get('version')).toBe('second');
  });
});
