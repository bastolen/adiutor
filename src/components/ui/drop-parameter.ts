/**
 * @file Takes a query parameter out of the address in the address bar,
 * without loading anything, once a page has acted on it (a toast on
 * arrival, a dialog opened on arrival), so reloading the page, coming back
 * to it or opening a copied link doesn't do it a second time.
 */

/**
 * Takes a query parameter out of the address in the address bar, without
 * loading anything: the page, its other parameters and its `#section` stay
 * as they are, and no history entry is added.
 *
 * The state is `null`, not the entry's own: Next then copies its state to
 * the entry itself and takes the new address into its router, so a later
 * refresh of the page doesn't ask for the parameter again (see "Native
 * History API" in Next's linking and navigating guide).
 *
 * @param name - The parameter, e.g. `raised`.
 */
export default function dropParameter(name: string): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(name)) {
    return;
  }
  url.searchParams.delete(name);
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}
