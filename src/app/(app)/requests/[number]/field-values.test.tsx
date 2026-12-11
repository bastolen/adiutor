/**
 * @file Tests for a request's custom fields on its page: each value as its
 * reader reads it, and the Fields card.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { RequestFieldValueView } from '@/server/requests';

import renderInLocale from '../../../../../tests/i18n/render';
import FieldsCard, { FieldValueText } from './field-values';

/**
 * A field with the request's value.
 *
 * @param field - What differs from a short text, filled in with 2.1, shown in Details.
 * @returns The field.
 */
function fieldOf(field: Partial<RequestFieldValueView> = {}): RequestFieldValueView {
  return {
    key: 'version',
    name: 'Version',
    description: '',
    kind: 'short_text',
    filledBy: 'company',
    multiple: false,
    placement: 'details',
    value: { kind: 'short_text', value: '2.1' },
    written: '2.1',
    chosen: [],
    options: [],
    editable: false,
    ...field,
  };
}

/**
 * Renders a field's value.
 *
 * @param field - The field.
 * @returns The rendered container.
 */
function renderValue(field: RequestFieldValueView) {
  return render(<FieldValueText field={field} />).container;
}

describe('FieldValueText', () => {
  it('says Not filled in when a field has no value', () => {
    const shown = renderValue(fieldOf({ value: null, written: null }));

    expect(shown).toHaveTextContent('Not filled in');
  });

  it('shows a text as it is, and a long text with its line breaks', () => {
    expect(renderValue(fieldOf())).toHaveTextContent('2.1');
    const notes = renderValue(
      fieldOf({ kind: 'long_text', value: { kind: 'long_text', value: 'One\nTwo' } }),
    );
    expect(notes.querySelector('span')).toHaveClass('whitespace-pre-line');
    expect(notes.textContent).toBe('One\nTwo');
  });

  it('writes a number and a day as the reader’s language does', () => {
    const number = fieldOf({ kind: 'number', value: { kind: 'number', value: '1234567.25' } });
    const day = fieldOf({ kind: 'date', value: { kind: 'date', value: '2026-12-25' } });

    expect(renderValue(number)).toHaveTextContent('1,234,567.25');
    expect(renderValue(day)).toHaveTextContent('Fri, Dec 25, 2026');
    expect(screen.getByText('Fri, Dec 25, 2026')).toHaveAttribute('datetime', '2026-12-25');

    const { container } = renderInLocale('nl-NL', <FieldValueText field={number} />);
    expect(container).toHaveTextContent('1.234.567,25');
  });

  it('names the chosen options, and says yes or no', () => {
    const choice = fieldOf({
      kind: 'choice',
      value: { kind: 'choice', value: ['web', 'api'] },
      chosen: [
        { key: 'web', name: 'Website', archived: false },
        { key: 'api', name: 'API', archived: true },
      ],
    });

    expect(renderValue(choice)).toHaveTextContent('Website and API');
    expect(
      renderValue(fieldOf({ kind: 'yes_no', value: { kind: 'yes_no', value: true } })),
    ).toHaveTextContent('Yes');
    expect(
      renderValue(fieldOf({ kind: 'yes_no', value: { kind: 'yes_no', value: false } })),
    ).toHaveTextContent('No');
  });
});

describe('FieldsCard', () => {
  it('lists the fields placed in the card, in order, with their values', () => {
    render(
      <FieldsCard
        fields={[
          fieldOf(),
          fieldOf({
            key: 'cause',
            name: 'Root cause',
            kind: 'long_text',
            filledBy: 'staff',
            placement: 'card',
            value: { kind: 'long_text', value: 'A full disk.' },
          }),
          fieldOf({ key: 'ticket', name: 'Ticket', placement: 'card', value: null }),
        ]}
      />,
    );

    expect(screen.getByRole('heading', { level: 2, name: 'Fields' })).toBeInTheDocument();
    expect([...document.querySelectorAll('dt')].map((term) => term.textContent)).toEqual([
      'Root cause',
      'Ticket',
    ]);
    expect(document.querySelectorAll('dd')[1]).toHaveTextContent('Not filled in');
    expect(screen.queryByText('Version')).not.toBeInTheDocument();
  });

  it('is left out when no field is placed in it', () => {
    const { container } = render(<FieldsCard fields={[fieldOf()]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
