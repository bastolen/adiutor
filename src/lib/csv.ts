/**
 * @file CSV files that Adiutor writes for a spreadsheet (RFC 4180): every
 * text cell quoted, rows ended with CRLF, and a byte order mark so a
 * spreadsheet reads the file as UTF-8. The cells are separated the way a
 * spreadsheet in the reader's language expects (`csvSeparator`): by a
 * semicolon where a comma is the decimal mark, as in Dutch and Spanish, by
 * a comma elsewhere. A text cell that a spreadsheet would read as a formula
 * (it starts with `=`, `+`, `-` or `@`, also in their full-width forms, or
 * with a tab or a line break) gets an apostrophe in front, and so does such
 * a start right after a `;` or `,` inside the text, where a spreadsheet that
 * splits on the other sign would begin a cell: what someone typed into
 * Adiutor never runs in the reader's spreadsheet (CSV injection). Numbers
 * are written as numbers, so a balance below zero stays a number.
 */

/** A cell's value: text, a number, or nothing (an empty cell). */
export type CsvValue = string | number | null;

/** The signs that separate a CSV file's cells. */
export type CsvSeparator = ',' | ';';

/**
 * The starts of text that a spreadsheet reads as a formula: `=`, `+`, `-`
 * and `@` (after any spaces, which some spreadsheets skip), or a tab or a
 * line break, which some read before one. Tested on the text's NFKC form,
 * so the full-width and small forms (`＝`, `﹢`, ...) count too.
 */
const FORMULA_START = /^(?:\s*[=+\-@]|[\t\r\n])/;

/**
 * Such a start right after a separator inside the text, where a
 * spreadsheet that splits on that sign, while ignoring the quotes, would
 * start a cell. The apostrophe goes between the separator and the spaces.
 */
const FORMULA_AFTER_SEPARATOR =
  /([;,])(?=\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20\uFE66\uFE62\uFE63\uFE6B])/g;

/** The byte order mark that tells a spreadsheet the file is UTF-8. */
const BYTE_ORDER_MARK = '\uFEFF';

/**
 * The separator a spreadsheet in a language expects: a semicolon where the
 * decimal mark is a comma (Dutch, Spanish), so numbers and cells don't mix,
 * and a comma elsewhere (English).
 *
 * @param locale - The reader's language, e.g. `nl-NL`.
 * @returns The separator.
 */
export function csvSeparator(locale: string): CsvSeparator {
  const decimal = new Intl.NumberFormat(locale)
    .formatToParts(1.5)
    .find((part) => part.type === 'decimal');
  return decimal?.value === ',' ? ';' : ',';
}

/**
 * Writes one cell: nothing for `null`, a finite number as it is, and text
 * quoted, with its quotes doubled and an apostrophe in front of every place
 * where a spreadsheet would read a formula.
 *
 * @param value - The cell's value.
 * @returns The cell as it goes in the file.
 */
export function csvCell(value: CsvValue): string {
  if (value === null) {
    return '';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  const inside = value.replace(FORMULA_AFTER_SEPARATOR, "$1'");
  const safe = FORMULA_START.test(value.normalize('NFKC')) ? `'${inside}` : inside;
  return `"${safe.replaceAll('"', '""')}"`;
}

/**
 * Writes a CSV file: the byte order mark, then each row's cells separated by
 * the separator, each row ended with CRLF.
 *
 * @param rows - The rows, the header first.
 * @param separator - What separates the cells (`csvSeparator` for the reader's language).
 * @returns The file's text.
 */
export function toCsv(rows: readonly (readonly CsvValue[])[], separator: CsvSeparator): string {
  return `${BYTE_ORDER_MARK}${rows.map((row) => `${row.map(csvCell).join(separator)}\r\n`).join('')}`;
}
