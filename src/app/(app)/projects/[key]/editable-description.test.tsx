/**
 * @file Tests for a project's description that its reader may edit on the
 * Overview: the pencil, the editor it opens with the stored text, saving it
 * with the project's key, cancelling, a refusal, and where focus goes.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import renderInLocale from '../../../../../tests/i18n/render';
import EditableDescription from './editable-description';
import { describeProjectAction } from './settings/actions';

vi.mock('./settings/actions', () => ({ describeProjectAction: vi.fn() }));

afterEach(() => {
  vi.mocked(describeProjectAction).mockReset();
});

/**
 * Renders a description its reader may edit.
 *
 * @param markdown - The stored description.
 */
function renderEditable(markdown = 'Rebuild the **website**.') {
  renderInLocale(
    'en-US',
    <EditableDescription project="WEB" markdown={markdown}>
      <p>Rebuild the website.</p>
    </EditableDescription>,
  );
}

describe('EditableDescription', () => {
  it('shows the text with a pencil named for what it edits', () => {
    renderEditable();

    expect(screen.getByText('Rebuild the website.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit description' })).toBeInTheDocument();
  });

  it('opens the editor with the stored text and saves it with the project’s key', async () => {
    vi.mocked(describeProjectAction).mockResolvedValue({ ok: true, message: 'Description saved.' });
    const user = userEvent.setup();
    renderEditable();

    await user.click(screen.getByRole('button', { name: 'Edit description' }));
    const field = screen.getByRole('textbox', { name: 'Description' });
    expect(field).toHaveValue('Rebuild the **website**.');
    expect(field).toHaveFocus();
    await user.type(field, ' Soon.');
    await user.click(screen.getByRole('button', { name: 'Save description' }));

    await waitFor(() => expect(describeProjectAction).toHaveBeenCalledOnce());
    expect(
      Object.fromEntries(defined(vi.mocked(describeProjectAction).mock.calls[0], 'the call')[1]),
    ).toEqual({ project: 'WEB', description: 'Rebuild the **website**. Soon.' });
    // Back to the text, with focus on the pencil that opened the editor.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Edit description' })).toHaveFocus(),
    );
  });

  it('may empty the description', async () => {
    vi.mocked(describeProjectAction).mockResolvedValue({ ok: true, message: 'Description saved.' });
    const user = userEvent.setup();
    renderEditable();

    await user.click(screen.getByRole('button', { name: 'Edit description' }));
    const field = screen.getByRole('textbox', { name: 'Description' });
    expect(field).not.toBeRequired();
    await user.clear(field);
    await user.click(screen.getByRole('button', { name: 'Save description' }));

    await waitFor(() => expect(describeProjectAction).toHaveBeenCalledOnce());
    expect(
      Object.fromEntries(defined(vi.mocked(describeProjectAction).mock.calls[0], 'the call')[1]),
    ).toEqual({ project: 'WEB', description: '' });
  });

  it('keeps the editor open, with what was typed, when the save is refused', async () => {
    vi.mocked(describeProjectAction).mockResolvedValue({
      ok: false,
      message: 'You can’t change this project.',
    });
    const user = userEvent.setup();
    renderEditable();

    await user.click(screen.getByRole('button', { name: 'Edit description' }));
    await user.type(screen.getByRole('textbox', { name: 'Description' }), ' More.');
    await user.click(screen.getByRole('button', { name: 'Save description' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('can’t change this project');
    expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue(
      'Rebuild the **website**. More.',
    );
  });

  it('puts the text back on Cancel, without saving, and focus on the pencil', async () => {
    const user = userEvent.setup();
    renderEditable();

    await user.click(screen.getByRole('button', { name: 'Edit description' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByText('Rebuild the website.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit description' })).toHaveFocus();
    expect(describeProjectAction).not.toHaveBeenCalled();
  });

  it.each([
    ['nl-NL', 'Beschrijving bewerken'],
    ['es-ES', 'Editar descripción'],
  ] as const)('names its pencil in the reader’s language: %s', (locale, name) => {
    renderInLocale(
      locale,
      <EditableDescription project="WEB" markdown="">
        <p>—</p>
      </EditableDescription>,
    );

    expect(screen.getByRole('button', { name })).toBeInTheDocument();
  });
});
