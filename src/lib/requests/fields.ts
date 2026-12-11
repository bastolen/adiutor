/**
 * @file Custom fields (decision 0075): the facts the staff ask for and keep
 * on every request, which staff Admins define in Settings. Which fields
 * there are is data (`request_field`), never a list in code; this file holds
 * what a field and its values may be, and the one text each value is
 * written as in the history and to webhooks (`canonicalFieldValue`). Free of
 * zod and server code, so the schema, the services and client components
 * can all import it.
 */
import { isCalendarDay } from '../calendar';
import { keyFromName } from './values';

/**
 * The kinds of field: one line of text, plain text of several lines, a
 * number, a calendar day, a choice from a list (one or several), and yes or
 * no. A field's kind is fixed once it's added: stored values hold its form.
 */
export const FIELD_KINDS = [
  'short_text',
  'long_text',
  'number',
  'date',
  'choice',
  'yes_no',
] as const;

/** One kind of field. */
export type FieldKind = (typeof FIELD_KINDS)[number];

/**
 * Whether a value is a kind of field.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link FIELD_KINDS}.
 */
export function isFieldKind(value: unknown): value is FieldKind {
  return (FIELD_KINDS as readonly unknown[]).includes(value);
}

/**
 * Who fills a field in: the company (whoever raises the request, and its
 * Admins and Clients while it's open; the staff too), or the staff only,
 * whose fields the company never sees. Fixed once the field is added.
 */
export const FIELD_FILLERS = ['company', 'staff'] as const;

/** Who fills a field in. */
export type FieldFiller = (typeof FIELD_FILLERS)[number];

/**
 * Whether a value says who fills a field in.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link FIELD_FILLERS}.
 */
export function isFieldFiller(value: unknown): value is FieldFiller {
  return (FIELD_FILLERS as readonly unknown[]).includes(value);
}

/**
 * Where a field shows on a request's page: as a row of its Details card, or
 * in a Fields card of its own below it (for longer values).
 */
export const FIELD_PLACEMENTS = ['details', 'card'] as const;

/** Where a field shows. */
export type FieldPlacement = (typeof FIELD_PLACEMENTS)[number];

/**
 * Whether a value says where a field shows.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link FIELD_PLACEMENTS}.
 */
export function isFieldPlacement(value: unknown): value is FieldPlacement {
  return (FIELD_PLACEMENTS as readonly unknown[]).includes(value);
}

/** The most characters a field's key, or an option's, has. */
export const FIELD_KEY_MAX_LENGTH = 40;

/**
 * The form of a field's key and of an option's: lower-case letters, digits
 * and underscores, at most {@link FIELD_KEY_MAX_LENGTH} characters, like a
 * request type's. A key never changes once it's made: forms, the history
 * and webhooks hold it.
 */
export const FIELD_KEY_PATTERN = new RegExp(`^[a-z0-9_]{1,${FIELD_KEY_MAX_LENGTH}}$`);

/**
 * Whether a value has the form of a field's key, or an option's. It says
 * nothing about whether there's such a field; the services look that up.
 *
 * @param value - The value to check.
 * @returns Whether it's a well-formed key.
 */
export function isFieldKey(value: unknown): value is string {
  return typeof value === 'string' && FIELD_KEY_PATTERN.test(value);
}

/**
 * The key a new field gets from its name: "Order number" becomes
 * `order_number`, then `order_number_2`, and a name without a letter or
 * digit to use becomes `field`.
 *
 * @param name - The field's name.
 * @param taken - Whether a key is taken already (by any field, archived ones too).
 * @returns A key that isn't taken.
 */
export function fieldKeyFromName(name: string, taken: (key: string) => boolean): string {
  return keyFromName(name, taken, 'field');
}

/**
 * The key a new option of a choice field gets from its name, unique within
 * its field: "Production" becomes `production`, and a name without a letter
 * or digit to use becomes `option`.
 *
 * @param name - The option's name.
 * @param taken - Whether a key is taken already (by an option of the field, archived ones too).
 * @returns A key that isn't taken.
 */
export function fieldOptionKeyFromName(name: string, taken: (key: string) => boolean): string {
  return keyFromName(name, taken, 'option');
}

/** The most digits a number in a field has before its decimal point. */
export const FIELD_NUMBER_MAX_DIGITS = 15;

/** The most digits a number in a field has after its decimal point. */
export const FIELD_NUMBER_MAX_DECIMALS = 4;

