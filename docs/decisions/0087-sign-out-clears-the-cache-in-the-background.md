# 0087. Signing out clears the cache in the background

- **Status:** Accepted
- **Date:** 2026-12-16

## Context

[Decision 0054](0054-browsers-keep-attachments-and-revalidate.md) lets browsers keep attached files,
and has signing out ask the browser to drop its cache, so the next person on a shared computer finds
none of them: the sign-out's answer carried `Clear-Site-Data: "cache"`.

Chrome holds an answer with that header until it has cleared the cache, which takes long when the
cache is large. The session had ended on the server within milliseconds, but the page waited for
the answer before it loaded the sign-in page, so clicking **Sign out** seemed to do nothing until
a reload.

## Decision

How it works is in [Authentication](../authentication.md#signing-out). The choices behind it:

- **The sign-out's answer no longer asks the browser to clear anything** but its cookies, which are
  cleared one by one as before. The page moves on to the sign-in page as soon as the session ends.
- **The sign-in page clears the cache, in the background.** Signing out marks its tab
  (`sessionStorage`, `adiutor.clear-cache`, which says only that the tab signed out), and the sign-in
  page it loads sends `POST /api/browser/clear-cache` once, without waiting for it
  (`ClearCacheAfterSignOut`). Chrome holds only that request while it clears.
- **The route is public and does nothing on the server.** It reads no session and stores nothing,
  so it's in the proxy's `PUBLIC_PATHS`; it answers only this site's pages (`isOwnPageFetch`), so
  another site can't empty the cache.

## Consequences

- Signing out is immediate in every browser.
- The cache is cleared a moment after the sign-in page shows, not before it. A tab closed in that
  moment, or a browser that keeps no `sessionStorage`, may keep its copies; as 0054 says, each copy
  is only what that person could read, and is used only once the server says so.
- Everything else in 0054 stands, Firefox's ignoring of the header included.

## Alternatives considered

- **Stop clearing the cache.** Simpler, since every copy is checked with the server before it's
  used, but a shared computer would keep the files on disk after sign-out.
- **Send the request from the signed-in page, just before it leaves.** The page is gone by the time
  the answer arrives, and whether the browser still clears the cache then isn't promised.
