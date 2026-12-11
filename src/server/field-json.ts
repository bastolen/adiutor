/**
 * @file A custom field's value as JSON, the same for webhooks (decision
 * 0046) and the API (decision 0081): a number keeps every digit.
 */
import type { FieldKind } from '@/lib/requests';

/**
 * `JSON.rawJSON`, which puts a number's text into JSON as it is (Node.js
 * has it; TypeScript's library doesn't name it yet).
 */
const { rawJSON } = JSON as JSON & { rawJSON: (text: string) => unknown };

/**
 * A custom field's value as JSON: a number as a JSON number with every
 * digit of its written form, which a JavaScript number would round past
 * about 16 digits; every other value as it is.
 *
 * @param kind - The field's kind.
 * @param value - The value.
 * @returns What a body holds for it.
 */
export default function fieldValueJson(kind: FieldKind, value: unknown): unknown {
  return kind === 'number' && typeof value === 'string' ? rawJSON(value) : value;
}
