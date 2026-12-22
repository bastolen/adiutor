/**
 * @file Tests for the download of a part of a company's copy: the ZIP as a
 * download no cache keeps, each refusal's way back to the Data tab, the
 * step-up page without a recent confirmation, an address that can't lead
 * elsewhere, and a `HEAD` that never makes a download. The checks themselves
 * are the service's (`download.int.test.ts`).
 */
import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { openCompanyCopy } from '@/server/company-copy';
import { ServiceError } from '@/server/errors';
import { StorageError } from '@/server/storage';

import { GET, HEAD } from './route';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn(async () => ({ id: 'admin-1' })) }));
vi.mock('@/server/company-copy', () => ({ openCompanyCopy: vi.fn() }));

/** The Data tab the copy is on. */
const DATA_TAB = '/companies/adiutor-tests/data';

/**
 * Asks for part 2 of a copy.
 *
 * @param companyId - The company in the address.
 * @returns The answer.
 */
function get(companyId = 'adiutor-tests'): Promise<Response> {
  const request = { signal: new AbortController().signal } as NextRequest;
  return GET(request, { params: Promise.resolve({ companyId, copyId: 'copy-1', part: '2' }) });
}

beforeEach(() => {
  vi.mocked(openCompanyCopy).mockReset();
  vi.mocked(redirect)
    .mockReset()
    .mockImplementation((url) => {
      throw new Error(`redirected to ${url}`);
    });
});

describe('GET a part of a copy', () => {
  it('sends the ZIP as a download that no cache keeps', async () => {
    const stream = vi.fn(
      () =>
        new ReadableStream<Uint8Array<ArrayBuffer>>({
          /**
           * Sends the whole ZIP at once.
           *
           * @param controller - The stream's controller.
           */
          start(controller) {
            controller.enqueue(new TextEncoder().encode('zip'));
            controller.close();
          },
        }),
    );
    vi.mocked(openCompanyCopy).mockResolvedValue({ filename: 'adiutor-tests.zip', stream });

    const response = await get();

    expect(vi.mocked(openCompanyCopy).mock.calls[0]?.[2]).toEqual({
      company: 'adiutor-tests',
      copy: 'copy-1',
      part: '2',
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/zip');
    expect(response.headers.get('Content-Disposition')).toContain('attachment');
    expect(response.headers.get('Content-Disposition')).toContain('adiutor-tests.zip');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.text()).toBe('zip');
  });

  it.each([
    ['gone', new ServiceError('not_found', 'errors.notFound')],
    ['gone', new ServiceError('forbidden', 'errors.forbidden')],
    ['signedInAs', new ServiceError('signed_in_as', 'errors.forbidden')],
    ['tooMany', new ServiceError('rate_limited', 'errors.forbidden')],
    ['storage', new StorageError('unreachable')],
  ])('goes back to the tab, which says why: %s (%s)', async (reason, error) => {
    vi.mocked(openCompanyCopy).mockRejectedValue(error);
    await expect(get()).rejects.toThrow(`redirected to ${DATA_TAB}?refused=${reason}`);
  });

  it('asks to confirm it’s them first, and comes back to the card', async () => {
    vi.mocked(openCompanyCopy).mockRejectedValue(
      new ServiceError('confirmation_required', 'errors.forbidden'),
    );
    await expect(get()).rejects.toThrow(
      `redirected to /auth/verify?callbackURL=${encodeURIComponent(`${DATA_TAB}#company-copies`)}&for=change`,
    );
  });

  it('never leaves Adiutor, whatever the address names as the company', async () => {
    vi.mocked(openCompanyCopy).mockRejectedValue(new ServiceError('not_found', 'errors.notFound'));
    await expect(get('/adiutor.test/..')).rejects.toThrow(
      'redirected to /companies/%2Fadiutor.test%2F../data?refused=gone',
    );
  });

  it('throws any other error again', async () => {
    vi.mocked(openCompanyCopy).mockRejectedValue(new Error('The database is down.'));
    await expect(get()).rejects.toThrow('The database is down.');
  });
});

describe('HEAD', () => {
  it('is refused without making a download', () => {
    expect(HEAD().status).toBe(405);
    expect(openCompanyCopy).not.toHaveBeenCalled();
  });
});
