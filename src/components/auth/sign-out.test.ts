/**
 * @file Tests for signing out from the browser: the sign-in page loads afresh
 * in every tab only once the session ended, and the tab is marked so that
 * page clears the cache (decision 0087); a refused or failed sign-out does
 * neither.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import loadFresh from '@/components/ui/load-fresh';
import { CLEAR_CACHE_FLAG } from '@/lib/sign-in/clear-cache';
import loadAuthClient from '@/lib/sign-in/load-auth-client';

import signOutAndLeave from './sign-out';

vi.mock('@/components/ui/load-fresh', () => ({ default: vi.fn() }));
vi.mock('@/lib/sign-in/load-auth-client', () => ({ default: vi.fn() }));

/**
 * Makes the auth client's sign-out answer as given.
 *
 * @param signOut - Its sign-out.
 */
function clientSigningOut(signOut: () => Promise<{ error: unknown }>): void {
  vi.mocked(loadAuthClient).mockResolvedValue({ signOut } as unknown as Awaited<
    ReturnType<typeof loadAuthClient>
  >);
}

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('signOutAndLeave', () => {
  it('marks the tab, then loads the sign-in page in every tab, once the session ended', async () => {
    clientSigningOut(async () => ({ error: null }));

    await expect(signOutAndLeave()).resolves.toBe(true);

    expect(window.sessionStorage.getItem(CLEAR_CACHE_FLAG)).toBe('1');
    expect(loadFresh).toHaveBeenCalledExactlyOnceWith('/auth', { everyTab: true });
  });

  it('does neither when the server refuses, or the request never gets there', async () => {
    clientSigningOut(async () => ({ error: { status: 500 } }));
    await expect(signOutAndLeave()).resolves.toBe(false);
    clientSigningOut(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(signOutAndLeave()).resolves.toBe(false);

    expect(window.sessionStorage.getItem(CLEAR_CACHE_FLAG)).toBeNull();
    expect(loadFresh).not.toHaveBeenCalled();
  });
});
