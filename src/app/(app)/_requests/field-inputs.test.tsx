/**
 * @file Tests for the input of one custom field: one per kind, named
 * `field.<key>`, starting with the request's value.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import renderInLocale from '../../../../tests/i18n/render';
import FieldInput, { type FieldInputField } from './field-inputs';

/**
 * A field the company fills in.
 *
 * @param field - What differs from a short text named Version.
 * @returns The field.
 */
function fieldOf(field: Partial<FieldInputField> = {}): FieldInputField {
  return {
    key: 'version',
    name: 'Version',
    description: '',
    kind: 'short_text',
    multiple: false,
    filledBy: 'company',
    options: [],
    ...field,
  };
}

/**
 * What the form around the input sends.
 *
 * @returns Each name with its values.
 */
function sent(): [string, FormDataEntryValue][] {
  const form = document.querySelector('form');
  if (!(form instanceof HTMLFormElement)) {
    throw new Error('no form');
  }
  return [...new FormData(form)];
}

/** The options of a choice field, one archived. */
const OPTIONS = [
  { key: 'production', name: 'Production', archived: false },
  { key: 'staging', name: 'Staging', archived: false },
  { key: 'legacy', name: 'Legacy', archived: true },
];

describe('FieldInput', () => {
  it('gives a short text a text field with its value and hint, named after its key', () => {
    render(
      <form>
        <FieldInput field={fieldOf({ description: 'As the About page shows it.' })} written="2.1" />
      </form>,
    );

    const input = screen.getByRole('textbox', { name: 'Version' });
    expect(input).toHaveValue('2.1');
    expect(input).toHaveAccessibleDescription('As the About page shows it.');
    expect(input).toHaveAttribute('maxlength', '200');
    expect(input).not.toBeRequired();
    expect(sent()).toEqual([['field.version', '2.1']]);
  });

  it('marks a required field in its label, and a field of the staff’s own', () => {
    render(
      <form>
        <FieldInput field={fieldOf()} required />
        <FieldInput field={fieldOf({ key: 'cause', name: 'Root cause', filledBy: 'staff' })} />
      </form>,
    );

    expect(screen.getByRole('textbox', { name: 'Version (required)' })).toBeRequired();
    expect(screen.getByRole('textbox', { name: 'Root cause (staff only)' })).toBeInTheDocument();
  });

  it('gives a long text a textarea that keeps its lines', () => {
    render(
      <form>
        <FieldInput field={fieldOf({ kind: 'long_text', name: 'Notes' })} written={'One\nTwo'} />
      </form>,
    );

    const input = screen.getByRole('textbox', { name: 'Notes' });
    expect(input.tagName).toBe('TEXTAREA');
    expect(input).toHaveValue('One\nTwo');
    expect(input).toHaveAttribute('maxlength', '2000');
  });

  it('gives a number a number field and a date a date field within the days a field takes', () => {
    render(
      <form>
        <FieldInput
          field={fieldOf({ key: 'seats', name: 'Seats', kind: 'number' })}
          written="12.5"
        />
        <FieldInput
          field={fieldOf({ key: 'due', name: 'Due', kind: 'date' })}
          written="2026-12-25"
        />
      </form>,
    );

    expect(screen.getByRole('spinbutton', { name: 'Seats' })).toHaveValue(12.5);
    const due = screen.getByLabelText('Due');
    expect(due).toHaveAttribute('type', 'date');
    expect(due).toHaveValue('2026-12-25');
    expect(due).toHaveAttribute('min', '1900-01-01');
    expect(due).toHaveAttribute('max', '2100-12-31');
  });

  it('gives a choice of one a select with Not filled in first, which sends a dash', async () => {
    const user = userEvent.setup();
    render(
      <form>
        <FieldInput
          field={fieldOf({ key: 'env', name: 'Environment', kind: 'choice', options: OPTIONS })}
        />
      </form>,
    );

    const select = screen.getByRole('combobox', { name: 'Environment' });
    expect(select).toHaveTextContent('Not filled in');
    await user.click(select);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Not filled in',
      'Production',
      'Staging',
      'Legacy',
    ]);
    await user.click(screen.getByRole('option', { name: 'Staging' }));
    expect(sent()).toContainEqual(['field.env', 'staging']);
  });

  it('starts a choice of one with its option, and sends Not filled in as a dash', () => {
    render(
      <form>
        <FieldInput
          field={fieldOf({ key: 'env', name: 'Environment', kind: 'choice', options: OPTIONS })}
          chosen={['production']}
        />
        <FieldInput
          field={fieldOf({ key: 'other', name: 'Other', kind: 'choice', options: OPTIONS })}
        />
      </form>,
    );

    expect(screen.getByRole('combobox', { name: 'Environment' })).toHaveTextContent('Production');
    expect(sent()).toEqual(
      expect.arrayContaining([
        ['field.env', 'production'],
        ['field.other', '-'],
      ]),
    );
  });

  it('gives a choice of several a multi-select, whose archived option can’t be added', async () => {
    const user = userEvent.setup();
    render(
      <form>
        <FieldInput
          field={fieldOf({
            key: 'systems',
            name: 'Systems',
            kind: 'choice',
            multiple: true,
            options: OPTIONS,
          })}
          chosen={['production', 'legacy']}
        />
      </form>,
    );

    expect(
      within(screen.getByRole('list', { name: 'Systems' }))
        .getAllByRole('listitem')
        .map((chip) => chip.textContent),
    ).toEqual(['Production', 'Legacy']);
    expect(sent()).toEqual([
      ['field.systems', 'production'],
      ['field.systems', 'legacy'],
    ]);
    await user.click(screen.getByRole('button', { name: 'Remove Legacy' }));
    expect(sent()).toEqual([['field.systems', 'production']]);
    await user.click(screen.getByRole('combobox', { name: 'Systems' }));
    expect(screen.getByRole('option', { name: /Legacy/ })).toHaveAttribute('aria-disabled', 'true');
  });

  it('says Not filled in when a choice of several has nothing chosen', () => {
    render(
      <FieldInput
        field={fieldOf({ key: 'systems', name: 'Systems', kind: 'choice', multiple: true })}
      />,
    );

    expect(screen.getByText('Not filled in')).toBeInTheDocument();
  });

  it('gives yes or no three radio buttons in a group named after the field, with its hint', () => {
    render(
      <form>
        <FieldInput
          field={fieldOf({
            key: 'urgent',
            name: 'Urgent',
            kind: 'yes_no',
            description: 'Whether it stops work.',
          })}
          written="false"
        />
      </form>,
    );

    const group = screen.getByRole('group', { name: 'Urgent' });
    expect(group).toHaveAccessibleDescription('Whether it stops work.');
    expect(
      within(group)
        .getAllByRole('radio')
        .map((radio) => radio.getAttribute('value')),
    ).toEqual(['true', 'false', '']);
    expect(within(group).getByRole('radio', { name: 'No' })).toBeChecked();
    expect(sent()).toEqual([['field.urgent', 'false']]);
  });

  it('starts yes or no on Not filled in when it has no value', () => {
    render(
      <form>
        <FieldInput field={fieldOf({ key: 'urgent', name: 'Urgent', kind: 'yes_no' })} />
      </form>,
    );

    expect(screen.getByRole('radio', { name: 'Not filled in' })).toBeChecked();
    expect(sent()).toEqual([['field.urgent', '']]);
  });

  it('speaks Dutch', () => {
    renderInLocale(
      'nl-NL',
      <FieldInput field={fieldOf({ key: 'urgent', name: 'Spoed', kind: 'yes_no' })} required />,
    );

    expect(screen.getByRole('group', { name: 'Spoed (verplicht)' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Ja' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Niet ingevuld' })).toBeChecked();
  });
});
