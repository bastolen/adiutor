/**
 * @file Tests for the route of the hours report's file of bundles: every
 * bundle as a CSV in the reader's language, its state in words, a removed
 * one marked, named after the day, and "not found" for a refused reader.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Locale } from '@/lib/i18n/locales';
import type { Namespace } from '@/lib/i18n/translator';
import { notFoundError } from '@/server/errors';
import { exportBundles } from '@/server/hours';

import { GET } from './route';

/** The reader's language. */
const reader = vi.hoisted((): { locale: Locale } => ({ locale: 'en-US' }));

vi.mock('next-intl/server', async () => {
  const { default: translator } = await import('@/lib/i18n/translator');
  return {
    /**
     * The reader's language.
     *
     * @returns It.
     */
    getLocale: async () => reader.locale,
    /**
     * The messages in en-US, as a page in en-US would get them.
     *
     * @param namespace - Their namespace.
     * @returns Its translator.
     */
    getTranslations: async (namespace: Namespace) => translator(reader.locale, namespace),
  };
});
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn(async () => ({ id: 'user-id' })) }));
vi.mock('@/server/hours', () => ({ exportBundles: vi.fn() }));

/**
 * A response's text with its byte order mark, which `Response.text()` drops.
 *
 * @param response - The response.
 * @returns Its lines.
 */
async function linesOf(response: Response): Promise<string[]> {
  return new TextDecoder('utf-8', { ignoreBOM: true })
    .decode(await response.arrayBuffer())
    .split('\r\n');
}

beforeEach(() => {
  reader.locale = 'en-US';
  vi.mocked(exportBundles).mockReset();
});

describe('GET /admin/reports/hours/bundles', () => {
  it('serves every bundle as a CSV file', async () => {
    vi.mocked(exportBundles).mockResolvedValue({
      today: '2026-12-09',
      rows: [
        {
          company: { name: 'Adiutor Tests', slug: 'adiutor-tests' },
          minutes: 600,
          startsOn: '2026-11-01',
          endsOn: null,
          reference: '+ORD-1',
          note: 'Bought with the move.',
          removed: false,
          state: 'current',
          used: 90,
          left: 510,
          expired: 0,
        },
        {
          company: { name: 'Adiutor Tests', slug: 'adiutor-tests' },
          minutes: 6000,
          startsOn: '2026-10-01',
          endsOn: '2026-10-31',
          reference: null,
          note: null,
          removed: true,
          state: null,
          used: null,
          left: null,
          expired: null,
        },
      ],
    });

    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Disposition')).toContain(
      'filename="bundles-2026-12-09.csv"',
    );
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await linesOf(response)).toEqual([
      '﻿"Company","Company URL name","Minutes bought","First day","Last day","Reference","Note","State","Minutes used","Minutes left","Minutes expired","Removed"',
      '"Adiutor Tests","adiutor-tests",600,"2026-11-01",,"\'+ORD-1","Bought with the move.","Current",90,510,0,"No"',
      '"Adiutor Tests","adiutor-tests",6000,"2026-10-01","2026-10-31",,,,,,,"Yes"',
      '',
    ]);
  });

  it('separates the cells by a semicolon for a Dutch reader, in Dutch', async () => {
    reader.locale = 'nl-NL';
    vi.mocked(exportBundles).mockResolvedValue({
      today: '2026-12-09',
      rows: [
        {
          company: { name: 'Adiutor Tests', slug: 'adiutor-tests' },
          minutes: 600,
          startsOn: '2026-11-01',
          endsOn: null,
          reference: 'ORD-1; =1+1',
          note: null,
          removed: false,
          state: 'current',
          used: 90,
          left: 510,
          expired: 0,
        },
      ],
    });

    const lines = await linesOf(await GET());

    expect(lines[0]?.startsWith('\uFEFF"Bedrijf";')).toBe(true);
    expect(lines[1]).toBe(
      `"Adiutor Tests";"adiutor-tests";600;"2026-11-01";;"ORD-1;' =1+1";;"Loopt";90;510;0;"Nee"`,
    );
  });

  it('is not found while logging time is off', async () => {
    vi.mocked(exportBundles).mockRejectedValue(notFoundError());

    const response = await GET();

    expect(response.status).toBe(404);
  });
});
