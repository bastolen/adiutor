/**
 * @file Tests for a value that's shown once: what it says, and that only a
 * deliberate close makes it go.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { defined } from '@/lib/defined';

import Modal from './modal';
import ShownOnce from './shown-once';

/**
 * A dialog that shows a value once it's made, as the app's dialogs do.
 *
 * @returns The page.
 */
function Page() {
  const [open, setOpen] = useState(true);
  const [made, setMade] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <Modal open={open} onOpenChange={setOpen} title="Make an access token">
        {made ? (
          <ShownOnce
            made="Access token made."
            description="Copy it now: it won’t be shown again."
            label="Access token"
            value="adt_test"
            copyLabel="Copy token"
            onClose={() => setOpen(false)}
          />
        ) : (
          <button type="button" onClick={() => setMade(true)}>
            Make
          </button>
        )}
      </Modal>
    </>
  );
}

/**
 * Presses beside the dialog, on the layer over the page.
 *
 * @param user - The person.
 */
async function pressBeside(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(defined(document.querySelector('.bg-overlay'), 'the layer over the page'));
}

describe('ShownOnce', () => {
  it('says what was made, in a field and with a button that copies it', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'Make' }));

    expect(screen.getByRole('status')).toHaveTextContent('Access token made.');
    expect(screen.getByText('Copy it now: it won’t be shown again.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Access token' })).toHaveValue('adt_test');
    expect(screen.getByRole('button', { name: 'Copy token' })).toBeInTheDocument();
  });

  it('stays when someone presses beside the dialog, which closes it before and not after', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Page />);
    await pressBeside(user);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    unmount();

    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'Make' }));
    await pressBeside(user);
    expect(screen.getByRole('textbox', { name: 'Access token' })).toBeInTheDocument();
  });

  it.each(['Escape', 'Done', 'Close'])('goes with %s', async (how) => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'Make' }));
    if (how === 'Escape') {
      await user.keyboard('{Escape}');
    } else {
      await user.click(screen.getByRole('button', { name: how }));
    }
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
