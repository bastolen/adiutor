/**
 * @file Tests for the searchable multi-select: its chips, its list that
 * stays open while options are added and removed, its keys and where the
 * focus goes, its limit and disabled options, and what it submits.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import renderInLocale from '../../../tests/i18n/render';
import MultiSelectField, { type MultiSelectOption } from './multi-select-field';

/** Six tags, one archived. */
const tags: MultiSelectOption[] = [
  { value: 'billing', label: 'Billing' },
  { value: 'onboarding', label: 'Onboarding' },
  { value: 'urgent_fix', label: 'Urgent fix' },
  { value: 'old', label: 'Old', disabled: true },
  { value: 'hardware', label: 'Hardware' },
  { value: 'security', label: 'Security' },
];

/**
 * The closed field.
 *
 * @returns The combobox the label names.
 */
function closedField(): HTMLElement {
  return screen.getByRole('combobox', { name: 'Tags' });
}

/**
 * The search field of the open list.
 *
 * @returns The search field.
 */
function searchField(): HTMLElement {
  return within(screen.getByRole('dialog')).getByRole('combobox');
}

/**
 * The option the search field points at: the one Enter adds or removes.
 *
 * @returns The active option's element.
 */
function activeOption(): HTMLElement {
  const id = defined(searchField().getAttribute('aria-activedescendant'), 'an active option');
  return defined(document.getElementById(id), 'the active option');
}

/**
 * The names of the chips, in order.
 *
 * @returns Each chip's text.
 */
function chipNames(): string[] {
  const list = screen.queryByRole('list', { name: 'Tags' });
  return list
    ? within(list)
        .getAllByRole('listitem')
        .map((chip) => chip.textContent ?? '')
    : [];
}