/** A number as a field takes it: an optional minus, digits, and a point with decimals. */
const FIELD_NUMBER = new RegExp(
  `^(-?)(\\d{1,${FIELD_NUMBER_MAX_DIGITS}})(?:\\.(\\d{1,${FIELD_NUMBER_MAX_DECIMALS}}))?$`,
);

/**
 * A number for a field in its one written form: without a plus, leading
 * zeros, trailing decimal zeros or a minus before zero ("007.50" is "7.5",
 * "-0" is "0"), as the history and webhooks hold it. Takes what a number
 * field sends (a point for decimals, never a thousands separator) and what
 * the database gives back (`12.5000`).
 *
 * @param text - The number as text.
 * @returns Its written form, or `null` when it isn't a number a field takes (at most
 *   {@link FIELD_NUMBER_MAX_DIGITS} digits before the point and
 *   {@link FIELD_NUMBER_MAX_DECIMALS} after it).
 */
export function fieldNumber(text: string): string | null {
  const match = FIELD_NUMBER.exec(text.trim());
  if (!match) {
    return null;
  }
  const whole = (match[2] ?? '0').replace(/^0+(?=\d)/, '');
  const decimals = (match[3] ?? '').replace(/0+$/, '');
  const written = decimals ? `${whole}.${decimals}` : whole;
  return match[1] && written !== '0' ? `-${written}` : written;
}

/** The first day a date field takes. */
export const FIELD_DATE_MIN = '1900-01-01';

/** The last day a date field takes. */
export const FIELD_DATE_MAX = '2100-12-31';

/**
 * Whether a text is a day a date field takes: a calendar day
 * (`YYYY-MM-DD`) from {@link FIELD_DATE_MIN} to {@link FIELD_DATE_MAX}.
 *
 * @param text - The text.
 * @returns Whether it's such a day.
 */
export function isFieldDay(text: string): boolean {
  return isCalendarDay(text) && text >= FIELD_DATE_MIN && text <= FIELD_DATE_MAX;
}

/**
 * A field's value, by its kind: a text (short or long), a number in its
 * written form ({@link fieldNumber}), a calendar day, the keys of the chosen
 * options (at least one, in the field's order), or yes (`true`) and no
 * (`false`). A field that isn't filled in has no value.
 */
export type FieldValue =
  | { kind: 'short_text' | 'long_text'; value: string }
  | { kind: 'number'; value: string }
  | { kind: 'date'; value: string }
  | { kind: 'choice'; value: readonly string[] }
  | { kind: 'yes_no'; value: boolean };

/**
 * What a select of one choice sends for "Not filled in": the list needs a
 * value for it, and no option's key can be a dash (`FIELD_KEY_PATTERN`).
 * Only a choice field reads it so: for a text field it's the text "-".
 */
export const NOT_FILLED_CHOICE = '-';

/** What separates the keys of the chosen options in a choice's written form. */
export const FIELD_CHOICE_SEPARATOR = ',';

/**
 * A value in its one written form, as a `field` entry of the history holds
 * it (what it was and what it became) and webhooks are told it: the text
 * itself, the number's written form, `YYYY-MM-DD`, the chosen options' keys
 * joined with commas, or `true` and `false`.
 *
 * @param value - The value.
 * @returns Its written form.
 */
export function canonicalFieldValue(value: FieldValue): string {
  switch (value.kind) {
    case 'choice':
      return value.value.join(FIELD_CHOICE_SEPARATOR);
    case 'yes_no':
      return value.value ? 'true' : 'false';
    default:
      return value.value;
  }
}

/**
 * Reads a value back from its written form ({@link canonicalFieldValue}),
 * for a field of the given kind.
 *
 * @param kind - The field's kind.
 * @param text - The written form.
 * @returns The value, or `null` when the text isn't one of that kind.
 */
export function parseCanonicalFieldValue(kind: FieldKind, text: string): FieldValue | null {
  switch (kind) {
    case 'short_text':
    case 'long_text':
      return text === '' ? null : { kind, value: text };
    case 'number': {
      const written = fieldNumber(text);
      return written === null ? null : { kind, value: written };
    }
    case 'date':
      return isFieldDay(text) ? { kind, value: text } : null;
    case 'choice': {
      const keys = text.split(FIELD_CHOICE_SEPARATOR);
      return keys.every(isFieldKey) ? { kind, value: keys } : null;
    }
    case 'yes_no':
      if (text === 'true' || text === 'false') {
        return { kind, value: text === 'true' };
      }
      return null;
    default:
      return null;
  }
}
