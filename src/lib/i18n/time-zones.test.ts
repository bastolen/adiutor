/**
 * @file Tests for the time zone rules: which names Adiutor accepts, how an
 * offset is written, the list people pick from, and the browser's own zone.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { spellingsOf } from '../../../tests/i18n/spellings';
import {
  browserTimeZone,
  compareTimeZoneOptions,
  isTimeZone,
  TIME_ZONE_REGIONS,
  timeZoneOffset,
  timeZoneOption,
  timeZoneOptions,
} from './time-zones';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('isTimeZone', () => {
  it.each(['UTC', 'Europe/Amsterdam', 'America/Port-au-Prince', 'Etc/GMT+5'])(
    'accepts %s',
    (zone) => {
      expect(isTimeZone(zone)).toBe(true);
    },
  );

  it.each([
    'Asia/Calcutta',
    'Asia/Kolkata',
    'Europe/Kiev',
    'Europe/Kyiv',
    'US/Eastern',
    'GB-Eire',
    'Etc/UTC',
    'GMT',
  ])('accepts %s, whichever of its names the runtime uses', (zone) => {
    expect(isTimeZone(zone)).toBe(true);
  });

  it('accepts every zone the runtime lists, and none of them in other letter case', () => {
    const zones = Intl.supportedValuesOf('timeZone');

    expect(zones.filter((zone) => !isTimeZone(zone))).toEqual([]);
    expect(zones.map((zone) => zone.toLowerCase()).filter(isTimeZone)).toEqual([]);
  });

  it.each(['US/Eastern', 'Asia/Kolkata'])('accepts %s in one spelling only', (zone) => {
    expect(spellingsOf(zone).filter(isTimeZone)).toEqual([zone]);
  });

  it('never accepts another spelling in a runtime without Temporal either', () => {
    vi.stubGlobal('Temporal', undefined);

    expect(isTimeZone('Europe/Amsterdam')).toBe(true);
    // Whether the alias itself counts then depends on the name the runtime answers with.
    expect(
      spellingsOf('US/Eastern').filter((zone) => zone !== 'US/Eastern' && isTimeZone(zone)),
    ).toEqual([]);
  });

  it.each([
    ['a name the runtime knows in other letter case', 'europe/amsterdam'],
    ['an alias in other letter case', 'us/eastern'],
    ['an offset', '+05'],
    ['an unknown name', 'Mars/Olympus_Mons'],
    ['an empty name', ''],
    ['a name with spaces', 'Europe/ Amsterdam'],
    ['a name that is too long', `Europe/${'A'.repeat(64)}`],
    ['a number', 42],
    ['nothing', null],
  ])('refuses %s', (_case, value) => {
    expect(isTimeZone(value)).toBe(false);
  });
});

describe('timeZoneOffset', () => {
  it.each([
    ['UTC', new Date('2026-07-01T12:00:00Z'), 'UTC'],
    ['Europe/Amsterdam', new Date('2026-07-01T12:00:00Z'), 'UTC+02:00'],
    ['Europe/Amsterdam', new Date('2026-12-01T12:00:00Z'), 'UTC+01:00'],
    ['America/New_York', new Date('2026-12-01T12:00:00Z'), 'UTC-05:00'],
    ['Asia/Kolkata', new Date('2026-12-01T12:00:00Z'), 'UTC+05:30'],
  ])('gives %s at %s as %s', (zone, at, expected) => {
    expect(timeZoneOffset(zone, at).replace('−', '-')).toBe(expected);
  });
});

describe('timeZoneOption', () => {
  const at = new Date('2026-12-01T12:00:00Z');

  it('names a zone by its place, with its region and its offset now', () => {
    expect(timeZoneOption('Europe/Amsterdam', at)).toEqual({
      value: 'Europe/Amsterdam',
      label: 'Amsterdam (UTC+01:00)',
      region: 'Europe',
    });
    expect(timeZoneOption('Europe/London', at).label).toBe('London (UTC)');
  });

  it('writes a place with spaces, the smallest place first', () => {
    // The minus sign of an offset is written as the runtime writes it.
    expect(timeZoneOption('America/New_York', at)).toEqual({
      value: 'America/New_York',
      label: `New York (${timeZoneOffset('America/New_York', at)})`,
      region: 'America',
    });
    expect(timeZoneOption('America/Argentina/Rio_Gallegos', at).label).toBe(
      `Rio Gallegos, Argentina (${timeZoneOffset('America/Argentina/Rio_Gallegos', at)})`,
    );
  });

  it('lists UTC by its name, under no region', () => {
    expect(timeZoneOption('UTC', at)).toEqual({ value: 'UTC', label: 'UTC', region: null });
  });

  it('lists a zone of another area under the other zones, by its whole name', () => {
    expect(timeZoneOption('Etc/GMT+5', at)).toEqual({
      value: 'Etc/GMT+5',
      label: `Etc/GMT+5 (${timeZoneOffset('Etc/GMT+5', at)})`,
      region: 'Other',
    });
  });
});

describe('timeZoneOptions', () => {
  const at = new Date('2026-12-01T12:00:00Z');

  it('lists UTC first, then every zone the runtime knows by region and place', () => {
    const options = timeZoneOptions(at);

    expect(options[0]).toEqual({ value: 'UTC', label: 'UTC', region: null });
    expect(options.find(({ value }) => value === 'Europe/Amsterdam')?.label).toBe(
      'Amsterdam (UTC+01:00)',
    );
    expect(options).toEqual([...options].sort(compareTimeZoneOptions));
    // The regions come in their order, each in one piece.
    const regions = options.slice(1).map(({ region }) => region);
    expect([...new Set(regions)]).toEqual(
      TIME_ZONE_REGIONS.filter((region) => regions.includes(region)),
    );
    const names = options.map(({ value }) => value);
    expect(new Set(names).size).toBe(names.length);
  });

  it('adds the chosen zone when the runtime lists it by another name', () => {
    const chosen = timeZoneOptions(at, 'Asia/Kolkata').filter(
      ({ value }) => value === 'Asia/Kolkata',
    );

    expect(chosen).toEqual([
      { value: 'Asia/Kolkata', label: 'Kolkata (UTC+05:30)', region: 'Asia' },
    ]);
  });
});

describe('browserTimeZone', () => {
  /**
   * Has the browser report a zone as the one it's set to.
   *
   * @param timeZone - The zone.
   */
  function setBrowserZone(timeZone: string) {
    const { resolvedOptions } = Intl.DateTimeFormat.prototype;
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementationOnce(function own(
      this: Intl.DateTimeFormat,
    ) {
      return { ...resolvedOptions.call(this), timeZone };
    });
  }

  it.each(['Europe/Amsterdam', 'Asia/Kolkata'])('is %s as the browser spells it', (zone) => {
    setBrowserZone(zone);

    expect(browserTimeZone()).toBe(zone);
  });

  it('is an alias in a browser without Temporal too', () => {
    vi.stubGlobal('Temporal', undefined);
    setBrowserZone('Asia/Kolkata');

    expect(browserTimeZone()).toBe('Asia/Kolkata');
  });

  it.each(['+05:30', 'Mars/Olympus_Mons'])('is nothing for %s', (zone) => {
    setBrowserZone(zone);

    expect(browserTimeZone()).toBeNull();
  });
});
