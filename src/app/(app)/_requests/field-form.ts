/**
 * @file How a form sends a request's custom fields (decision 0078), shared
 * by the inputs (`field-inputs.tsx`), the Edit fields dialog and the raise
 * form, and the server actions that read them: each field's input is named
 * `field.<key>`, and the Edit fields dialog adds what each field held when
 * it opened as `was.<key>`. Free of server code and zod, so client
 * components import it too.
 */
import { isFieldKey } from '@/lib/requests';

/** What a field's input is named after: `field.order_number`. */
export const FIELD_INPUT_PREFIX = 'field.';

/** What the value a field started from is named after: `was.order_number`. */
export const FIELD_WAS_PREFIX = 'was.';

/**
 * The name of a field's input.
 *
 * @param key - The field's key.
 * @returns `field.<key>`.
 */
export function fieldInputName(key: string): string {
  return `${FIELD_INPUT_PREFIX}${key}`;
}

/**
 * The name of the hidden input with the value a field started from.
 *
 * @param key - The field's key.
 * @returns `was.<key>`.
 */
export function fieldWasName(key: string): string {
  return `${FIELD_WAS_PREFIX}${key}`;
}

/** The custom fields a form sent, by key. */
export interface SentFields {
  /**
   * What was filled in for each field that sent anything, as it was sent: one text, or the keys
   * of the options chosen when there are several. "Not filled in" of a one-choice select stays
   * `NOT_FILLED_CHOICE`, which only the service knows the field's kind to read.
   */
  filled: Map<string, string | string[]>;
  /** For the Edit fields dialog, the value each field started from (empty when none). */
  was: Map<string, string>;
}

/**
 * Reads a form's custom fields in one pass over its entries: a crafted form
 * with many entries costs no more than reading it once. Names that aren't a
 * field's (`field.` or `was.` followed by a key in form) are left out, and so
 * are files.
 *
 * @param formData - The submitted form.
 * @returns What was filled in and, for the Edit fields dialog, what each field started from.
 */
export function sentFields(formData: FormData): SentFields {
  const lists = new Map<string, string[]>();
  const was = new Map<string, string>();
  for (const [name, value] of formData) {
    if (typeof value === 'string') {
      if (name.startsWith(FIELD_INPUT_PREFIX)) {
        const key = name.slice(FIELD_INPUT_PREFIX.length);
        if (isFieldKey(key)) {
          const list = lists.get(key) ?? [];
          list.push(value);
          lists.set(key, list);
        }
      } else if (name.startsWith(FIELD_WAS_PREFIX)) {
        const key = name.slice(FIELD_WAS_PREFIX.length);
        if (isFieldKey(key) && !was.has(key)) {
          was.set(key, value);
        }
      }
    }
  }
  const filled = new Map<string, string | string[]>();
  lists.forEach((list, key) => filled.set(key, list.length === 1 ? (list[0] ?? '') : list));
  return { filled, was };
}
