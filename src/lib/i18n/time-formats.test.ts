/**
 * @file Tests for the time formats: which values count as a person's choice,
 * and reading the choice from the browser's cookies.
 */
import { describe, expect, it } from 'vitest';

import { isTimeFormat, timeFormatCookieValue } from './time-formats';

describe('isTimeFormat', () => {
  it.each(['12h', '24h'])('accepts %s', (value) => {
    expect(isTimeFormat(value)).toBe(true);
  });

  it.each(['auto', 'h23', '24H', '', null, undefined, 24])('refuses %j', (value) => {
    expect(isTimeFormat(value)).toBe(false);
  });
});

describe('timeFormatCookieValue', () => {
  it('reads the choice among the other cookies', () => {
    expect(timeFormatCookieValue('adiutor.locale=nl-NL; adiutor.time-format=12h')).toBe('12h');
  });

  it.each([
    null,
    '',
    'adiutor.locale=nl-NL',
    'adiutor.time-format=auto',
    'adiutor.time-format=<b>',
  ])('gives none for %j', (cookies) => {
    expect(timeFormatCookieValue(cookies)).toBeNull();
  });
});
