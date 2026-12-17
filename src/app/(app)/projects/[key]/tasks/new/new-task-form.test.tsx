/**
 * @file Tests for the form that creates a task: its fields and their
 * limits, Normal as the priority until another is chosen, whom the
 * description offers at "@", what it sends to the action, a refusal that
 * keeps what was typed, and Cancel back to the project's tasks; for a
 * subtask, the task it goes under, which Cancel goes back to; for a task
 * made from a request, its title and description to start with, the request
 * it sends, and Cancel back to it.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import MarkdownField from '@/components/ui/markdown/markdown-field';
import { defined } from '@/lib/defined';
import { REQUEST_TEXT_MAX_LENGTH, TASK_TITLE_MAX_LENGTH } from '@/lib/input-rules';
import { TASK_EARLIEST_DUE, TASK_LATEST_DUE } from '@/lib/tasks';

import renderInLocale from '../../../../../../../tests/i18n/render';
import { taskMentionChoicesAction } from '../../../../_tasks/mention-actions';
import NewTaskForm from './new-task-form';

/** The mocked server action. */
const { createTaskAction } = vi.hoisted(() => ({ createTaskAction: vi.fn() }));

vi.mock('./actions', () => ({ default: createTaskAction }));
// The list of people at "@" is asked from the server, which isn't here.
vi.mock('../../../../_tasks/mention-actions', () => ({ taskMentionChoicesAction: vi.fn() }));
// The field itself, watched for what it's given.
vi.mock(import('@/components/ui/markdown/markdown-field'), async (importOriginal) => {
  const actual = await importOriginal();
  return { default: vi.fn(actual.default) };
});

/**
 * Asks the Markdown field for the people its text can mention, as its editor
 * does when someone types "@".
 *
 * @returns What the field's loader gave.
 */
async function loadFieldMentions() {
  const props = defined(vi.mocked(MarkdownField).mock.lastCall, 'the field')[0];
  return defined(props.mentions, 'the field’s mentions')();
}

/**
 * What the action was sent last.
 *
 * @returns The form's fields.
 */
const sent = () =>
  Object.fromEntries(defined(createTaskAction.mock.calls.at(-1), 'the last call')[1] as FormData);

/**
 * The due date field.
 *
 * @returns The input.
 */
function dueField(): HTMLInputElement {
  return screen.getByLabelText('Due date (optional)');
}

describe('NewTaskForm', () => {
  beforeEach(() => {
    createTaskAction.mockReset();
    createTaskAction.mockResolvedValue({ ok: false, message: 'Refused.' });
  });

  it('asks for a title, a description, a priority and a due date, within their limits', () => {
    render(<NewTaskForm projectKey="WR" />);

    const title = screen.getByRole('textbox', { name: 'Title' });
    expect(title).toBeRequired();
    expect(title).toHaveAttribute('maxlength', String(TASK_TITLE_MAX_LENGTH));
    const description = screen.getByRole('textbox', { name: /^Description/ });
    expect(description).not.toBeRequired();
    expect(description).toHaveAttribute('maxlength', String(REQUEST_TEXT_MAX_LENGTH));
    expect(screen.getByRole('combobox', { name: 'Priority' })).toHaveTextContent('Normal');
    expect(dueField()).toHaveAttribute('type', 'date');
    expect(dueField()).not.toBeRequired();
    expect(dueField()).toHaveAttribute('min', TASK_EARLIEST_DUE);
    expect(dueField()).toHaveAttribute('max', TASK_LATEST_DUE);
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/projects/WR/tasks',
    );
  });

  it('offers the people in the project at "@" in the description', async () => {
    vi.mocked(taskMentionChoicesAction).mockResolvedValue([]);
    renderInLocale('en-US', <NewTaskForm projectKey="WR" />);

    expect(await loadFieldMentions()).toEqual([]);
    expect(taskMentionChoicesAction).toHaveBeenCalledWith({ project: 'WR' });
  });

  it('offers every priority', async () => {
    const user = userEvent.setup();
    render(<NewTaskForm projectKey="WR" />);

    await user.click(screen.getByRole('combobox', { name: 'Priority' }));

    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Low',
      'Normal',
      'High',
    ]);
  });

  it('submits what was typed to the action, with the project, and keeps it when refused', async () => {
    const user = userEvent.setup();
    render(<NewTaskForm projectKey="WR" />);

    await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Draw the new banner');
    await user.type(screen.getByRole('textbox', { name: /^Description/ }), 'As wide as the page.');
    await user.click(screen.getByRole('combobox', { name: 'Priority' }));
    await user.click(screen.getByRole('option', { name: 'High' }));
    await user.type(dueField(), '2026-12-18');
    await user.click(screen.getByRole('button', { name: 'Create task' }));

    await waitFor(() => expect(createTaskAction).toHaveBeenCalledOnce());
    expect(sent()).toEqual({
      project: 'WR',
      title: 'Draw the new banner',
      description: 'As wide as the page.',
      priority: 'high',
      due: '2026-12-18',
    });
    // A refusal is shown, and what was typed stays.
    expect(await screen.findByRole('alert')).toHaveTextContent('Refused.');
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Draw the new banner');
    expect(dueField()).toHaveValue('2026-12-18');
  });

  it('sends the task a subtask goes under, and goes back to it on Cancel', async () => {
    const user = userEvent.setup();
    render(<NewTaskForm projectKey="WR" parent="WR-3" />);

    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/tasks/WR-3');
    await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Pick the photos');
    await user.click(screen.getByRole('button', { name: 'Create task' }));

    await waitFor(() => expect(createTaskAction).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({ project: 'WR', parent: 'WR-3', title: 'Pick the photos' });
  });

  it('starts with a request’s title and description, sends it, and goes back to it on Cancel', async () => {
    const user = userEvent.setup();
    render(
      <NewTaskForm
        projectKey="WR"
        request={{ reference: 'AD-142', title: 'The banner is cut off', description: 'Ask Pat.' }}
      />,
    );

    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/requests/AD-142',
    );
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('The banner is cut off');
    expect(defined(vi.mocked(MarkdownField).mock.lastCall, 'the field')[0].defaultValue).toBe(
      'Ask Pat.',
    );
    await user.click(screen.getByRole('button', { name: 'Create task' }));

    await waitFor(() => expect(createTaskAction).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({
      project: 'WR',
      request: 'AD-142',
      title: 'The banner is cut off',
    });
  });

  it('sends Normal and no due date when neither is chosen', async () => {
    const user = userEvent.setup();
    render(<NewTaskForm projectKey="WR" />);

    await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Check the links');
    await user.click(screen.getByRole('button', { name: 'Create task' }));

    await waitFor(() => expect(createTaskAction).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({ priority: 'normal', due: '', description: '' });
  });

  it('offers files for the description only while people can attach them', () => {
    const { unmount } = renderInLocale('en-US', <NewTaskForm projectKey="WR" />);
    expect(screen.queryByRole('button', { name: 'Attach files' })).toBeNull();
    unmount();

    renderInLocale('en-US', <NewTaskForm projectKey="WR" attaching={{ maxFileMb: 10 }} />);
    expect(screen.getByRole('button', { name: 'Attach files' })).toBeInTheDocument();
  });

  it.each([
    ['nl-NL', 'Taak aanmaken', 'Normaal'],
    ['es-ES', 'Crear tarea', 'Normal'],
  ] as const)('speaks %s', (locale, submit, priority) => {
    renderInLocale(locale, <NewTaskForm projectKey="WR" />);

    expect(screen.getByRole('button', { name: submit })).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveTextContent(priority);
  });
});
