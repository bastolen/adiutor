/**
 * @file The input for one custom field of a request (decision 0075), by its
 * kind, shared by the Edit fields dialog on a request's page and the raise
 * form: a text field or a textarea for text, a number field, a date field,
 * a select for one choice or a multi-select for several, and three radio
 * buttons for yes or no. Each is named `field.<key>` (`fieldInputName`), so
 * the actions read them with `sentFields`. Its text comes from
 * `requests.fields`, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';

import MultiSelectField from '@/components/ui/multi-select-field';
import RadioField from '@/components/ui/radio-field';
import SelectField from '@/components/ui/select-field';
import TextField from '@/components/ui/text-field';
import TextAreaField from '@/components/ui/textarea-field';
import { FIELD_LONG_TEXT_MAX_LENGTH, FIELD_SHORT_TEXT_MAX_LENGTH } from '@/lib/input-rules';
import { FIELD_DATE_MAX, FIELD_DATE_MIN, type FieldKind, NOT_FILLED_CHOICE } from '@/lib/requests';

import { fieldInputName } from './field-form';

/** An option of a choice field, as an input offers it. */
export interface FieldInputOption {
  /** Its key, which the form sends. */
  key: string;
  /** Its name. */
  name: string;
  /** Whether it's archived: offered only while it's chosen, and then only to keep or remove. */
  archived: boolean;
}

/** A custom field, as its input needs it. */
export interface FieldInputField {
  /** Its key, which names the input (`field.<key>`). */
  key: string;
  /** Its name: the input's label. */
  name: string;
  /** Its hint, under the input; empty when there's none. */
  description: string;
  /** Its kind, which decides the input. */
  kind: FieldKind;
  /** For a choice, whether it takes several options. */
  multiple: boolean;
  /** Who fills it in: a field of the staff's own says so in its label. */
  filledBy: 'company' | 'staff';
  /** For a choice, the options offered, in their order. */
  options: readonly FieldInputOption[];
}

/**
 * The input for one custom field, holding the value it starts with.
 *
 * A text, a number and a date start with their value's written form, a
 * choice with the keys of the options chosen, and yes or no with `true` or
 * `false`; nothing for a field that isn't filled in. A select of one choice
 * and the radio buttons of yes or no offer "Not filled in", which clears
 * the field; a text cleared does the same. A field that must be filled in
 * says so in its label, and its text input is `required`; a field only the
 * staff fill in says that instead, since the company never sees it.
 *
 * @param props - Component props.
 * @param props.field - The field.
 * @param props.written - The value it starts with in its written form, or `null` when it isn't
 *   filled in.
 * @param props.chosen - For a choice, the keys of the options it starts with.
 * @param props.required - Whether it must be filled in (a required field on the raise form).
 * @returns The input.
 */
export default function FieldInput({
  field,
  written = null,
  chosen = [],
  required = false,
}: {
  field: FieldInputField;
  written?: string | null;
  chosen?: readonly string[];
  required?: boolean;
}) {
  const t = useTranslations('requests.fields');
  const hintId = useId();
  const name = fieldInputName(field.key);
  let label = field.name;
  if (required) {
    label = t('requiredLabel', { name: field.name });
  } else if (field.filledBy === 'staff') {
    label = t('staffOnlyLabel', { name: field.name });
  }
  const { description } = field;

  switch (field.kind) {
    case 'short_text':
      return (
        <TextField
          label={label}
          name={name}
          maxLength={FIELD_SHORT_TEXT_MAX_LENGTH}
          defaultValue={written ?? ''}
          description={description}
          autoComplete="off"
          required={required}
        />
      );
    case 'long_text':
      return (
        <TextAreaField
          label={label}
          name={name}
          maxLength={FIELD_LONG_TEXT_MAX_LENGTH}
          defaultValue={written ?? ''}
          description={description}
          rows={4}
          required={required}
        />
      );
    case 'number':
      return (
        <TextField
          label={label}
          name={name}
          type="number"
          step="any"
          inputMode="decimal"
          defaultValue={written ?? ''}
          description={description}
          autoComplete="off"
          required={required}
        />
      );
    case 'date':
      return (
        <TextField
          label={label}
          name={name}
          type="date"
          min={FIELD_DATE_MIN}
          max={FIELD_DATE_MAX}
          defaultValue={written ?? ''}
          description={description}
          required={required}
        />
      );
    case 'choice': {
      if (field.multiple) {
        return (
          <MultiSelectField
            label={label}
            name={name}
            options={field.options.map(({ key, name: optionName, archived }) => ({
              value: key,
              label: optionName,
              disabled: archived,
            }))}
            defaultValue={chosen}
            emptyText={t('notFilled')}
            description={description}
          />
        );
      }
      return (
        <SelectField
          label={label}
          name={name}
          options={[
            { value: NOT_FILLED_CHOICE, label: t('notFilled') },
            ...field.options.map(({ key, name: optionName }) => ({
              value: key,
              label: optionName,
            })),
          ]}
          defaultValue={chosen[0] ?? NOT_FILLED_CHOICE}
          description={description}
        />
      );
    }
    default:
      return (
        <fieldset aria-describedby={description ? hintId : undefined}>
          <legend className="mb-3 text-sm font-medium text-foreground">{label}</legend>
          <div className="flex flex-col gap-3">
            <RadioField
              name={name}
              value="true"
              label={t('yes')}
              defaultChecked={written === 'true'}
            />
            <RadioField
              name={name}
              value="false"
              label={t('no')}
              defaultChecked={written === 'false'}
            />
            <RadioField
              name={name}
              value=""
              label={t('notFilled')}
              defaultChecked={written !== 'true' && written !== 'false'}
            />
          </div>
          {description && (
            <p id={hintId} className="mt-2 text-xs text-muted-foreground">
              {description}
            </p>
          )}
        </fieldset>
      );
  }
}
