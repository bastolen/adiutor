/**
 * @file The names shared by signing out and the sign-in page for clearing
 * the browser's cache in the background (decision 0087): the sign-out marks
 * its tab, and the sign-in page it loads asks the route to clear the cache,
 * whose answer the browser holds until it has.
 */

/** The route whose answer asks the browser to drop its cache (`Clear-Site-Data: "cache"`). */
export const CLEAR_CACHE_PATH = '/api/browser/clear-cache';

/**
 * The `sessionStorage` key a sign-out sets in its tab, so the sign-in page it
 * loads clears the cache once. It holds no personal data: only that the tab
 * signed out.
 */
export const CLEAR_CACHE_FLAG = 'adiutor.clear-cache';
