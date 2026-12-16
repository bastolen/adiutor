/**
 * @file Clears the browser's cache once a sign-out has loaded the sign-in
 * page (decision 0087): the sign-out marks its tab ({@link markCacheToClear}),
 * and this, in the sign-in pages' layout, sends the request whose answer asks
 * the browser to drop its cache, without waiting for it. The browser holds
 * only that request while it clears, so the sign-in page is already there.
 */
'use client';

import { useEffect } from 'react';

import { CLEAR_CACHE_FLAG, CLEAR_CACHE_PATH } from '@/lib/sign-in/clear-cache';

/**
 * Marks this tab as signed out, so the sign-in page it loads next clears the
 * cache. A browser that keeps no `sessionStorage` (it's turned off) clears
 * nothing, as Firefox does.
 */
export function markCacheToClear(): void {
  try {
    window.sessionStorage.setItem(CLEAR_CACHE_FLAG, '1');
  } catch {
    // Storage is off: the cache stays, and each file in it is still checked with the server.
  }
}

/**
 * Takes the mark {@link markCacheToClear} left, so it's used once.
 *
 * @returns Whether the tab had signed out.
 */
function takeCacheToClear(): boolean {
  try {
    const marked = window.sessionStorage.getItem(CLEAR_CACHE_FLAG) !== null;
    window.sessionStorage.removeItem(CLEAR_CACHE_FLAG);
    return marked;
  } catch {
    return false;
  }
}

/**
 * Sends the request that clears the cache, once, when this tab just signed
 * out. It shows nothing, and a request that fails changes nothing: clearing
 * is a best effort.
 */
export default function ClearCacheAfterSignOut(): null {
  useEffect(() => {
    if (!takeCacheToClear()) {
      return;
    }
    fetch(CLEAR_CACHE_PATH, { method: 'POST', keepalive: true }).catch(() => undefined);
  }, []);
  return null;
}
