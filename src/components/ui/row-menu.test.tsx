/**
 * @file Tests for the "⋯" menu of a list's line: it opens its entries, runs
 * an entry's action with its fields (asking first when it should), tells its
 * caller about the entries that only select, shows a success as a toast and
 * a refusal as a toast and a line beside the button, is busy without losing
 * focus while an action runs, and keeps focus sensible: back on the button
 * after Escape or a question, on the section's heading when the line is gone.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ActionResult } from '@/lib/action-result';
import { defined } from '@/lib/defined';

import nextFrames from '../../../tests/ui/next-frames';
import toastRegion from '../../../tests/ui/toast-region';
import ActionDialog from './action-dialog';
import Card from './card';
import CollapsibleSection from './collapsible-section';
import RowMenu, { type RowMenuItem } from './row-menu';
import { SignedInAsMarker } from './signed-in-as';
import { Toaster } from './toast';
import { useTransientState } from './use-transient-state';

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * Opens the menu of the "Actions for ..." button.
 *
 * @param user - The user.
 * @returns The button.
 */
async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  const button = screen.getByRole('button', { name: 'Actions for Buy milk' });
  await user.click(button);
  return button;
}

describe('RowMenu', () => {
  it('opens a menu of its entries from an icon button named by its label', async () => {
    const user = userEvent.setup();
    const items: RowMenuItem[] = [
      { key: 'edit', label: 'Edit', onSelect: vi.fn() },
      { key: 'up', label: 'Move up', disabled: true, onSelect: vi.fn() },
    ];
    render(<RowMenu label="Actions for Buy milk" items={items} />);

    await openMenu(user);

    const menu = screen.getByRole('menu', { name: 'Actions for Buy milk' });
    expect(within(menu).getByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Move up' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('closes with Escape and puts focus back on its button', async () => {
    const user = userEvent.setup();
    render(
      <RowMenu
        label="Actions for Buy milk"
        items={[{ key: 'edit', label: 'Edit', onSelect: vi.fn() }]}
      />,
    );
    const button = await openMenu(user);

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('tells its caller which plain entry was picked, and does not run the disabled one', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onUp = vi.fn();
    render(
      <RowMenu
        label="Actions for Buy milk"
        items={[
          { key: 'edit', label: 'Edit', onSelect: onEdit },
          { key: 'up', label: 'Move up', disabled: true, onSelect: onUp },
        ]}
      />,
    );
    await openMenu(user);

    await user.click(screen.getByRole('menuitem', { name: 'Move up' }));
    expect(onUp).not.toHaveBeenCalled();
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));

    expect(onEdit).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('runs an entry’s action with its fields, and toasts the success', async () => {
    const user = userEvent.setup();
    const action = vi.fn().mockResolvedValue({ ok: true, message: 'Moved.' });
    render(
      <>
        <Toaster />
        <RowMenu
          label="Actions for Buy milk"
          items={[
            {
              key: 'up',
              label: 'Move up',
              action,
              fields: { itemId: 'item-1' },
              doneMessage: 'Buy milk moved up.',
            },
          ]}
        />
      </>,
    );
    await openMenu(user);

    await user.click(screen.getByRole('menuitem', { name: 'Move up' }));

    await waitFor(() => expect(toastRegion()).toHaveTextContent('Buy milk moved up.'));
    expect(
      Object.fromEntries(defined(action.mock.calls[0], 'the first call')[1] as FormData),
    ).toEqual({ itemId: 'item-1' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions for Buy milk' })).toHaveFocus();
  });

  it('shows a refusal as a toast and a line beside the button', async () => {
    const user = userEvent.setup();
    const action = vi.fn().mockResolvedValue({ ok: false, message: 'The checklist is locked.' });
    render(
      <>
        <Toaster />
        <RowMenu label="Actions for Buy milk" items={[{ key: 'up', label: 'Move up', action }]} />
      </>,
    );
    await openMenu(user);

    await user.click(screen.getByRole('menuitem', { name: 'Move up' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The checklist is locked.');
    expect(toastRegion()).toHaveTextContent('The checklist is locked.');
  });

  it('is busy, not disabled, while the action runs, and the menu does not open then', async () => {
    const user = userEvent.setup();
    /** Finishes the action. */
    let finish: (result: ActionResult) => void = () => undefined;
    const action = vi.fn(
      () =>
        new Promise<ActionResult>((resolve) => {
          finish = resolve;
        }),
    );
    render(
      <RowMenu label="Actions for Buy milk" items={[{ key: 'up', label: 'Move up', action }]} />,
    );
    const button = await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Move up' }));

    await waitFor(() => expect(button).toHaveAttribute('aria-busy', 'true'));
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
    await user.click(button);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await act(async () => finish({ ok: true }));
    await waitFor(() => expect(button).not.toHaveAttribute('aria-busy', 'true'));
  });

  describe('with a question first', () => {
    /**
     * A menu whose "Remove" asks first.
     *
     * @param action - The action.
     */
    function renderAsking(action: () => Promise<ActionResult>) {
      render(
        <RowMenu
          label="Actions for Buy milk"
          items={[
            {
              key: 'remove',
              label: 'Remove',
              tone: 'danger',
              action,
              confirm: { title: 'Remove Buy milk?', description: 'It goes from the checklist.' },
            },
          ]}
        />,
      );
    }

    it('asks first, runs nothing when cancelled, and returns focus to the button', async () => {
      const user = userEvent.setup();
      const action = vi.fn().mockResolvedValue({ ok: true });
      renderAsking(action);
      const button = await openMenu(user);

      await user.click(screen.getByRole('menuitem', { name: 'Remove' }));
      expect(screen.getByRole('alertdialog', { name: 'Remove Buy milk?' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(action).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(button).toHaveFocus();
    });

    it('runs the action once confirmed', async () => {
      const user = userEvent.setup();
      const action = vi.fn().mockResolvedValue({ ok: true });
      renderAsking(action);
      await openMenu(user);

      await user.click(screen.getByRole('menuitem', { name: 'Remove' }));
      await user.click(screen.getByRole('button', { name: 'Remove' }));

      await waitFor(() => expect(action).toHaveBeenCalledOnce());
    });
  });

  it('is turned off while signed in as a user, unless the changes are their own work', () => {
    render(
      <>
        <SignedInAsMarker />
        <RowMenu label="Actions for a" items={[{ key: 'x', label: 'X', onSelect: vi.fn() }]} />
        <RowMenu
          label="Actions for b"
          allowedWhileSignedInAs
          items={[{ key: 'x', label: 'X', onSelect: vi.fn() }]}
        />
      </>,
    );

    expect(screen.getByRole('button', { name: 'Actions for a' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Actions for b' })).toBeEnabled();
  });

  it('moves focus to the section’s heading when the action removes its line', async () => {
    const user = userEvent.setup();
    vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(
      () => [{}] as unknown as DOMRectList,
    );
    /**
     * A card with a section whose only line goes away once its action worked.
     *
     * @returns The page.
     */
    function Lines() {
      const [shown, setShown] = useState(true);
      /**
       * Removes the line, as the refresh after the real action would.
       *
       * @returns The result.
       */
      const action = async (): Promise<ActionResult> => {
        setShown(false);
        return { ok: true, message: 'Removed.' };
      };
      return (
        <main id="main" tabIndex={-1}>
          <Card title="Description">
            <CollapsibleSection title="Checklist">
              {shown ? (
                <RowMenu
                  label="Actions for Buy milk"
                  items={[{ key: 'remove', label: 'Remove', action }]}
                />
              ) : (
                <p>Nothing left.</p>
              )}
            </CollapsibleSection>
          </Card>
        </main>
      );
    }
    render(
      <>
        <Toaster />
        <Lines />
      </>,
    );
    await openMenu(user);

    await user.click(screen.getByRole('menuitem', { name: 'Remove' }));

    await waitFor(() => expect(screen.getByText('Nothing left.')).toBeInTheDocument());
    await nextFrames();
    expect(screen.getByRole('button', { name: 'Checklist' })).toHaveFocus();
  });

  it('opens a caller’s dialog from an entry, and focus returns to the button when it closes', async () => {
    const user = userEvent.setup();
    /**
     * A line whose menu has an "Edit" entry that opens a dialog.
     *
     * @returns The line.
     */
    function Line() {
      const [open, setOpen] = useTransientState(false);
      const buttonRef = useRef<HTMLButtonElement>(null);
      /** Opens the dialog. */
      const openDialog = () => setOpen(true);
      return (
        <>
          <RowMenu
            label="Actions for Buy milk"
            buttonRef={buttonRef}
            items={[
              {
                key: 'edit',
                label: 'Edit',
                opensDialog: true,
                onSelect: openDialog,
              },
            ]}
          />
          <ActionDialog
            action={vi.fn()}
            title="Edit item"
            description="Change its text."
            confirmLabel="Save"
            tone="primary"
            open={open}
            onOpenChange={setOpen}
            returnFocusTo={buttonRef}
          />
        </>
      );
    }
    render(<Line />);
    const button = await openMenu(user);

    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(await screen.findByRole('dialog', { name: 'Edit item' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(button).toHaveFocus();
  });
});
