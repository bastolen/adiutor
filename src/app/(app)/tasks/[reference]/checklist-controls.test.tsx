/**
 * @file Tests for the controls of a task's Checklist section: the box that
 * ticks an item as soon as it's pressed (busy and focusable while it saves,
 * back to the saved state when refused), the box a reader can't press, an
 * item's "⋯" menu with the dialog that edits it with the text it started
 * from (focus back on the menu's button) and its Move and Remove entries,
 * and the form that adds one (emptied once it's added, kept when it's
 * refused, focus on the heading once the checklist is full, and no Cancel
 * outside a section).
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import Card from '@/components/ui/card';
import type { ActionResult } from '@/lib/action-result';
import { defined } from '@/lib/defined';
import { TASK_CHECKLIST_ITEM_MAX_LENGTH } from '@/lib/input-rules';

import {
  addChecklistItemAction,
  editChecklistItemAction,
  moveChecklistItemAction,
  removeChecklistItemAction,
  tickChecklistItemAction,
} from './checklist-actions';
import { AddChecklistItem, ChecklistItemMenu, ChecklistTick } from './checklist-controls';

vi.mock('./checklist-actions', () => ({
  addChecklistItemAction: vi.fn(),
  editChecklistItemAction: vi.fn(),
  moveChecklistItemAction: vi.fn(),
  removeChecklistItemAction: vi.fn(),
  tickChecklistItemAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(addChecklistItemAction).mockReset();
  vi.mocked(editChecklistItemAction).mockReset();
  vi.mocked(moveChecklistItemAction).mockReset();
  vi.mocked(removeChecklistItemAction).mockReset();
  vi.mocked(tickChecklistItemAction).mockReset();
});

/** The item the controls are for. */
const ITEM = '019b0000-0000-7000-8000-000000000001';

/**
 * What the last call of an action sent.
 *
 * @param action - The action.
 * @returns The form's fields.
 */
function sent(action: typeof addChecklistItemAction): Record<string, FormDataEntryValue> {
  const [, data] = defined(vi.mocked(action).mock.calls.at(-1), 'the last call');
  return Object.fromEntries(data);
}

describe('ChecklistTick', () => {
  it('ticks the item as soon as it’s pressed, and keeps focus', async () => {
    const user = userEvent.setup();
    vi.mocked(tickChecklistItemAction).mockResolvedValue({ ok: true, message: 'Item ticked.' });
    /**
     * The box, as the page renders it.
     *
     * @param checked - Whether the item is ticked, as the page last loaded it.
     * @returns The element.
     */
    const tick = (checked: boolean) => (
      <ChecklistTick
        task="WR-12"
        item={ITEM}
        text="Pick the photos"
        checked={checked}
        changes
        note={null}
      />
    );
    const { rerender } = render(tick(false));

    const box = screen.getByRole('checkbox', { name: 'Pick the photos' });
    expect(box).not.toBeChecked();
    await user.click(box);

    await waitFor(() => expect(tickChecklistItemAction).toHaveBeenCalledOnce());
    expect(sent(tickChecklistItemAction)).toEqual({ task: 'WR-12', item: ITEM, checked: 'yes' });
    expect(box).toHaveFocus();
    // The refresh that comes with the result brings the ticked item.
    rerender(tick(true));
    expect(box).toBeChecked();
    expect(box).toHaveFocus();
  });

  it('says it’s saving while it is, ignores presses meanwhile, and goes back when refused', async () => {
    /** Settles the save, which the test holds back until it has checked the busy state. */
    let finish: (result: ActionResult) => void = () => {};
    vi.mocked(tickChecklistItemAction).mockImplementation(
      () =>
        new Promise<ActionResult>((resolve) => {
          finish = resolve;
        }),
    );
    const user = userEvent.setup();
    render(
      <ChecklistTick task="WR-12" item={ITEM} text="Pick the photos" checked changes note={null} />,
    );

    const box = screen.getByRole('checkbox', { name: 'Pick the photos' });
    await user.click(box);
    await waitFor(() => expect(box).toHaveAttribute('aria-busy', 'true'));
    expect(box).toHaveAttribute('aria-disabled', 'true');
    expect(box).not.toBeDisabled();
    expect(box).not.toBeChecked();
    expect(screen.getByRole('status')).toHaveTextContent('Saving…');
    // A second press while it saves changes nothing.
    await user.click(box);
    expect(box).not.toBeChecked();
    expect(tickChecklistItemAction).toHaveBeenCalledOnce();
    expect(sent(tickChecklistItemAction)).toMatchObject({ checked: 'no' });

    finish({ ok: false, message: 'The item is gone.' });

    expect(await screen.findByRole('alert')).toHaveTextContent('The item is gone.');
    expect(box).toBeChecked();
    expect(box).not.toHaveAttribute('aria-busy');
  });

  it('is a box that can’t be pressed for a reader who can’t change it, with who ticked it', () => {
    render(
      <ChecklistTick
        task="WR-12"
        item={ITEM}
        text="Pick the photos"
        checked
        changes={false}
        note="Ticked by Sam Support"
      />,
    );

    const box = screen.getByRole('checkbox', { name: 'Pick the photos' });
    expect(box).toBeChecked();
    expect(box).toBeDisabled();
    expect(box).toHaveAccessibleDescription('Ticked by Sam Support');
  });
});

