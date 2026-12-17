/**
 * @file Tests for the dialogs on a task's page that change who it's
 * assigned to and who's subscribed: the people they offer by key, ticked
 * when they're on the task, the viewer and the lead marked, and what they
 * send.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import type { AssignableTaskPerson, SubscribableTaskPerson } from '@/server/tasks';

import renderInLocale from '../../../../../tests/i18n/render';
import { changeTaskAssigneesAction, changeTaskSubscribersAction } from './actions';
import { ChangeTaskAssignees, ChangeTaskSubscribers } from './change-task-people';

vi.mock('./actions', () => ({
  changeTaskAssigneesAction: vi.fn(),
  changeTaskSubscribersAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(changeTaskAssigneesAction).mockReset();
  vi.mocked(changeTaskSubscribersAction).mockReset();
});

/**
 * Someone the assignees dialog offers.
 *
 * @param key - The key that stands for them.
 * @param name - Their name.
 * @param is - What differs from someone at a company who isn't assigned.
 * @returns The choice.
 */
const assignable = (
  key: string,
  name: string,
  is: Partial<AssignableTaskPerson> = {},
): AssignableTaskPerson => ({
  key,
  name,
  staff: false,
  assigned: false,
  lead: false,
  isViewer: false,
  ...is,
});

/**
 * Someone the subscribers dialog offers.
 *
 * @param key - The key that stands for them.
 * @param name - Their name.
 * @param is - What differs from someone at a company who isn't subscribed.
 * @returns The choice.
 */
const subscribable = (
  key: string,
  name: string,
  is: Partial<SubscribableTaskPerson> = {},
): SubscribableTaskPerson => ({
  key,
  name,
  staff: false,
  subscribed: false,
  isViewer: false,
  ...is,
});

/** Who works on the project: its lead first, as the service sorts them. */
const WORKERS = [
  assignable('key-lena', 'Lena Lead', { staff: true, lead: true, assigned: true }),
  assignable('key-anna', 'Anna Admin'),
  assignable('key-casey', 'Casey Client', { assigned: true }),
  assignable('key-sam', 'Sam Support', { staff: true, isViewer: true }),
];

/**
 * What an action was sent last: each field with its values.
 *
 * @param action - The mocked action.
 * @returns The form's fields.
 */
function sent(
  action: typeof changeTaskAssigneesAction | typeof changeTaskSubscribersAction,
): Record<string, string[]> {
  const [, data] = defined(vi.mocked(action).mock.calls.at(-1), 'the last call');
  return Object.fromEntries(
    [...new Set(data.keys())].map((name) => [name, data.getAll(name).map(String)]),
  );
}

