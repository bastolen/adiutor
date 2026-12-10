/**
 * @file Tests for the months and periods of the hours report.
 */
import { describe, expect, it } from 'vitest';

import { reportMonths, reportPeriod } from './report';

describe('reportMonths', () => {
  it('lists this month and the 11 before, this month first, across a new year', () => {
    expect(reportMonths('2026-03-15')).toEqual([
      '2026-03',
      '2026-02',
      '2026-01',
      '2025-12',
      '2025-11',
      '2025-10',
      '2025-09',
      '2025-08',
      '2025-07',
      '2025-06',
      '2025-05',
      '2025-04',
    ]);
  });

  it('starts in January when today is in December', () => {
    const months = reportMonths('2026-12-31');
    expect(months[0]).toBe('2026-12');
    expect(months.at(-1)).toBe('2026-01');
  });
});

describe('reportPeriod', () => {
  it('covers every month of the report without a month', () => {
    expect(reportPeriod('2026-12-10')).toEqual({
      month: null,
      from: '2026-01-01',
      until: '2027-01-01',
    });
  });

  it('covers one month of the report', () => {
    expect(reportPeriod('2026-12-10', '2026-02')).toEqual({
      month: '2026-02',
      from: '2026-02-01',
      until: '2026-03-01',
    });
    expect(reportPeriod('2027-01-05', '2026-12')).toEqual({
      month: '2026-12',
      from: '2026-12-01',
      until: '2027-01-01',
    });
  });

  it('counts a month outside the report as none', () => {
    expect(reportPeriod('2026-12-10', '2025-12').month).toBeNull();
    expect(reportPeriod('2026-12-10', '2027-01').month).toBeNull();
    expect(reportPeriod('2026-12-10', 'soon').month).toBeNull();
  });
});
