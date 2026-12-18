/**
 * @file Tests for what a task's page adds to and folds: the Add menu offers
 * only what the reader may add (no button with nothing), an entry opens its
 * section's form with the cursor in the field, "Existing task as a
 * subtask…" opens its dialog with focus back on the menu's button; a
 * section is nothing while it's empty and its form is closed, Cancel
 * returns focus to what opened the form and takes an empty section away,
 * "Add item" opens and closes the form (`aria-expanded`), the heading folds
 * (folded at first when nothing is left to do, folding closes the form),
 * the section stays with focus on its name when its last line goes (one
 * without a form goes too, its card's heading taking focus), "Linked task…"
 * opens the dialog that links one, "Milestone…" and "Labels…" open the dialogs that
 * put it in a milestone and label it (the milestone's staying open when a
 * refused save takes its entry away), and a reader who may not change it gets
 * no controls.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import stubLayout from '../../../../../tests/ui/layout';
import { setTaskMilestoneAction } from './actions';
import { AddChecklistItem } from './checklist-controls';
import { MilestoneDialogHost } from './milestone-labels';
import { AddToTaskMenu, TaskSection, TaskSections } from './task-sections';

vi.mock('./checklist-actions', () => ({
  addChecklistItemAction: vi.fn(),
  editChecklistItemAction: vi.fn(),
  moveChecklistItemAction: vi.fn(),
  removeChecklistItemAction: vi.fn(),
  tickChecklistItemAction: vi.fn(),
}));

vi.mock('./actions', () => ({
  changeTaskLabelsAction: vi.fn(),
  removeTaskMilestoneAction: vi.fn(),
  setTaskMilestoneAction: vi.fn(),
}));

vi.mock('./link-actions', () => ({
  linkTaskAction: vi.fn(),
  unlinkTaskAction: vi.fn(),
  linkRequestAction: vi.fn(),
  unlinkRequestAction: vi.fn(),
}));

vi.mock('./time-actions', () => ({
  logTaskTimeAction: vi.fn(),
  changeTaskTimeAction: vi.fn(),
  removeTaskTimeAction: vi.fn(),
}));

vi.mock('./subtask-actions', () => ({
  addSubtaskAction: vi.fn(),
  createSubtaskAction: vi.fn(),
  removeSubtaskAction: vi.fn(),
}));

// Undoes `stubLayout`, which a test gives elements a box with.
afterEach(() => {
  vi.restoreAllMocks();
});

/** What the page's Add menu may offer. */
interface Offers {
  /** Whether it offers a checklist item. */
  checklist?: boolean;
  /** Whether it offers a subtask. */
  subtask?: boolean;
  /** Whether it offers an existing task as a subtask. */
  existing?: boolean;
  /** Whether it offers a linked task. */
  link?: boolean;
  /** Whether it offers to log time. */
  time?: boolean;
  /** Whether it offers to put the task in a milestone. */
  milestone?: boolean;
  /** Whether it offers to label the task. */
  labels?: boolean;
}

/**
 * A page's header menu and its Checklist section, with the lines given.
 *
 * @param props - Component props.
 * @param props.lines - The checklist's lines.
 * @param props.changes - Whether the reader may add to it.
 * @param props.startsFolded - Whether it starts folded.
 * @param props.offers - What the Add menu offers; by default what `changes` allows.
 * @returns The element.
 */
function Page({
  lines,
  changes = true,
  startsFolded = false,
  offers = undefined,
}: {
  lines: string[];
  changes?: boolean;
  startsFolded?: boolean;
  offers?: Offers;
}): ReactElement {
  const shown = offers ?? { checklist: changes };
  return (
    <TaskSections>
      <MilestoneDialogHost
        task="WR-12"
        current={null}
        milestones={
          shown.milestone ? [{ id: 'm-1', name: 'Beta', dueOn: null, closed: false }] : []
        }
      >
        <AddToTaskMenu
          checklist={shown.checklist ?? false}
          subtask={shown.subtask ?? false}
          existing={shown.existing ? { task: 'WR-12', example: 'WR-12' } : null}
          link={shown.link ? { task: 'WR-12', example: 'WR-12' } : null}
          milestone={shown.milestone ?? false}
          labels={
            shown.labels
              ? {
                  task: 'WR-12',
                  choices: [{ key: 'design', name: 'Design', tone: 'blue', archived: false }],
                }
              : null
          }
          time={shown.time ? { task: 'WR-12', workers: [] } : null}
        />
        <TaskSection
          name="checklist"
          title="Checklist"
          note={`0 of ${lines.length} done`}
          count={lines.length}
          startsFolded={startsFolded}
          addLabel={changes ? 'Add item' : null}
          form={changes ? <AddChecklistItem task="WR-12" /> : null}
        >
          <ul aria-label="Lines">
            {lines.map((line) => (
              <li key={line}>
                <button type="button">{line}</button>
              </li>
            ))}
          </ul>
        </TaskSection>
      </MilestoneDialogHost>
    </TaskSections>
  );
}

