/**
 * @file Cutting a text to a length so that whoever reads it knows there was
 * more: the error log's texts (`server/app-errors.ts`) and the browser's
 * error report (`app/use-error-reference.ts`), which is cut before it's sent.
 * Free of dependencies, so client components can import it.
 */

/** What ends a text that was cut. */
export const CUT_MARK = '…';

/**
 * Cuts a text to a length, ending it with {@link CUT_MARK} when it was
 * longer (the mark counts towards the length, and a space just before it
 * goes).
 *
 * @param text - The text.
 * @param length - The longest it may be (at least 2).
 * @returns The text as it was, or cut and marked.
 */
export function cutText(text: string, length: number): string {
  if (text.length <= length) {
    return text;
  }
  return `${text.slice(0, length - CUT_MARK.length).trimEnd()}${CUT_MARK}`;
}