describe('ChangeTaskAssignees', () => {
  it('offers everyone who works on the project, the viewer first and the assignees ticked', async () => {
    const user = userEvent.setup();
    render(<ChangeTaskAssignees task="WR-12" choices={WORKERS} />);

    // A quiet "Change", named in full.
    await user.click(screen.getByRole('button', { name: 'Change assignees' }));
    const dialog = screen.getByRole('dialog', { name: 'Change who’s assigned' });

    const group = within(dialog).getByRole('group', { name: 'People who work on the project' });
    expect(
      within(group)
        .getAllByRole('checkbox')
        .map((box) => box.getAttribute('value')),
    ).toEqual(['key-sam', 'key-lena', 'key-anna', 'key-casey']);
    expect(within(group).getByRole('checkbox', { name: 'Sam Support (you)' })).not.toBeChecked();
    expect(within(group).getByRole('checkbox', { name: 'Lena Lead (lead)' })).toBeChecked();
    expect(within(group).getByRole('checkbox', { name: 'Casey Client' })).toBeChecked();
    expect(dialog).toHaveTextContent(
      'Everyone who sees the project sees who’s assigned, and each change shows in the task’s activity. Assigning someone subscribes them too.',
    );
  });

  it('sends who is ticked with who was assigned when it opened, by key', async () => {
    vi.mocked(changeTaskAssigneesAction).mockResolvedValue({
      ok: true,
      message: 'Assignees saved.',
    });
    const user = userEvent.setup();
    render(<ChangeTaskAssignees task="WR-12" choices={WORKERS} />);

    await user.click(screen.getByRole('button', { name: 'Change assignees' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Sam Support (you)' }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Casey Client' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save assignees' }));

    await waitFor(() => expect(changeTaskAssigneesAction).toHaveBeenCalledTimes(1));
    expect(sent(changeTaskAssigneesAction)).toEqual({
      task: ['WR-12'],
      was_assignee: ['key-lena', 'key-casey'],
      assignee: ['key-sam', 'key-lena'],
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // Focus goes back to the button that opened it.
    expect(screen.getByRole('button', { name: 'Change assignees' })).toHaveFocus();
  });

  it('keeps the dialog open and says why when the change is refused', async () => {
    vi.mocked(changeTaskAssigneesAction).mockResolvedValue({
      ok: false,
      message:
        'Only active people who work on this project can be assigned. Check who you chose and try again.',
    });
    const user = userEvent.setup();
    render(<ChangeTaskAssignees task="WR-12" choices={WORKERS} />);

    await user.click(screen.getByRole('button', { name: 'Change assignees' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Anna Admin' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save assignees' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Only active people who work on this project can be assigned. Check who you chose and try again.',
    );
    expect(within(dialog).getByRole('checkbox', { name: 'Anna Admin' })).toBeChecked();
  });

  it('says so when there is nobody to choose', async () => {
    const user = userEvent.setup();
    render(<ChangeTaskAssignees task="WR-12" choices={[]} />);

    await user.click(screen.getByRole('button', { name: 'Change assignees' }));

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Nobody in the project can be chosen yet.');
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it.each([
    ['nl-NL', 'Toewijzing wijzigen', 'Lena Lead (projectleider)', 'Sam Support (jij)'],
    ['es-ES', 'Cambiar asignación', 'Lena Lead (responsable)', 'Sam Support (tú)'],
  ] as const)('speaks the reader’s language: %s', async (locale, button, lead, viewer) => {
    const user = userEvent.setup();
    renderInLocale(locale, <ChangeTaskAssignees task="WR-12" choices={WORKERS} />);

    await user.click(screen.getByRole('button', { name: button }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('checkbox', { name: lead })).toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: viewer })).not.toBeChecked();
  });
});

describe('ChangeTaskSubscribers', () => {
  /** Who's in the project. */
  const PEOPLE = [
    subscribable('key-anna', 'Anna Admin'),
    subscribable('key-casey', 'Casey Client', { subscribed: true }),
    subscribable('key-sam', 'Sam Support', { staff: true, subscribed: true, isViewer: true }),
  ];

  it('offers everyone in the project, the subscribers ticked', async () => {
    const user = userEvent.setup();
    render(<ChangeTaskSubscribers task="WR-12" choices={PEOPLE} />);

    await user.click(screen.getByRole('button', { name: 'Change subscribers' }));
    const dialog = screen.getByRole('dialog', { name: 'Change who’s subscribed' });

    const group = within(dialog).getByRole('group', { name: 'People in the project' });
    expect(within(group).getByRole('checkbox', { name: 'Sam Support (you)' })).toBeChecked();
    expect(within(group).getByRole('checkbox', { name: 'Anna Admin' })).not.toBeChecked();
    expect(within(group).getByRole('checkbox', { name: 'Casey Client' })).toBeChecked();
    expect(dialog).toHaveTextContent(
      'Subscribers follow this task. Everyone who sees the project sees who’s subscribed.',
    );
  });

  it('sends who is ticked with who was subscribed when it opened, by key', async () => {
    vi.mocked(changeTaskSubscribersAction).mockResolvedValue({
      ok: true,
      message: 'Subscribers saved.',
    });
    const user = userEvent.setup();
    render(<ChangeTaskSubscribers task="WR-12" choices={PEOPLE} />);

    await user.click(screen.getByRole('button', { name: 'Change subscribers' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Anna Admin' }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Casey Client' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save subscribers' }));

    await waitFor(() => expect(changeTaskSubscribersAction).toHaveBeenCalledTimes(1));
    expect(sent(changeTaskSubscribersAction)).toEqual({
      task: ['WR-12'],
      was_subscriber: ['key-sam', 'key-casey'],
      subscriber: ['key-sam', 'key-anna'],
    });
  });
});
