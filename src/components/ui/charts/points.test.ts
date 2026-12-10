/**
 * @file Tests for a graph's points: months from the oldest, labelled in
 * short and named in full in the reader's language, and long names cut
 * short for the axis.
 */
import { describe, expect, it } from 'vitest';

import { axisName, monthPoints } from './points';

describe('monthPoints', () => {
  it('puts the oldest month first, labelled in short and named in full', () => {
    const points = monthPoints(
      [
        { month: '2026-02', count: 2 },
        { month: '2026-01', count: 1 },
      ],
      'nl-NL',
      (row) => ({ values: { count: row.count }, shown: { count: String(row.count) } }),
    );

    expect(points).toEqual([
      {
        key: '2026-01',
        label: 'jan',
        title: 'januari 2026',
        values: { count: 1 },
        shown: { count: '1' },
      },
      {
        key: '2026-02',
        label: 'feb',
        title: 'februari 2026',
        values: { count: 2 },
        shown: { count: '2' },
      },
    ]);
  });
});

describe('axisName', () => {
  it('keeps a short name whole', () => {
    expect(axisName('Adiutor Tests')).toBe('Adiutor Tests');
  });

  it('cuts a long name short with an ellipsis, counting characters, not code units', () => {
    expect(axisName('Adiutor Tests Paging Company')).toBe('Adiutor Tests Paging…');
    expect(axisName('🚀'.repeat(30))).toBe(`${'🚀'.repeat(21)}…`);
  });
});
