# 0085. The prefix in a request's address

- **Status:** Accepted
- **Date:** 2026-12-14

## Context

[Decision 0019](0019-requests-one-series-plain-text-and-a-history.md) made the prefix display only:
request AD-142 was at `/requests/142`, and `/requests/AD-142` redirected there. People quote a
request as AD-142, and in an address bar, a chat message or a webhook's link the bare number says
nothing about what it is.

## Decision

How it works is in [Requests](../requests.md#numbers). The choices behind it:

- **A request's page is at its number as people see it,** `/requests/AD-142`, and every link
  Adiutor makes goes there. This replaces "addresses use the number" of 0019; its one series and its
  search, which ignores the prefix, stand.
- **The number alone still works.** `/requests/142` was the address until now, so links already
  sent have it: it redirects, with what the link asks of the page (the entry it points at, the stars
  of a rating).
- **Only the current prefix counts.** An address with an earlier prefix gives the 404 page, like any
  other prefix.

## Consequences

- Changing the prefix breaks the links that hold the old one: in webhook messages, in people's
  bookmarks and in the few emails that link to the page without signing anyone in. The links that
  sign their reader in find the request by their token, so they keep working. The guide says so
  where it explains the prefix.
- A request's page that is open while the prefix changes has the old address: what its reader sends
  is saved, but the page then turns into the 404 page. An Admin changes the prefix rarely, best
  before people use Adiutor.
- A request's ID in the address (`/requests/<ID>`), which happened to open its page though nothing
  links there, gives the 404 page too.
- A link to a request needs the prefix, which `requestPath` takes as part of the formatted number.
- The API's own addresses (`/api/v1/requests/{ref}`) stay as they are: they take the number with or
  without the prefix, or the ID.

## Alternatives considered

- **Accepting earlier prefixes too:** no link would ever break, since the numbers are one series,
  but any prefix would have to work, or every earlier one be kept.
- **Keeping the number alone:** no link depends on a setting, but an address doesn't say what it's
  for.