describe('ChecklistItemMenu', () => {
  it('edits the item in a dialog that sends the text it started from, focus back on the menu', async () => {
    const user = userEvent.setup();
    vi.mocked(editChecklistItemAction).mockResolvedValue({ ok: true, message: 'Item saved.' });
    render(<ChecklistItemMenu task="WR-12" item={ITEM} text="Pick the photos" first last />);

    const button = screen.getByRole('button', { name: 'Actions for “Pick the photos”' });
    await user.click(button);
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit item' });
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
    expect(dialog).toHaveTextContent('It keeps its place on the list, ticked or not.');
    const field = screen.getByRole('textbox', { name: 'Item' });
    expect(field).toHaveValue('Pick the photos');
    expect(field).toHaveAttribute('maxlength', String(TASK_CHECKLIST_ITEM_MAX_LENGTH));
    await user.clear(field);
    await user.type(field, 'Pick six photos');
    await user.click(screen.getByRole('button', { name: 'Save item' }));

    await waitFor(() => expect(editChecklistItemAction).toHaveBeenCalledOnce());
    expect(sent(editChecklistItemAction)).toEqual({
      task: 'WR-12',
      item: ITEM,
      was: 'Pick the photos',
      text: 'Pick six photos',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('sends the text it opened with, also after the item changed behind the dialog', async () => {
    const user = userEvent.setup();
    vi.mocked(editChecklistItemAction).mockResolvedValue({ ok: false, message: 'Changed.' });
    const { rerender } = render(
      <ChecklistItemMenu task="WR-12" item={ITEM} text="Pick the photos" first last />,
    );

    await user.click(screen.getByRole('button', { name: 'Actions for “Pick the photos”' }));
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(screen.getByRole('dialog', { name: 'Edit item' })).toBeInTheDocument();
    // A refused save refreshes the page behind the dialog, where a colleague's text now stands.
    rerender(<ChecklistItemMenu task="WR-12" item={ITEM} text="Pick six photos" first last />);
    await user.click(screen.getByRole('button', { name: 'Save item' }));

    await waitFor(() => expect(editChecklistItemAction).toHaveBeenCalledOnce());
    expect(sent(editChecklistItemAction)).toMatchObject({ was: 'Pick the photos' });
  });

  it('moves the item down, and removes it once that’s confirmed', async () => {
    const user = userEvent.setup();
    vi.mocked(moveChecklistItemAction).mockResolvedValue({ ok: true, message: 'Item moved.' });
    vi.mocked(removeChecklistItemAction).mockResolvedValue({ ok: true, message: 'Removed.' });
    render(
      <ChecklistItemMenu task="WR-12" item={ITEM} text="Pick the photos" first last={false} />,
    );
    const button = screen.getByRole('button', { name: 'Actions for “Pick the photos”' });

    await user.click(button);
    expect(screen.getByRole('menuitem', { name: 'Move up' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await user.click(screen.getByRole('menuitem', { name: 'Move down' }));
    await waitFor(() => expect(moveChecklistItemAction).toHaveBeenCalledOnce());
    expect(sent(moveChecklistItemAction)).toEqual({ task: 'WR-12', item: ITEM, direction: 'down' });

    await waitFor(() => expect(button).not.toHaveAttribute('aria-busy'));
    await user.click(button);
    await user.click(screen.getByRole('menuitem', { name: 'Remove' }));
    const question = screen.getByRole('alertdialog', { name: 'Remove this item?' });
    expect(question).toHaveTextContent('“Pick the photos” is taken off the checklist for good.');
    expect(removeChecklistItemAction).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Remove item' }));
    await waitFor(() => expect(removeChecklistItemAction).toHaveBeenCalledOnce());
    expect(sent(removeChecklistItemAction)).toEqual({ task: 'WR-12', item: ITEM });
  });
});

describe('AddChecklistItem', () => {
  it('adds an item, and empties the field for the next one', async () => {
    const user = userEvent.setup();
    vi.mocked(addChecklistItemAction).mockResolvedValue({ ok: true, message: 'Item added.' });
    render(<AddChecklistItem task="WR-12" />);

    const field = screen.getByRole('textbox', { name: 'New item' });
    expect(field).toBeRequired();
    expect(field).toHaveAttribute('maxlength', String(TASK_CHECKLIST_ITEM_MAX_LENGTH));
    await user.type(field, 'Pick the photos{Enter}');

    await waitFor(() => expect(addChecklistItemAction).toHaveBeenCalledOnce());
    expect(sent(addChecklistItemAction)).toEqual({ task: 'WR-12', text: 'Pick the photos' });
    await waitFor(() => expect(field).toHaveValue(''));
    expect(field).toHaveFocus();
  });

  it('has no Cancel outside a section', () => {
    render(<AddChecklistItem task="WR-12" />);

    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
  });

  it('moves focus to the card’s heading once the item that fills the checklist takes it away', async () => {
    const user = userEvent.setup();
    vi.mocked(addChecklistItemAction).mockResolvedValue({ ok: true, message: 'Item added.' });
    /**
     * The card with the field, or with the line that says the checklist is full.
     *
     * @param full - Whether the checklist is full.
     * @returns The element.
     */
    const card = (full: boolean) => (
      <Card title="Checklist">{full ? <p>Full.</p> : <AddChecklistItem task="WR-12" />}</Card>
    );
    const { rerender } = render(card(false));

    await user.type(screen.getByRole('textbox', { name: 'New item' }), 'Step 50{Enter}');
    await waitFor(() => expect(addChecklistItemAction).toHaveBeenCalledOnce());
    // The refresh brings the full checklist.
    rerender(card(true));

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Checklist' })).toHaveFocus());
  });

  it('keeps the text when the item is refused, and says why', async () => {
    const user = userEvent.setup();
    vi.mocked(addChecklistItemAction).mockResolvedValue({ ok: false, message: 'Refused.' });
    render(<AddChecklistItem task="WR-12" />);

    await user.type(screen.getByRole('textbox', { name: 'New item' }), 'Pick the photos');
    await user.click(screen.getByRole('button', { name: 'Add' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Refused.');
    expect(screen.getByRole('textbox', { name: 'New item' })).toHaveValue('Pick the photos');
  });
});
