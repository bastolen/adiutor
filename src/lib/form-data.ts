/**
 * @file Helpers for reading submitted forms in server actions. They live here,
 * not in an action file, because a `'use server'` file may only export async
 * functions.
 */
import { isLocale, type Locale } from './i18n/locales';

/**
 * Reads a text field from a form.
 *
 * @param formData - The submitted form.
 * @param name - The field name.
 * @returns The value as submitted (not trimmed), or an empty string when the
 * field is missing or is a file.
 */
export default function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

/**
 * Reads every value of a field a form sends several times, such as a group
 * of checkboxes with one name.
 *
 * @param formData - The submitted form.
 * @param name - The field name.
 * @returns The text values in the order submitted (not trimmed); files are left out, and a
 * missing field gives an empty list.
 */
export function fieldValues(formData: FormData, name: string): string[] {
  return formData.getAll(name).filter((value): value is string => typeof value === 'string');
}

/**
 * Reads every text field of a form in one pass, for an action that looks up
 * many fields by names it builds (`counting.<key>`): `FormData.get` scans
 * the entries each time, so many lookups in a large form would cost the
 * square of its size, and a crafted form could hold the server up before
 * the service checks who sent it.
 *
 * @param formData - The submitted form.
 * @returns Each field's first text value by name; files are left out.
 */
export function textFields(formData: FormData): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const [name, value] of formData) {
    if (typeof value === 'string' && !fields.has(name)) {
      fields.set(name, value);
    }
  }
  return fields;
}

/**
 * Reads a language field (`EmailLanguageField`) from a form.
 *
 * @param formData - The submitted form.
 * @returns The language, or `undefined` for Default (`FOLLOW_DEFAULT`), a missing field or
 * anything that isn't one of the languages: the service then uses Adiutor's default language.
 */
export function localeField(formData: FormData): Locale | undefined {
  const value = field(formData, 'locale');
  return isLocale(value) ? value : undefined;
}
