/**
 * @file Tests for the Checklist section of a task's Description card: its
 * items in order, each with its box and who ticked it, how many are ticked
 * beside its name; nothing while it's empty and its form is closed; and,
 * only for whoever may change it, each line's "⋯" menu (Edit, Move up and
 * Move down, off at the ends, and Remove) and "Add item", until the
 * checklist holds as many items as it may.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_CHECKLIST_ITEMS } from '@/lib/input-rules';
import type { TaskChecklistItemView, TaskPerson, TaskView } from '@/server/tasks';

import renderInLocale from '../../../../../tests/i18n/render';
import ChecklistSection from './checklist-section';
import { TaskSections } from './task-sections';

// The Add menu's milestone and label dialogs send their changes through these.
vi.mock('./actions', () => ({
  changeTaskLabelsAction: vi.fn(),
  removeTaskMilestoneAction: vi.fn(),
  setTaskMilestoneAction: vi.fn(),
}));

vi.mock('./checklist-actions', () => ({
  addChecklistItemAction: vi.fn(),
  editChecklistItemAction: vi.fn(),
  moveChecklistItemAction: vi.fn(),
  removeChecklistItemAction: vi.fn(),
  tickChecklistItemAction: vi.fn(),
}));

vi.mock('./subtask-actions', () => ({
  addSubtaskAction: vi.fn(),
  createSubtaskAction: vi.fn(),
  removeSubtaskAction: vi.fn(),
}));

// The page's Add menu, beside the sections, links tasks too.
vi.mock('./link-actions', () => ({
  linkTaskAction: vi.fn(),
  unlinkTaskAction: vi.fn(),
  linkRequestAction: vi.fn(),
  unlinkRequestAction: vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-16T12:00:00Z'), toFake: ['Date'] });
  return () => vi.useRealTimers();
});

/** Someone on the staff. */
const SAM: TaskPerson = {
  userId: null,
  name: 'Sam Support',
  staff: true,
  isViewer: false,
  picture: null,
};

/** Three items: the first ticked by Sam, the others not. */
const ITEMS: TaskChecklistItemView[] = [
  {
    id: 'item-1',
    text: 'Pick the photos',
    checkedAt: new Date('2026-12-16T10:00:00Z'),
    checkedBy: SAM,
  },
  { id: 'item-2', text: 'Ask for the copy', checkedAt: null, checkedBy: null },
  { id: 'item-3', text: 'Translate it', checkedAt: null, checkedBy: null },
];

/**
 * A task as its page loads it.
 *
 * @param checklist - Its checklist.
 * @returns The task.
 */
const taskOf = (checklist: TaskChecklistItemView[] = ITEMS) =>
  ({ reference: 'WR-12', checklist }) as TaskView;

/**
 * The section inside what the page puts around it.
 *
 * @param checklist - The task's checklist.
 * @param changes - Whether the reader may change it.
 * @returns The element.
 */
const section = (checklist: TaskChecklistItemView[] = ITEMS, changes = false): ReactElement => (
  <TaskSections>
    <ChecklistSection task={taskOf(checklist)} changes={changes} />
  </TaskSections>
);

describe('ChecklistSection', () => {
  it('lists the items in order with their boxes and who ticked them, and how many are ticked', () => {
    render(section());

    const group = screen.getByRole('group', { name: 'Checklist' });
    expect(within(group).getByRole('button', { name: /^Checklist/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(within(group).getByText('1 of 3 done')).toBeInTheDocument();
    const boxes = within(screen.getByRole('list', { name: 'Checklist' })).getAllByRole('checkbox');
    expect(boxes.map((box) => box.closest('li')?.textContent)).toEqual([
      'Pick the photosTicked by Sam Support 2 hours ago',
      'Ask for the copy',
      'Translate it',
    ]);
    const [first] = boxes;
    expect(first).toBeChecked();
    expect(first).toHaveAccessibleDescription('Ticked by Sam Support 2 hours ago');
    // Only read: no menus, no Add item, no form; only the heading that folds.
    expect(boxes.every((box) => (box as HTMLInputElement).disabled)).toBe(true);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('says “you” for the reader’s own tick', () => {
    render(
      section([
        { ...(ITEMS[0] as TaskChecklistItemView), checkedBy: { ...SAM, isViewer: true } },
        ITEMS[1] as TaskChecklistItemView,
      ]),
    );

    expect(screen.getAllByRole('checkbox')[0]).toHaveAccessibleDescription(
      'Ticked by you 2 hours ago',
    );
  });

  it('starts folded once every item is ticked', () => {
    render(section([ITEMS[0] as TaskChecklistItemView]));

    expect(screen.getByRole('button', { name: /^Checklist/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('shows nothing while it’s empty and its form is closed, also to whoever may change it', () => {
    const { container, rerender } = render(section([], false));
    expect(container).toBeEmptyDOMElement();
    rerender(section([], true));
    expect(container).toBeEmptyDOMElement();
  });

  it('gives whoever may change it Add item, which opens the form, and a menu per line', async () => {
    const user = userEvent.setup();
    render(section(ITEMS, true));

    for (const box of screen.getAllByRole('checkbox')) {
      expect(box).toBeEnabled();
    }
    // No form that's always open.
    expect(screen.queryByRole('textbox', { name: 'New item' })).not.toBeInTheDocument();
    const add = screen.getByRole('button', { name: 'Add item' });
    expect(add).toHaveAttribute('aria-expanded', 'false');
    await user.click(add);
    expect(add).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('textbox', { name: 'New item' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    expect(screen.getAllByRole('button', { name: /^Actions for/ })).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Actions for “Pick the photos”' }));
    const menu = screen.getByRole('menu');
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((entry) => entry.textContent),
    ).toEqual(['Edit', 'Move up', 'Move down', 'Remove']);
    expect(within(menu).getByRole('menuitem', { name: 'Move up' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(within(menu).getByRole('menuitem', { name: 'Move down' })).not.toHaveAttribute(
      'aria-disabled',
    );
  });

  it('turns Move down off on the last line', async () => {
    const user = userEvent.setup();
    render(section(ITEMS, true));

    await user.click(screen.getByRole('button', { name: 'Actions for “Translate it”' }));

    expect(screen.getByRole('menuitem', { name: 'Move down' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: 'Move up' })).not.toHaveAttribute('aria-disabled');
  });

  it('says a checklist is full instead of offering to add another item', () => {
    const many = Array.from({ length: MAX_CHECKLIST_ITEMS }, (_, index) => ({
      id: `item-${index}`,
      text: `Step ${index + 1}`,
      checkedAt: null,
      checkedBy: null,
    }));
    render(section(many, true));

    expect(
      screen.getByText(
        `This checklist has ${MAX_CHECKLIST_ITEMS} items, as many as a task may have.`,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add item' })).not.toBeInTheDocument();
  });

  it.each([
    ['nl-NL', 'Checklist', '1 van 3 klaar', 'Afgevinkt door Sam Support'],
    ['es-ES', 'Lista de verificación', '1 de 3 hechos', 'Marcado por Sam Support'],
  ] as const)('speaks %s', (locale, title, progress, tickedBy) => {
    renderInLocale(locale, section());

    expect(screen.getByRole('group', { name: title })).toBeInTheDocument();
    expect(screen.getByText(progress)).toBeInTheDocument();
    expect(screen.getByText(tickedBy)).toBeInTheDocument();
  });
});
