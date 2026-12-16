/**
 * @file Tests for the route that clears the browser's cache after a sign-out
 * (decision 0087): a page of this site gets `Clear-Site-Data: "cache"`,
 * anything else a 403, and neither answer is kept.
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest';

import { POST } from './route';

vi.mock('@/lib/env', () => ({ appUrl: 'https://adiutor.test' }));

/**
 * Sends the route a request with the given headers.
 *
 * @param headers - The request's headers.
 * @returns The answer.
 */
function send(headers: Record<string, string>): Response {
  return POST(
    new Request('https://adiutor.test/api/browser/clear-cache', { method: 'POST', headers }),
  );
}

describe('POST /api/browser/clear-cache', () => {
  it('asks the browser to drop its cache for a page of this site', () => {
    for (const headers of [
      { 'sec-fetch-site': 'same-origin' } as Record<string, string>,
      { origin: 'https://adiutor.test' },
    ]) {
      const answer = send(headers);
      expect(answer.status).toBe(204);
      expect(answer.headers.get('clear-site-data')).toBe('"cache"');
      expect(answer.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('refuses another site, and a request that says nothing of where it comes from', () => {
    for (const headers of [
      { 'sec-fetch-site': 'cross-site' } as Record<string, string>,
      { 'sec-fetch-site': 'same-site' },
      { origin: 'https://elsewhere.adiutor.test' },
      {},
    ]) {
      const answer = send(headers);
      expect(answer.status).toBe(403);
      expect(answer.headers.get('clear-site-data')).toBeNull();
      expect(answer.headers.get('cache-control')).toBe('no-store');
    }
  });
});
