/**
 * @file Tests for the route of the hours report's file of time: the CSV in
 * the reader's language, named after its period, kept by no cache, text a
 * spreadsheet would read as a formula made safe, and "not found" for a
 * refused reader.
 */
import type { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Locale } from '@/lib/i18n/locales';
import type { Namespace } from '@/lib/i18n/translator';
import { getActor } from '@/server/authz';
import { forbiddenError } from '@/server/errors';
import { exportTime } from '@/server/hours';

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
vi.mock('@/server/hours', () => ({ exportTime: vi.fn() }));

/**
 * A request for the file.
 *
 * @param search - Its query string.
 * @returns The request.
 */
function requestFor(search = ''): NextRequest {
  return {
    nextUrl: new URL(`https://adiutor.test/admin/reports/hours/time${search}`),
  } as NextRequest;
}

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
  vi.mocked(exportTime).mockReset();
});

describe('GET /admin/reports/hours/time', () => {
  it('serves the time of a month as a CSV file', async () => {
    vi.mocked(exportTime).mockResolvedValue({
      prefix: 'AD',
      period: { month: '2026-11', from: '2026-11-01', until: '2026-12-01' },
      rows: [
        {
          day: '2026-11-10',
          company: { name: 'Adiutor Tests', slug: 'adiutor-tests' },
          requestNumber: 3,
          requestTitle: 'The printer is broken',
          type: 'Bug',
          worker: 'Sam Support',
          typedMinutes: 20,
          minutes: 30,
          counts: true,
          seen: true,
          description: '=HYPERLINK("adiutor.test")',
          ofDeletedCompany: false,
        },
        {
          day: '2026-11-12',
          company: null,
          requestNumber: 4,
          requestTitle: 'Renew the certificate',
          type: null,
          worker: null,
          typedMinutes: 45,
          minutes: 45,
          counts: false,
          seen: false,
          description: 'Renewed it.',
          ofDeletedCompany: false,
        },
        {
          day: '2026-11-13',
          company: { name: 'Adiutor Tests', slug: 'adiutor-tests' },
          requestNumber: null,
          requestTitle: null,
          type: null,
          worker: 'Sam Support',
          typedMinutes: 30,
          minutes: 30,
          counts: true,
          seen: true,
          description: '',
          ofDeletedCompany: false,
        },
        {
          day: '2026-11-14',
          company: null,
          requestNumber: null,
          requestTitle: null,
          type: null,
          worker: 'Sam Support',
          typedMinutes: 15,
          minutes: 15,
          counts: true,
          seen: false,
          description: '',
          ofDeletedCompany: true,
        },
      ],
    });

    const response = await GET(requestFor('?month=2026-11'));

    expect(vi.mocked(exportTime).mock.calls[0]?.[2]).toEqual({ month: '2026-11' });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('Content-Disposition')).toContain('filename="time-2026-11.csv"');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await linesOf(response)).toEqual([
      '﻿"Day","Company","Company URL name","Request","Title","Type","Worked by","Minutes typed","Minutes","Counts","Seen by the company","What was done"',
      '"2026-11-10","Adiutor Tests","adiutor-tests","AD-3","The printer is broken","Bug","Sam Support",20,30,"Yes","Yes","\'=HYPERLINK(""adiutor.test"")"',
      '"2026-11-12",,,"AD-4","Renew the certificate",,,45,45,"No","No","Renewed it."',
      // Time on a request deleted for good (decision 0099).
      '"2026-11-13","Adiutor Tests","adiutor-tests",,"A deleted request",,"Sam Support",30,30,"Yes","Yes",""',
      // Time on a request of a company deleted for good (decision 0104).
      '"2026-11-14","A deleted company",,,"A deleted request",,"Sam Support",15,15,"Yes","No",""',
      '',
    ]);
  });

  it('names the file after the 12 months without a month', async () => {
    vi.mocked(exportTime).mockResolvedValue({
      prefix: 'AD',
      period: { month: null, from: '2026-01-01', until: '2027-01-01' },
      rows: [],
    });

    const response = await GET(requestFor());

    expect(vi.mocked(exportTime).mock.calls[0]?.[2]).toEqual({ month: null });
    expect(response.headers.get('Content-Disposition')).toContain(
      'filename="time-2026-01_2026-12.csv"',
    );
    expect(await linesOf(response)).toHaveLength(2);
  });

  it('is not found for a reader the file is not for', async () => {
    vi.mocked(exportTime).mockRejectedValue(forbiddenError());

    const response = await GET(requestFor());

    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(getActor).toHaveBeenCalled();
  });

  it('throws any other error again', async () => {
    vi.mocked(exportTime).mockRejectedValue(new Error('The database is down.'));

    await expect(GET(requestFor())).rejects.toThrow('The database is down.');
  });
});