/**
 * Opens the Add menu.
 *
 * @param user - The user.
 * @returns The menu's button.
 */
async function openAddMenu(user: ReturnType<typeof userEvent.setup>) {
  const button = screen.getByRole('button', { name: 'Add' });
  await user.click(button);
  return button;
}

describe('AddToTaskMenu', () => {
  it('offers only what the reader may add', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Page
        lines={[]}
        offers={{ checklist: true, subtask: true, existing: true, link: true, time: true }}
      />,
    );

    await openAddMenu(user);
    expect(screen.getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual([
      'Checklist item',
      'Subtask',
      'Existing task as a subtask…',
      'Linked task…',
      'Time…',
    ]);
    await user.keyboard('{Escape}');

    rerender(<Page lines={[]} offers={{ subtask: true, existing: true }} />);
    await openAddMenu(user);
    expect(screen.getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual([
      'Subtask',
      'Existing task as a subtask…',
    ]);
  });

  it('is no button at all with nothing to add', () => {
    render(<Page lines={[]} changes={false} />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('opens the section’s form with the cursor in its field, and Cancel takes it away again', async () => {
    const user = userEvent.setup();
    render(<Page lines={[]} />);
    expect(screen.queryByRole('group')).not.toBeInTheDocument();

    const button = await openAddMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Checklist item' }));

    const group = await screen.findByRole('group', { name: 'Checklist' });
    // An empty section is only its name and the form: no fold, no progress, no Add item.
    expect(within(group).queryByRole('button', { name: /^Checklist/ })).not.toBeInTheDocument();
    expect(group).not.toHaveTextContent('done');
    expect(within(group).queryByRole('button', { name: 'Add item' })).not.toBeInTheDocument();
    await waitFor(() =>
      expect(within(group).getByRole('textbox', { name: 'New item' })).toHaveFocus(),
    );

    await user.click(within(group).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('opens the dialog for an existing task, and gives focus back to its button', async () => {
    const user = userEvent.setup();
    render(<Page lines={[]} offers={{ existing: true }} />);

    const button = await openAddMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Existing task as a subtask…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add an existing task' });
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('opens the dialog that logs time, and gives focus back to its button', async () => {
    const user = userEvent.setup();
    render(<Page lines={[]} offers={{ time: true }} />);

    const button = await openAddMenu(user);
    expect(screen.getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual(['Time…']);
    await user.click(screen.getByRole('menuitem', { name: 'Time…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Log time' });
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('opens the dialog that links a task, and gives focus back to its button', async () => {
    const user = userEvent.setup();
    render(<Page lines={[]} offers={{ link: true }} />);

    const button = await openAddMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Linked task…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Link a task' });
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
  });
});

describe('AddToTaskMenu’s milestone and labels', () => {
  it('offers them after the links, each alone when it’s all there is to add', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Page lines={[]} offers={{ link: true, milestone: true, labels: true }} />,
    );

    await openAddMenu(user);
    expect(screen.getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual([
      'Linked task…',
      'Milestone…',
      'Labels…',
    ]);
    await user.keyboard('{Escape}');

    rerender(<Page lines={[]} offers={{ labels: true }} />);
    await openAddMenu(user);
    expect(screen.getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual(['Labels…']);
  });

  it('opens the dialog that puts the task in a milestone, and gives focus back to its button', async () => {
    const user = userEvent.setup();
    render(<Page lines={[]} offers={{ milestone: true }} />);

    const button = await openAddMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Milestone…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Milestone' });
    expect(within(dialog).getByRole('combobox', { name: 'Milestone' })).toBeInTheDocument();
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('keeps the milestone dialog open when a refused save takes its entry away, and gives focus back to the button', async () => {
    vi.mocked(setTaskMilestoneAction).mockResolvedValue({ ok: false, message: 'Changed.' });
    // Elements have a box, so the focus fallback sees the button as shown (jsdom draws nothing).
    stubLayout();
    const user = userEvent.setup();
    const { rerender } = render(<Page lines={[]} offers={{ checklist: true, milestone: true }} />);

    const button = await openAddMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Milestone…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Milestone' });
    await user.click(within(dialog).getByRole('button', { name: 'Save milestone' }));
    await waitFor(() => expect(setTaskMilestoneAction).toHaveBeenCalledOnce());
    // A colleague put the task in a milestone meanwhile: the refreshed menu offers none.
    rerender(<Page lines={[]} offers={{ checklist: true }} />);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Changed.');
    expect(screen.getByRole('dialog', { name: 'Milestone' })).toBe(dialog);
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('opens the dialog that labels the task, and gives focus back to its button', async () => {
    const user = userEvent.setup();
    render(<Page lines={[]} offers={{ labels: true }} />);

    const button = await openAddMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Labels…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Labels' });
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
  });
});

describe('TaskSection', () => {
  it('opens and closes its form with Add item, and Cancel returns focus there', async () => {
    const user = userEvent.setup();
    render(<Page lines={['First']} />);

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    const add = screen.getByRole('button', { name: 'Add item' });
    expect(add).toHaveAttribute('aria-expanded', 'false');

    await user.click(add);
    expect(add).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'New item' })).toHaveFocus());

    await user.click(add);
    expect(add).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(add).toHaveFocus();

    await user.click(add);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(add).toHaveFocus();
  });

  it('folds from its heading, which keeps focus, and folding closes the form', async () => {
    const user = userEvent.setup();
    render(<Page lines={['First']} />);
    const heading = screen.getByRole('button', { name: /^Checklist/ });
    expect(heading).toHaveAttribute('aria-expanded', 'true');
    await user.click(screen.getByRole('button', { name: 'Add item' }));

    await user.click(heading);

    expect(heading).toHaveAttribute('aria-expanded', 'false');
    expect(heading).toHaveFocus();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add item' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('starts folded when nothing in it is left to do, and its form unfolds it', async () => {
    const user = userEvent.setup();
    render(<Page lines={['First']} startsFolded />);
    const heading = screen.getByRole('button', { name: /^Checklist/ });
    expect(heading).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add item' }));

    expect(heading).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('list', { name: 'Lines' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'New item' })).toHaveFocus());
  });

  it('stays with its form and focus on its name when its last line goes', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Page lines={['First']} />);
    await user.click(screen.getByRole('button', { name: 'First' }));

    // The refresh after the line's removal.
    rerender(<Page lines={[]} />);

    const group = screen.getByRole('group', { name: 'Checklist' });
    expect(within(group).getByRole('textbox', { name: 'New item' })).toBeInTheDocument();
    const focused = document.activeElement;
    expect(focused).toHaveAttribute('data-card-heading');
    expect(focused).toHaveTextContent('Checklist');
    expect(group).toContainElement(focused as HTMLElement);
  });

  it('goes with its last line when it has no form, and its card’s heading takes focus', async () => {
    const user = userEvent.setup();
    /**
     * A card holding a section without a form, as the Description card holds the linked tasks.
     *
     * @param props - Component props.
     * @param props.lines - The section's lines.
     * @returns The element.
     */
    function Card({ lines }: { lines: string[] }): ReactElement {
      return (
        <TaskSections>
          <section data-card="">
            <h2 tabIndex={-1} data-card-heading="">
              Description
            </h2>
            <TaskSection
              name="links"
              title="Linked tasks"
              note={String(lines.length)}
              count={lines.length}
              startsFolded={false}
            >
              <ul aria-label="Lines">
                {lines.map((line) => (
                  <li key={line}>
                    <button type="button">{line}</button>
                  </li>
                ))}
              </ul>
            </TaskSection>
          </section>
        </TaskSections>
      );
    }
    const { rerender } = render(<Card lines={['First']} />);
    await user.click(screen.getByRole('button', { name: 'First' }));

    // The refresh after the line's removal.
    rerender(<Card lines={[]} />);

    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Description' })).toHaveFocus();
  });

  it('gives a reader who may not change it only the fold', () => {
    render(<Page lines={['First']} changes={false} />);

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Checklist0 of 1 done',
      'First',
    ]);
    expect(screen.queryByRole('button', { name: 'Add item' })).not.toBeInTheDocument();
  });

  it('is nothing while it’s empty and its form is closed', () => {
    const { container } = render(<Page lines={[]} changes={false} />);

    expect(container).toBeEmptyDOMElement();
  });
});
