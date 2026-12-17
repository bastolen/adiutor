/**
 * @file Tests for the Checklist card of a task's page: its items in order,
 * each with its box and who ticked it, how many are ticked; nothing for a
 * reader who can't change it while it's empty; and the controls that edit,
 * move, remove and add items only for whoever may, Up and Down off at the
 * ends, until the checklist holds as many items as it may.
 */
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_CHECKLIST_ITEMS } from '@/lib/input-rules';
import type { TaskChecklistItemView, TaskPerson, TaskView } from '@/server/tasks';

import renderInLocale from '../../../../../tests/i18n/render';
import ChecklistCard from './checklist-card';

vi.mock('./checklist-actions', () => ({
  addChecklistItemAction: vi.fn(),
  editChecklistItemAction: vi.fn(),
  moveChecklistItemAction: vi.fn(),
  removeChecklistItemAction: vi.fn(),
  tickChecklistItemAction: vi.fn(),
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

describe('ChecklistCard', () => {
  it('lists the items in order with their boxes and who ticked them, and how many are ticked', () => {
    render(<ChecklistCard task={taskOf()} changes={false} />);

    expect(screen.getByRole('heading', { level: 2, name: 'Checklist' })).toBeInTheDocument();
    expect(screen.getByText('1 of 3 done')).toBeInTheDocument();
    const boxes = within(screen.getByRole('list', { name: 'Checklist' })).getAllByRole('checkbox');
    expect(boxes.map((box) => box.closest('li')?.textContent)).toEqual([
      'Pick the photosTicked by Sam Support 2 hours ago',
      'Ask for the copy',
      'Translate it',
    ]);
    const [first] = boxes;
    expect(first).toBeChecked();
    expect(first).toHaveAccessibleDescription('Ticked by Sam Support 2 hours ago');
    // Only read.
    expect(boxes.every((box) => (box as HTMLInputElement).disabled)).toBe(true);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('says “you” for the reader’s own tick', () => {
    render(
      <ChecklistCard
        task={taskOf([
          { ...(ITEMS[0] as TaskChecklistItemView), checkedBy: { ...SAM, isViewer: true } },
        ])}
        changes={false}
      />,
    );

    expect(screen.getByRole('checkbox')).toHaveAccessibleDescription('Ticked by you 2 hours ago');
  });

  it('shows nothing to a reader who can’t change it while it’s empty', () => {
    const { container } = render(<ChecklistCard task={taskOf([])} changes={false} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('gives whoever may change it the field that adds an item, also while it’s empty', () => {
    render(<ChecklistCard task={taskOf([])} changes />);

    expect(screen.getByText('Nothing on the checklist yet.')).toBeInTheDocument();
    expect(screen.queryByText(/done$/)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'New item' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
  });

  it('gives each item Edit, Up, Down and Remove, naming it, with Up and Down off at the ends', () => {
    render(<ChecklistCard task={taskOf()} changes />);

    for (const box of screen.getAllByRole('checkbox')) {
      expect(box).toBeEnabled();
    }
    expect(screen.getByRole('button', { name: 'Edit “Ask for the copy”' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove “Ask for the copy”' })).toBeInTheDocument();
    const firstUp = screen.getByRole('button', { name: 'Move “Pick the photos” up' });
    expect(firstUp).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Move “Pick the photos” down' })).not.toHaveAttribute(
      'aria-disabled',
    );
    expect(screen.getByRole('button', { name: 'Move “Translate it” down' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Move “Translate it” up' })).not.toHaveAttribute(
      'aria-disabled',
    );
  });

  it('says a checklist is full instead of offering to add another item', () => {
    const many = Array.from({ length: MAX_CHECKLIST_ITEMS }, (_, index) => ({
      id: `item-${index}`,
      text: `Step ${index + 1}`,
      checkedAt: null,
      checkedBy: null,
    }));
    render(<ChecklistCard task={taskOf(many)} changes />);

    expect(
      screen.getByText(
        `This checklist has ${MAX_CHECKLIST_ITEMS} items, as many as a task may have.`,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'New item' })).not.toBeInTheDocument();
  });

  it.each([
    ['nl-NL', 'Checklist', '1 van 3 klaar', 'Afgevinkt door Sam Support'],
    ['es-ES', 'Lista de verificación', '1 de 3 hechos', 'Marcado por Sam Support'],
  ] as const)('speaks %s', (locale, title, progress, tickedBy) => {
    renderInLocale(locale, <ChecklistCard task={taskOf()} changes={false} />);

    expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    expect(screen.getByText(progress)).toBeInTheDocument();
    expect(screen.getByText(tickedBy)).toBeInTheDocument();
  });
});
