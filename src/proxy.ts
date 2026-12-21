/**
 * @file Proxy (formerly middleware): every page requires a signed-in user,
 * except the public ones in `PUBLIC_PATHS` and `PUBLIC_PAGES` (sign-in, invitations, invite links,
 * first-run setup, the links in emails that answer a solution or raise a held
 * mail, the brand's images, the health check and the jobs' tick).
 *
 * Signed-out visitors are sent to the sign-in page (API routes get a 401).
 * This only checks that a session cookie exists, which is fast but not secure
 * on its own: pages and server actions still verify the session on the server
 * through `src/server/authz.ts`.
 *
 * New pages are protected automatically. Add a path here only if it must be
 * reachable without signing in.
 *
 * It also sets the Content Security Policy, with a fresh nonce per request
 * (`src/lib/request/csp.ts`), on every response it handles.
 * @see https://nextjs.org/docs/app/api-reference/file-conventions/proxy
 */
import { getSessionCookie } from 'better-auth/cookies';
import { type NextRequest, NextResponse } from 'next/server';

import { contentSecurityPolicy, createNonce, filePolicyFor, NONCE_HEADER } from '@/lib/request/csp';
import PATHNAME_HEADER from '@/lib/request/pathname-header';

/**
 * Path prefixes reachable without signing in. `/api/health` is for load
 * balancers and monitors, and says only whether the app is up. `/api/jobs`
 * is the background jobs' tick, for a cron service: it checks its own secret
 * (`answerTickRequest`), since the proxy is never the security check.
 * `/answer` holds the links in an email that answer a proposed solution
 * (decision 0033): each works only with its secret token, for its person.
 * `/mail` holds the links in an email that raise a mail someone sent to the
 * support address as a request (decision 0075): likewise, each works only
 * with its secret token, for its person, and only its button changes
 * anything. `/branding` serves the logo and the icon made from the brand
 * (decision 0052), which the sign-in pages show and mail clients fetch.
 * `/api/v1` is the API for people's own tools (decision 0081): it reads no
 * cookie, and each route checks the access token it's sent itself.
 * `/api/oauth` holds the token and revocation endpoints registered apps call
 * (decision 0086), which check the app and its code or token themselves, and
 * `/.well-known/oauth-authorization-server` describes them. The consent page,
 * `/oauth/authorize`, isn't public: a signed-out person signs in first.
 * `/api/browser` holds the request the sign-in page sends after a sign-out to
 * clear the browser's cache (decision 0087): it reads no session, changes
 * nothing on the server and answers only this site's pages.
 */
const PUBLIC_PATHS = [
  '/answer',
  '/auth',
  '/branding',
  '/invite',
  '/join',
  '/mail',
  '/sign-in-error',
  '/api/auth',
  '/api/browser',
  '/api/health',
  '/api/jobs',
  '/api/oauth',
  '/api/v1',
  '/.well-known/oauth-authorization-server',
] as const;

/**
 * Paths reachable without signing in on their own, not with what's below
 * them: `/setup` makes the first Admin's account, and the guided setup's
 * other steps are for that Admin (decision 0097), who comes back to the step
 * they were on after signing in.
 */
const PUBLIC_PAGES: readonly string[] = ['/setup'];

/**
 * Checks whether a path is public: one of {@link PUBLIC_PATHS} or below it,
 * or one of {@link PUBLIC_PAGES}.
 *
 * @param pathname - The request path.
 * @returns Whether it can be visited signed out.
 */
export function isPublicPath(pathname: string): boolean {
  return (
    PUBLIC_PAGES.includes(pathname) ||
    PUBLIC_PATHS.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
  );
}

/**
 * Lets public paths and signed-in visitors through; sends everyone else to
 * sign in, remembering the page so they return to it afterwards.
 *
 * @param request - The incoming request.
 * @returns A pass-through, a redirect to sign-in, or a 401 for API routes.
 */
export default function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const nonce = createNonce();
  // A file (an attachment, a brand image) gets a fixed policy: Next.js puts the proxy's headers
  // over a route's own, so the route can't set it itself.
  const policy = filePolicyFor(pathname) ?? contentSecurityPolicy(nonce);
  /**
   * Adds the policy to a response.
   *
   * @returns The same response.
   */
  const withPolicy = (response: NextResponse) => {
    response.headers.set('Content-Security-Policy', policy);
    return response;
  };

  if (isPublicPath(pathname) || getSessionCookie(request)) {
    const requestHeaders = new Headers(request.headers);
    // Pages can't read their own URL on the server; pass it on, so the MFA
    // step-up can send the user back where they were.
    requestHeaders.set(PATHNAME_HEADER, `${pathname}${search}`);
    // Next.js reads the nonce from the policy in the request; the root layout from NONCE_HEADER.
    requestHeaders.set('Content-Security-Policy', policy);
    requestHeaders.set(NONCE_HEADER, nonce);
    return withPolicy(NextResponse.next({ request: { headers: requestHeaders } }));
  }

  if (pathname.startsWith('/api/')) {
    return withPolicy(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }));
  }

  const signInUrl = new URL('/auth', request.url);
  if (pathname !== '/') {
    signInUrl.searchParams.set('callbackURL', `${pathname}${search}`);
  }
  return withPolicy(NextResponse.redirect(signInUrl));
}

/**
 * Runs on every request except Next.js's own files, the static files in
 * `public/brand/` and `/favicon.ico` (those get a fixed policy from
 * `next.config.ts`; `/favicon.ico` is rewritten to the brand's icon), and
 * the attachments' upload, `/api/attachments` exactly. The icon must answer
 * a signed-out visitor, and a tool that asks for `/favicon.ico` without
 * reading the page, with the icon and not with the way to sign in. The upload is left alone because the
 * proxy holds every request's body in memory (up to 10 MB, cutting a longer
 * one short without a word), whoever sends it; its route checks the session
 * and where the request came from itself, and reads its body up to the
 * largest file (decision 0044). Paths aren't skipped by their extension: a
 * page URL like `/companies/x.png` still renders the app and must get the
 * policy.
 */
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico|brand/|api/attachments$).*)'],
};
