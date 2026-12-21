/**
 * @file Tests for the request's time format: the person's choice in the
 * cookie, else the platform's default, else (when the database can't be
 * read) the language's own clock.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import loadDefaultTimeFormat from './default-time-format';

vi.unmock('./request-time-format');
vi.mock('@/db', () => ({ db: {} }));
vi.mock('./default-time-format', () => ({ default: vi.fn() }));

/** The request's time format cookie. */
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
     * @returns The cookie, if it's the time format's and has a value.
     */
    get: (name: string) =>
      name === 'adiutor.time-format' && cookie.value !== undefined
        ? { name, value: cookie.value }
        : undefined,
  }),
}));

const { default: requestTimeFormat } = await import('./request-time-format');

beforeEach(() => {
  cookie.value = undefined;
  vi.mocked(loadDefaultTimeFormat).mockReset().mockResolvedValue('24h');
});

describe('requestTimeFormat', () => {
  it('is the person’s choice, without reading the default', async () => {
    cookie.value = '12h';

    expect(await requestTimeFormat()).toBe('12h');
    expect(loadDefaultTimeFormat).not.toHaveBeenCalled();
  });

  it.each([undefined, 'auto', 'h12'])('is the default with the cookie %j', async (value) => {
    cookie.value = value;

    expect(await requestTimeFormat()).toBe('24h');
  });

  it('follows the language when the database can’t be read', async () => {
    vi.mocked(loadDefaultTimeFormat).mockRejectedValue(new Error('connection refused'));

    expect(await requestTimeFormat()).toBe('auto');
  });
});
