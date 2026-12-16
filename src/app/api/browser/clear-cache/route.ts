/**
 * @file Clears the browser's cache of Adiutor at `/api/browser/clear-cache`
 * (decision 0087, amending 0054): its answer asks the browser to drop what it
 * kept (`Clear-Site-Data: "cache"`), such as the attached files it checks with
 * the server before each use, so the next person on a shared computer finds
 * none of them. The sign-in page sends it after a sign-out
 * (`ClearCacheAfterSignOut`), in the background: Chrome holds the answer
 * until its cache is cleared, which with a large cache takes long, so the
 * sign-out's own answer no longer carries the header. It's public
 * (`PUBLIC_PATHS` in `src/proxy.ts`), since its caller has just signed out,
 * reads no session and stores nothing; only a page of this site may send it
 * (`isOwnPageFetch`), so another site can't empty the cache. Only the cache:
 * the cookies are cleared at sign-out one by one, so the "Last used" sign-in
 * method and the language stay. Firefox ignores the header for now.
 */
import isOwnPageFetch from '@/lib/request/own-page-fetch';

/**
 * Answers with `Clear-Site-Data: "cache"` for a page of this site, and a 403
 * for anything else. Neither answer is kept.
 *
 * @param request - The request.
 * @returns An empty answer.
 */
export function POST(request: Request): Response {
  if (!isOwnPageFetch(request.headers)) {
    return new Response(null, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  return new Response(null, {
    status: 204,
    headers: { 'Clear-Site-Data': '"cache"', 'Cache-Control': 'no-store' },
  });
}
