/**
 * @file Tests for the options editor of a choice field: adding, renaming,
 * moving, archiving and removing options, what the form sends, and where
 * keyboard focus goes after each change.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { MAX_FIELD_OPTIONS } from '@/lib/input-rules';

import FieldOptionsEditor from './field-options-editor';

/**
 * What the editor sends, as a form holding it would.
 *
 * @param form - The form around the editor.
 * @returns Each option's key, name and whether archived, in order.
 */
function sentOptions(form: HTMLFormElement) {
  const data = new FormData(form);
  const keys = data.getAll('optionKey');
  const archived = data.getAll('optionArchived');
  return data.getAll('optionName').map((name, index) => [keys[index], name, archived[index]]);
}

/**
 * Renders the editor in a form.
 *
 * @param options - The saved options.
 * @returns The form.
 */
function renderEditor(options: readonly { key: string; name: string; archived: boolean }[]) {
  const { container } = render(
    <form>
      <FieldOptionsEditor options={options} />
    </form>,
  );
  return container.querySelector('form') as HTMLFormElement;
}

/** Three saved options. */
const SAVED = [
  { key: 'production', name: 'Production', archived: false },
  { key: 'staging', name: 'Staging', archived: false },
  { key: 'test', name: 'Test', archived: true },
];

describe('FieldOptionsEditor', () => {
  it('starts a new field with one empty option, which can’t be moved', () => {
    const form = renderEditor([]);

    expect(screen.getByRole('textbox', { name: 'Option 1' })).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Move option 1 up' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(sentOptions(form)).toEqual([['', '', 'no']]);
  });

  it('moves an option and keeps focus on the button that moved it', async () => {
    const user = userEvent.setup();
    const form = renderEditor(SAVED);

    await user.click(screen.getByRole('button', { name: 'Move option 3 up' }));

    expect(sentOptions(form)).toEqual([
      ['production', 'Production', 'no'],
      ['test', 'Test', 'yes'],
      ['staging', 'Staging', 'no'],
    ]);
    expect(screen.getByRole('button', { name: 'Move option 2 up' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Move option 1 up' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Move option 1 up' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('archives and restores a saved option on one button that keeps focus', async () => {
    const user = userEvent.setup();
    const form = renderEditor(SAVED);

    await user.click(screen.getByRole('button', { name: 'Archive option 1' }));
    const restore = screen.getByRole('button', { name: 'Restore option 1' });
    expect(restore).toHaveFocus();
    expect(sentOptions(form)[0]).toEqual(['production', 'Production', 'yes']);
    expect(screen.queryByRole('button', { name: 'Remove option 1' })).not.toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Archive option 1' })).toHaveFocus();
  });

  it('adds an option with focus in its name, and removes it again, handing focus on', async () => {
    const user = userEvent.setup();
    const form = renderEditor(SAVED);

    await user.click(screen.getByRole('button', { name: 'Add option' }));
    const added = screen.getByRole('textbox', { name: 'Option 4' });
    expect(added).toHaveFocus();
    await user.type(added, 'Acceptance');
    await user.clear(screen.getByRole('textbox', { name: 'Option 1' }));
    await user.type(screen.getByRole('textbox', { name: 'Option 1' }), 'Live');
    expect(sentOptions(form)).toEqual([
      ['production', 'Live', 'no'],
      ['staging', 'Staging', 'no'],
      ['test', 'Test', 'yes'],
      ['', 'Acceptance', 'no'],
    ]);

    await user.click(screen.getByRole('button', { name: 'Remove option 4' }));
    expect(screen.getByRole('textbox', { name: /^Option 3/ })).toHaveFocus();
    expect(sentOptions(form)).toHaveLength(3);
  });

  it('hands focus to Add option when the last option is removed', async () => {
    const user = userEvent.setup();
    renderEditor([]);

    await user.click(screen.getByRole('button', { name: 'Remove option 1' }));

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add option' })).toHaveFocus();
  });

  it(`turns Add option off once ${MAX_FIELD_OPTIONS} options are offered, and says why`, () => {
    renderEditor(
      Array.from({ length: MAX_FIELD_OPTIONS }, (_, index) => ({
        key: `option_${index}`,
        name: `Option ${index}`,
        archived: false,
      })),
    );

    const add = screen.getByRole('button', { name: 'Add option' });
    expect(add).toHaveAttribute('aria-disabled', 'true');
    expect(add).toHaveAccessibleDescription(
      `A field offers at most ${MAX_FIELD_OPTIONS} options at a time.`,
    );
    expect(
      within(screen.getByRole('list', { name: 'Options' })).getAllByRole('listitem'),
    ).toHaveLength(MAX_FIELD_OPTIONS);
  });
});
