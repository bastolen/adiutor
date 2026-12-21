/**
 * @file Whether the setup was opened at another address than the server's
 * own. Only the browser can tell: behind a proxy the server may see its own
 * address either way.
 */
'use client';

import { useSyncExternalStore } from 'react';

import { noSubscription } from '@/lib/in-browser';

/**
 * The address the page was opened at, when that isn't the server's.
 *
 * @param origin - The address the server is set to, e.g. `https://support.adiutor.dev`.
 * @returns The page's own, or `null` when it's the same, and until the page has hydrated.
 */
export default function useOtherAddress(origin: string): string | null {
  const opened = useSyncExternalStore(
    noSubscription,
    () => window.location.origin,
    () => origin,
  );
  return opened === origin ? null : opened;
}
