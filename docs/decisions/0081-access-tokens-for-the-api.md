# 0081. Access tokens for the API

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

People want their own tools to read what's in Adiutor: a script that lists the requests still open,
a dashboard of a company's reserved hours, an assistant that summarises a request's thread. The app
has only sessions, which belong to a browser and need a second step and a cookie. Webhooks
([decision 0046](0046-webhooks.md)) tell other tools what happens, but can't be asked anything.

OAuth would let an app ask a person for consent, but no app needs that yet, and the installed Better
Auth has no OAuth server. A token a person makes themselves is enough for their own tools, as long as
it can never do more than they can, and can be given out by OAuth later without changing the API.

## Decision

- **Personal access tokens,** made by a person on their account page and used as
  `Authorization: Bearer ad_…`. Each has a name, scopes (`read`, and `write` for changing, which
  comes later) and an expiry of 30, 90 or 365 days; there are no tokens without an end. The token
  is shown once; only its SHA-256 hash is stored (it's 32 random bytes, so a slow hash adds
  nothing), with its first characters to tell tokens apart and when it was last used.
- **A setting, `api.enabled`, off by default,** that staff Admins turn on. While it's on, every
  active user may make tokens; while it's off, every token is refused and none can be made, but
  none is deleted.
- **A token acts as its owner, as they are now.** Each call loads the owner's roles afresh
  (`loadActor`) and the services check their permissions as for a page, so a token never does more
  than its owner may, and a role they lose is lost for the token too. A deactivated owner, or one
  whose role requires MFA they no longer have, is refused. What a reader may not see is left out in
  the services, as on the pages: a company user's token never reads a priority, a tag, a note or
  anything else meant for the staff.
- **Making a token is a lasting way in,** like a new sign-in method: it needs the second step from
  the last 15 minutes, is refused while signed in as someone (decision 0017), is rate-limited,
  recorded in the audit log and told to the owner by a security notice. The owner revokes a token
  at any time; staff Admins see and revoke a user's tokens on the user's page, and the owner is told.
  A revoked token keeps its row.
- **Some account changes end tokens for good.** Deactivating an account, by a staff Admin or by its
  owner, revokes every token of it, so reactivating it brings none back. A token keeps how the
  session that made it passed its second step, and a promotion to a role that requires MFA revokes
  the tokens whose second step doesn't count for that role, as it ends such sessions. Signing out
  everywhere and resetting someone's MFA end sessions only: the owner revokes tokens on their card.
- **The API is `/api/v1`, JSON only, and reads no cookie.** A browser's session never counts there,
  so no other site can use it; the proxy lets the path through and each route checks the token
  itself. Calls are rate-limited per token and per owner across their tokens, and calls without a
  token that counts per IP address. Errors are RFC 9457 problem details in English with a
  stable `code`; lists are paged with `page` and `pageSize`. A request is described as webhooks
  describe it: machine values, people by name only, texts in Markdown with mentions as "@" and the
  name. An OpenAPI description is built from the same schemas the answers are checked against, and
  is not found while the API is off. A page's links are built on Adiutor's own address with the
  parameters the API knows, never from the host a call came in on.
- **The first version reads:** the requests (with the list's filters), one request and its history,
  the request types, the companies, the time on a request and a company's reserved hours. Files,
  and every change, come later.

## Consequences

- People can connect their own tools without sharing a password or a session.
- OAuth can later give out the same tokens, for an app the person approves, without changing the
  endpoints or the rules above.
- A leaked token can do what its owner can, until it expires or is revoked; the `ad_` prefix lets
  secret scanners find one that was pushed by mistake.
