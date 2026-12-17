/**
 * @file Tests for the controls of a task's Checklist card: the box that
 * ticks an item as soon as it's pressed (busy and focusable while it saves,
 * back to the saved state when refused), the box a reader can't press, the
 * dialog that edits an item with the text it started from, and the field
 * that adds one (emptied once it's added, kept when it's refused, focus on
 * the card's heading once the checklist is full).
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
  tickChecklistItemAction,
} from './checklist-actions';
import { AddChecklistItem, ChecklistTick, EditChecklistItem } from './checklist-controls';

vi.mock('./checklist-actions', () => ({
  addChecklistItemAction: vi.fn(),
  editChecklistItemAction: vi.fn(),
  tickChecklistItemAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(addChecklistItemAction).mockReset();
  vi.mocked(editChecklistItemAction).mockReset();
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

describe('EditChecklistItem', () => {
  it('sends the new text with the one it started from', async () => {
    const user = userEvent.setup();
    vi.mocked(editChecklistItemAction).mockResolvedValue({ ok: true, message: 'Item saved.' });
    render(<EditChecklistItem task="WR-12" item={ITEM} text="Pick the photos" />);

    await user.click(screen.getByRole('button', { name: 'Edit “Pick the photos”' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit item' });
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