describe('MultiSelectField', () => {
  it('shows the chosen options as chips, each with a button that removes it', () => {
    render(
      <MultiSelectField label="Tags" options={tags} defaultValue={['urgent_fix', 'billing']} />,
    );

    // In the options' order, whatever order they were given in.
    expect(chipNames()).toEqual(['Billing', 'Urgent fix']);
    expect(screen.getByRole('button', { name: 'Remove Billing' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Urgent fix' })).toBeInTheDocument();
    expect(closedField()).toHaveAttribute('aria-haspopup', 'dialog');
    expect(closedField()).toHaveTextContent('Choose…');
  });

  it('says when nothing is chosen, in its own words when given', () => {
    const { rerender } = render(<MultiSelectField label="Tags" options={tags} />);
    expect(screen.getByText('Nothing chosen yet.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();

    rerender(<MultiSelectField label="Tags" options={tags} emptyText="No tags" />);
    expect(screen.getByText('No tags')).toBeInTheDocument();
  });

  it('opens a multi-select list with the search focused, the chosen options selected', async () => {
    const user = userEvent.setup();
    render(<MultiSelectField label="Tags" options={tags} defaultValue={['billing']} />);

    await user.click(closedField());

    expect(screen.getByRole('dialog', { name: 'Tags' })).toBeInTheDocument();
    expect(searchField()).toHaveFocus();
    const list = screen.getByRole('listbox', { name: 'Tags' });
    expect(list).toHaveAttribute('aria-multiselectable', 'true');
    expect(screen.getByRole('option', { name: 'Billing' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('option', { name: 'Hardware' })).toHaveAttribute(
      'aria-selected',
      'false',
    );
    expect(activeOption()).toHaveTextContent('Billing');
  });

  it('filters as you type, adds with Enter and stays open for the next one', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<MultiSelectField label="Tags" options={tags} onValueChange={onValueChange} />);

    await user.click(closedField());
    await user.keyboard('urg');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Urgent fix',
    ]);
    await user.keyboard('{Enter}');

    expect(onValueChange).toHaveBeenLastCalledWith(['urgent_fix']);
    expect(chipNames()).toEqual(['Urgent fix']);
    // Still open, the search emptied, the option it added still active.
    expect(searchField()).toHaveFocus();
    expect(searchField()).toHaveValue('');
    expect(activeOption()).toHaveTextContent('Urgent fix');
    expect(screen.getByRole('status')).toHaveTextContent('Urgent fix added.');

    await user.keyboard('bil{Enter}');
    expect(onValueChange).toHaveBeenLastCalledWith(['billing', 'urgent_fix']);
    expect(chipNames()).toEqual(['Billing', 'Urgent fix']);
  });

  it('removes a chosen option with Enter or a click in the list', async () => {
    const user = userEvent.setup();
    render(<MultiSelectField label="Tags" options={tags} defaultValue={['billing', 'security']} />);

    await user.click(closedField());
    await user.keyboard('{Enter}');
    expect(chipNames()).toEqual(['Security']);
    expect(screen.getByRole('status')).toHaveTextContent('Billing removed.');

    await user.click(screen.getByRole('option', { name: 'Security' }));
    expect(chipNames()).toEqual([]);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('moves the active option with the arrow keys', async () => {
    const user = userEvent.setup();
    render(<MultiSelectField label="Tags" options={tags} />);

    await user.click(closedField());
    expect(activeOption()).toHaveTextContent('Billing');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(activeOption()).toHaveTextContent('Urgent fix');
    await user.keyboard('{End}');
    expect(activeOption()).toHaveTextContent('Security');
    expect(document.querySelectorAll('[role="option"][data-highlighted]')).toHaveLength(1);
  });

  it('closes on Escape and on Tab, with focus back on the closed field', async () => {
    const user = userEvent.setup();
    render(<MultiSelectField label="Tags" options={tags} defaultValue={['billing']} />);

    await user.click(closedField());
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(closedField()).toHaveFocus();
    expect(closedField()).toHaveAttribute('aria-expanded', 'false');

    await user.keyboard('{ArrowDown}');
    expect(searchField()).toHaveFocus();
    await user.keyboard('{Tab}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(closedField()).toHaveFocus();
    expect(chipNames()).toEqual(['Billing']);
  });

  it('opens with a typed character in the search', async () => {
    const user = userEvent.setup();
    render(<MultiSelectField label="Tags" options={tags} />);

    closedField().focus();
    await user.keyboard('h');
    expect(searchField()).toHaveValue('h');
    expect(activeOption()).toHaveTextContent('Hardware');
  });

  it('moves the focus to the next chip, the one before, then the closed field as chips are removed', async () => {
    const user = userEvent.setup();
    render(
      <MultiSelectField
        label="Tags"
        options={tags}
        defaultValue={['billing', 'onboarding', 'security']}
      />,
    );

    screen.getByRole('button', { name: 'Remove Onboarding' }).focus();
    await user.keyboard('{Enter}');
    expect(chipNames()).toEqual(['Billing', 'Security']);
    expect(screen.getByRole('button', { name: 'Remove Security' })).toHaveFocus();

    await user.keyboard(' ');
    expect(chipNames()).toEqual(['Billing']);
    expect(screen.getByRole('button', { name: 'Remove Billing' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Remove Billing' }));
    expect(chipNames()).toEqual([]);
    await waitFor(() => expect(closedField()).toHaveFocus());
  });

  it('leaves the focus on a chip whose removal a controlled field’s parent refused', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <MultiSelectField label="Tags" options={tags} value={['billing', 'security']} />,
    );

    await user.click(screen.getByRole('button', { name: 'Remove Billing' }));
    expect(chipNames()).toEqual(['Billing', 'Security']);
    expect(screen.getByRole('button', { name: 'Remove Billing' })).toHaveFocus();

    // A later change of the value doesn't move the focus for the refused removal.
    closedField().focus();
    rerender(<MultiSelectField label="Tags" options={tags} value={['security']} />);
    expect(closedField()).toHaveFocus();
  });

  it('can’t add a disabled option, but shows and removes one that’s chosen', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <MultiSelectField
        label="Tags"
        options={tags}
        defaultValue={['old']}
        onValueChange={onValueChange}
      />,
    );

    expect(chipNames()).toEqual(['Old']);
    await user.click(closedField());
    const old = screen.getByRole('option', { name: 'Old' });
    expect(old).not.toHaveAttribute('aria-disabled');
    await user.click(old);
    expect(onValueChange).toHaveBeenLastCalledWith([]);

    // Once removed, it can't be added again.
    expect(old).toHaveAttribute('aria-disabled', 'true');
    await user.click(old);
    await user.keyboard('old{Enter}');
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(chipNames()).toEqual([]);
    // A screen reader hears why nothing changed.
    expect(screen.getByRole('status')).toHaveTextContent('Old can’t be chosen.');
  });

  it('adds no more than its maximum, and says so', async () => {
    const user = userEvent.setup();
    render(<MultiSelectField label="Tags" options={tags} defaultValue={['billing']} max={2} />);

    await user.click(closedField());
    expect(screen.queryByText('You can choose at most 2.')).not.toBeInTheDocument();
    await user.keyboard('sec{Enter}');
    expect(chipNames()).toEqual(['Billing', 'Security']);
    expect(screen.getByText('You can choose at most 2.')).toBeInTheDocument();

    const hardware = screen.getByRole('option', { name: 'Hardware' });
    expect(hardware).toHaveAttribute('aria-disabled', 'true');
    await user.click(hardware);
    expect(chipNames()).toEqual(['Billing', 'Security']);
    // Enter on it says why nothing changed.
    await user.keyboard('hard{Enter}');
    expect(chipNames()).toEqual(['Billing', 'Security']);
    expect(screen.getByRole('status')).toHaveTextContent('You can choose at most 2.');
    await user.clear(searchField());

    // A chosen one can still be removed, which makes room again.
    await user.click(screen.getByRole('option', { name: 'Billing' }));
    expect(hardware).not.toHaveAttribute('aria-disabled');
  });

  it('draws options and chips its own way when an option says how', async () => {
    const user = userEvent.setup();
    const drawn: MultiSelectOption[] = tags.map((tag) => ({
      ...tag,
      /**
       * Draws the label in a badge of its own.
       *
       * @param label - The label.
       * @returns The badge.
       */
      render: (label) => <span data-testid={`badge-${tag.value}`}>{label}</span>,
    }));
    render(<MultiSelectField label="Tags" options={drawn} defaultValue={['billing']} />);

    expect(screen.getByTestId('badge-billing')).toHaveTextContent('Billing');
    await user.click(closedField());
    await user.keyboard('bil');
    const option = screen.getByRole('option', { name: 'Billing' });
    // The part that matches is still marked inside the drawing.
    expect(within(option).getByTestId('badge-billing').querySelector('mark')).toHaveTextContent(
      'Bil',
    );
  });

  it('submits each chosen value under its name, and goes back to the first ones when its form is reset', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <form>
        <MultiSelectField label="Tags" name="tag" options={tags} defaultValue={['billing']} />
      </form>,
    );
    const form = defined(container.querySelector('form'), 'the form');

    expect(new FormData(form).getAll('tag')).toEqual(['billing']);
    await user.click(closedField());
    await user.keyboard('hard{Enter}{Escape}');
    expect(new FormData(form).getAll('tag')).toEqual(['billing', 'hardware']);

    act(() => form.reset());
    expect(new FormData(form).getAll('tag')).toEqual(['billing']);
    expect(chipNames()).toEqual(['Billing']);
  });

  it('follows a controlled value', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const { rerender } = render(
      <MultiSelectField
        label="Tags"
        options={tags}
        value={['billing']}
        onValueChange={onValueChange}
      />,
    );

    await user.click(closedField());
    await user.keyboard('sec{Enter}');
    expect(onValueChange).toHaveBeenLastCalledWith(['billing', 'security']);
    // Not chosen until the owner says so.
    expect(chipNames()).toEqual(['Billing']);

    rerender(
      <MultiSelectField
        label="Tags"
        options={tags}
        value={['security']}
        onValueChange={onValueChange}
      />,
    );
    expect(chipNames()).toEqual(['Security']);
  });

  it('submits nothing, opens nothing and removes nothing while disabled', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <form>
        <MultiSelectField
          label="Tags"
          name="tag"
          options={tags}
          defaultValue={['billing']}
          disabled
        />
      </form>,
    );

    expect(closedField()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove Billing' })).toBeDisabled();
    await user.click(closedField());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(new FormData(defined(container.querySelector('form'), 'the form')).has('tag')).toBe(
      false,
    );
  });

  it('stays focusable while busy, but opens and removes nothing', async () => {
    const user = userEvent.setup();
    render(<MultiSelectField label="Tags" options={tags} defaultValue={['billing']} busy />);

    const remove = screen.getByRole('button', { name: 'Remove Billing' });
    expect(remove).toBeEnabled();
    expect(remove).toHaveAttribute('aria-disabled', 'true');
    remove.focus();
    await user.keyboard('{Enter}');
    expect(chipNames()).toEqual(['Billing']);
    expect(remove).toHaveFocus();

    expect(closedField()).toHaveAttribute('aria-busy', 'true');
    closedField().focus();
    await user.keyboard('{Enter}{ArrowDown}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(closedField()).toHaveFocus();
  });

  it('links its help text to the closed field', () => {
    render(<MultiSelectField label="Tags" options={tags} description="Only the staff see tags." />);
    expect(closedField()).toHaveAccessibleDescription('Only the staff see tags.');
  });

  it('speaks the reader’s language', async () => {
    const user = userEvent.setup();
    renderInLocale(
      'nl-NL',
      <MultiSelectField label="Labels" options={tags} defaultValue={['billing']} max={1} />,
    );

    expect(screen.getByRole('button', { name: 'Billing verwijderen' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Labels' })).toHaveTextContent('Kies…');
    await user.click(screen.getByRole('combobox', { name: 'Labels' }));
    expect(screen.getByText('Je kunt er hoogstens 1 kiezen.')).toBeInTheDocument();
  });
});
