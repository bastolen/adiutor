/**
 * @file Tests for the CSV writer: quoting, numbers, empty cells, text a
 * spreadsheet would read as a formula, also in full-width forms and after a
 * separator inside the text, and the separator a language's spreadsheet
 * expects.
 */
import { describe, expect, it } from 'vitest';

import { csvCell, csvSeparator, toCsv } from './csv';

describe('csvCell', () => {
  it('quotes text and doubles its quotes', () => {
    expect(csvCell('Adiutor Alpha')).toBe('"Adiutor Alpha"');
    expect(csvCell('Said "done", then left')).toBe('"Said ""done"", then left"');
    expect(csvCell('Two\nlines')).toBe('"Two\nlines"');
  });

  it('writes numbers as numbers, below zero too', () => {
    expect(csvCell(90)).toBe('90');
    expect(csvCell(-45)).toBe('-45');
    expect(csvCell(Number.NaN)).toBe('');
  });

  it('leaves an empty cell for nothing', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell('')).toBe('""');
  });

  it.each([
    ['=SUM(A1:A9)', `"'=SUM(A1:A9)"`],
    ['+1 555 0100', `"'+1 555 0100"`],
    ['-2 hours', `"'-2 hours"`],
    ['@admin', `"'@admin"`],
    ['  =cmd', `"'  =cmd"`],
    ['\t=cmd', `"'\t=cmd"`],
    ['\rnote', `"'\rnote"`],
    ['\nnote', `"'\nnote"`],
  ])('puts an apostrophe before text a spreadsheet reads as a formula: %j', (value, cell) => {
    expect(csvCell(value)).toBe(cell);
  });

  it.each([
    ['＝SUM(A1:A9)', `"'＝SUM(A1:A9)"`],
    ['＋1 555 0100', `"'＋1 555 0100"`],
    ['﹦cmd', `"'﹦cmd"`],
  ])('also before their full-width and small forms: %j', (value, cell) => {
    expect(csvCell(value)).toBe(cell);
  });

  it.each([
    ['Printer broken;=1+1;x', `"Printer broken;'=1+1;x"`],
    ['Printer broken, =1+1', `"Printer broken,' =1+1"`],
    ['Two; -2 hours', `"Two;' -2 hours"`],
    ['Paid;＝cmd', `"Paid;'＝cmd"`],
  ])('also after a separator inside the text: %j', (value, cell) => {
    expect(csvCell(value)).toBe(cell);
  });

  it('leaves text that only holds those signs later alone', () => {
    expect(csvCell('Fixed 2+2=4')).toBe('"Fixed 2+2=4"');
    expect(csvCell('user@adiutor.test')).toBe('"user@adiutor.test"');
    expect(csvCell('Cables, toner; paper')).toBe('"Cables, toner; paper"');
  });
});

describe('toCsv', () => {
  it('starts with a byte order mark and ends every row with CRLF', () => {
    expect(
      toCsv(
        [
          ['Day', 'Minutes'],
          ['2026-12-01', 30],
          ['2026-12-02', null],
        ],
        ',',
      ),
    ).toBe('\uFEFF"Day","Minutes"\r\n"2026-12-01",30\r\n"2026-12-02",\r\n');
  });

  it('separates the cells by the separator it is given', () => {
    expect(
      toCsv(
        [
          ['Dag', 'Minuten', 'Wat er is gedaan'],
          ['2026-12-01', 30, null],
        ],
        ';',
      ),
    ).toBe('\uFEFF"Dag";"Minuten";"Wat er is gedaan"\r\n"2026-12-01";30;\r\n');
  });

  it('writes only the byte order mark for no rows', () => {
    expect(toCsv([], ',')).toBe('\uFEFF');
  });
});

describe('csvSeparator', () => {
  it('separates by a semicolon where the decimal mark is a comma, by a comma elsewhere', () => {
    expect(csvSeparator('en-US')).toBe(',');
    expect(csvSeparator('nl-NL')).toBe(';');
    expect(csvSeparator('es-ES')).toBe(';');
  });
});
