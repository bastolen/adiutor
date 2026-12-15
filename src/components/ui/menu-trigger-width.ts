/**
 * @file The width of the button that opens a list's menu (`LinkRadioMenu`,
 * `LinkCheckboxMenu`): one line of text, which a capped button cuts with "…".
 */

/**
 * The classes that size a menu's button. Its text stays on one line (the
 * button's own `text-balance` would wrap it); a capped one may shrink and is
 * at most 256px wide from 640px, the width of its row on phones.
 *
 * @param capped - Whether the button is capped.
 * @returns The classes, for the button's `className`.
 */
export function triggerWidth(capped: boolean): string {
  return capped ? 'min-w-0 shrink whitespace-nowrap sm:max-w-64' : 'whitespace-nowrap';
}
