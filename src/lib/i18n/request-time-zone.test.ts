/**
 * @file Tests for the request's time zone: the zone in the cookie, else
 * Adiutor's default, and no more zones than there are, whatever the cookie
 * says.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { spellingsOf } from '../../../tests/i18n/spellings';
import loadDefaultTimeZone from './default-time-zone';

vi.unmock('@/lib/i18n/request-time-zone');
vi.mock('@/db', () => ({ db: {} }));
vi.mock('./default-time-zone', () => ({ default: vi.fn() }));

/** The request's time zone cookie. */
const cookie: { value: string | undefined } = { value: undefined };

vi.mock('next/headers', () => ({
  /**
   * The request's cookies: only {@link cookie}.
   *
   * @returns A cookie store.
   */
  cookies: async () => ({
    /**
     * Reads a cookie.
     *
     * @param name - Its name.
     * @returns The cookie, if it's the time zone's and has a value.
     */
    get: (name: string) =>
      name === 'adiutor.time-zone' && cookie.value !== undefined
        ? { name, value: cookie.value }
        : undefined,
  }),
}));

const { default: requestTimeZone } = await import('./request-time-zone');

beforeEach(() => {
  cookie.value = undefined;
  vi.mocked(loadDefaultTimeZone).mockReset().mockResolvedValue('Europe/Amsterdam');
});

describe('requestTimeZone', () => {
  it.each(['America/New_York', 'US/Eastern', 'Asia/Kolkata'])(
    'is the cookie’s %s, without reading the default',
    async (zone) => {
      cookie.value = zone;

      expect(await requestTimeZone()).toBe(zone);
      expect(loadDefaultTimeZone).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, '', 'us/eastern', 'Mars/Olympus_Mons'])(
    'is the default with the cookie %j',
    async (value) => {
      cookie.value = value;

      expect(await requestTimeZone()).toBe('Europe/Amsterdam');
    },
  );

  it('gives one zone for an alias, however the cookie spells it', async () => {
    // Formatters are kept per zone (`format.ts`), so the zones a cookie can name must be limited.
    const zones = new Set<string>();
    for (const spelling of spellingsOf('US/Eastern')) {
      cookie.value = spelling;
      // eslint-disable-next-line no-await-in-loop -- one request's cookie at a time
      zones.add(await requestTimeZone());
    }

    expect([...zones].sort()).toEqual(['Europe/Amsterdam', 'US/Eastern']);
  });
});
