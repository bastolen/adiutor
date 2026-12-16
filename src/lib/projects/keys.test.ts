/**
 * @file Tests for a project's key: the rule it follows and the key suggested from a name.
 */
import { describe, expect, it } from 'vitest';

import { isProjectKey, projectKeyFromName } from './keys';

describe('isProjectKey', () => {
  it.each(['AB', 'ABC', 'WEB2', 'A1', 'ABCDEFGHIJ'])('takes %s', (key) => {
    expect(isProjectKey(key)).toBe(true);
  });

  it.each(['', 'A', 'abc', 'Abc', '1AB', 'AB-1', 'A B', 'ABCDEFGHIJK', ' ABC', 'ÄBC'])(
    'refuses %j',
    (key) => {
      expect(isProjectKey(key)).toBe(false);
    },
  );
});

describe('projectKeyFromName', () => {
  it('takes the first letter of each word', () => {
    expect(projectKeyFromName('Website relaunch')).toBe('WR');
    expect(projectKeyFromName('New customer portal')).toBe('NCP');
  });

  it('takes the first three letters of a single word', () => {
    expect(projectKeyFromName('Website')).toBe('WEB');
    expect(projectKeyFromName('Go')).toBe('GO');
  });

  it('drops accents and anything but letters and digits', () => {
    expect(projectKeyFromName('Één app')).toBe('EA');
    expect(projectKeyFromName('señal')).toBe('SEN');
    expect(projectKeyFromName('Data-warehouse (2026)')).toBe('DW2');
  });

  it('starts at the first letter', () => {
    expect(projectKeyFromName('2026 roadmap')).toBe('ROA');
    expect(projectKeyFromName('  -- Portal')).toBe('POR');
  });

  it('stops at ten letters', () => {
    expect(projectKeyFromName('a b c d e f g h i j k l')).toBe('ABCDEFGHIJ');
  });

  it('gives nothing for a name without two letters or digits', () => {
    expect(projectKeyFromName('')).toBe('');
    expect(projectKeyFromName('A')).toBe('');
    expect(projectKeyFromName('123')).toBe('');
    expect(projectKeyFromName('日本')).toBe('');
  });
});
