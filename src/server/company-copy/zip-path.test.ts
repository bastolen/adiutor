/**
 * @file Unit tests for the names of the files in a copy's ZIP: none points
 * outside its folder, none is refused by Windows, and none overwrites another.
 */
import { describe, expect, it } from 'vitest';

import { safeZipName, zipNames } from './zip-path';

describe('safeZipName', () => {
  it.each([
    ['plan.pdf', 'plan.pdf'],
    ['../../etc/passwd', '_.._etc_passwd'],
    ['C:\\temp\\x.txt', 'C__temp_x.txt'],
    ['..', 'file'],
    ['', 'file'],
    ['report. ', 'report'],
    ['con.txt', '_con.txt'],
    ['LPT1', '_LPT1'],
    ['console.log', 'console.log'],
    ['invoice\u202Efdp.exe', 'invoice_fdp.exe'],
    ['a\nb.txt', 'a_b.txt'],
  ])('makes %j into %j', (name, expected) => {
    expect(safeZipName(name)).toBe(expected);
  });
});

describe('a name that is too long', () => {
  it.each([
    ['a', 'x'.repeat(251)],
    ['characters of several bytes', '報'.repeat(251)],
    ['characters of two units', '🖨'.repeat(120)],
  ])('is shortened with its extension kept, also when it is numbered: %s', (_what, base) => {
    const names = zipNames([`${base}.pdf`, `${base}.pdf`]);
    expect(names[0]).toMatch(/^[x報🖨]+\.pdf$/u);
    expect(names[1]).toMatch(/^[x報🖨]+ \(2\)\.pdf$/u);
    for (const name of names) {
      expect(Buffer.byteLength(name)).toBeLessThanOrEqual(210);
      expect(name.length).toBeLessThanOrEqual(130);
    }
  });
});

describe('zipNames', () => {
  it('numbers the later files of a name, whatever its case', () => {
    expect(zipNames(['plan.pdf', 'Plan.pdf', 'plan (2).pdf', 'notes', 'notes'])).toEqual([
      'plan.pdf',
      'Plan (2).pdf',
      'plan (2) (2).pdf',
      'notes',
      'notes (2)',
    ]);
  });
});
