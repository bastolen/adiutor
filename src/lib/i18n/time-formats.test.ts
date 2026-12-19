/**
 * @file Tests for the time formats: which values count as a person's choice,
 * the clock each shows in a language, and reading the choice from the browser's cookies.
 */
import { describe, expect, it } from 'vitest';

import { clockOf, isTimeFormat, timeFormatCookieValue } from './time-formats';

describe('isTimeFormat', () => {
  it.each(['12h', '24h'])('accepts %s', (value) => {
    expect(isTimeFormat(value)).toBe(true);
  });

  it.each(['auto', 'h23', '24H', '', null, undefined, 24])('refuses %j', (value) => {
    expect(isTimeFormat(value)).toBe(false);
  });
});

describe('clockOf', () => {
  it.each([
    ['auto', 'en-US', '12h'],
    ['auto', 'nl-NL', '24h'],
    ['auto', 'es-ES', '24h'],
    ['24h', 'en-US', '24h'],
    ['12h', 'nl-NL', '12h'],
  ] as const)('%s in %s is %s', (timeFormat, locale, clock) => {
    expect(clockOf(timeFormat, locale)).toBe(clock);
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
