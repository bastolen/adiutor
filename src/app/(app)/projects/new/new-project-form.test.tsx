/**
 * @file Tests for the form that creates a project: the key follows the name
 * until it's typed in by hand, is shown in capitals, its hint names the
 * current key, and the form submits to the action.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import { projectKeyFromName } from '@/lib/projects';

import NewProjectForm from './new-project-form';

/** The mocked server action. */
const { createProjectAction } = vi.hoisted(() => ({ createProjectAction: vi.fn() }));

vi.mock('./actions', () => ({ default: createProjectAction }));

/**
 * The key field.
 *
 * @returns The input.
 */
function keyField(): HTMLInputElement {
  return screen.getByRole('textbox', { name: /^Key/ });
}

describe('NewProjectForm', () => {
  beforeEach(() => {
    createProjectAction.mockReset();
    createProjectAction.mockResolvedValue({ ok: false, message: 'Refused.' });
  });

  it('suggests a key from the name as it is typed', async () => {
    const user = userEvent.setup();
    render(<NewProjectForm />);

    await user.type(screen.getByRole('textbox', { name: /^Name/ }), 'Website relaunch');

    expect(keyField()).toHaveValue(projectKeyFromName('Website relaunch'));
    expect(keyField()).toHaveValue('WR');
  });

  it('shows a typed key in capitals', async () => {
    const user = userEvent.setup();
    render(<NewProjectForm />);

    await user.type(keyField(), 'web2');

    expect(keyField()).toHaveValue('WEB2');
  });

  it('stops following the name once the key is edited by hand', async () => {
    const user = userEvent.setup();
    render(<NewProjectForm />);
    const name = screen.getByRole('textbox', { name: /^Name/ });

    await user.type(name, 'Website');
    expect(keyField()).toHaveValue('WEB');
    await user.type(keyField(), 'X');
    expect(keyField()).toHaveValue('WEBX');

    await user.type(name, ' relaunch');
    expect(keyField()).toHaveValue('WEBX');
  });

  it('names the current key in the hint, or an example while empty', async () => {
    const user = userEvent.setup();
    render(<NewProjectForm />);

    expect(keyField()).toHaveAccessibleDescription(/WEB-1, WEB-2/);

    await user.type(keyField(), 'abc');

    expect(keyField()).toHaveAccessibleDescription(/ABC-1, ABC-2/);
  });

  it('submits what was typed to the action', async () => {
    const user = userEvent.setup();
    render(<NewProjectForm />);

    await user.type(screen.getByRole('textbox', { name: /^Name/ }), 'Website relaunch');
    await user.type(screen.getByRole('textbox', { name: /^Description/ }), 'The new site.');
    await user.click(screen.getByRole('button', { name: 'Create project' }));

    await waitFor(() => expect(createProjectAction).toHaveBeenCalledOnce());
    const sent = defined(createProjectAction.mock.calls[0], 'the first call')[1] as FormData;
    expect(Object.fromEntries(sent)).toEqual({
      name: 'Website relaunch',
      key: 'WR',
      description: 'The new site.',
    });
    // A refusal is shown, and what was typed stays.
    expect(await screen.findByRole('alert')).toHaveTextContent('Refused.');
    expect(keyField()).toHaveValue('WR');
  });
});
