# 0086. OAuth for registered apps

- **Status:** Accepted; a company's Admins register apps for their company too since [0106](0106-apps-per-company.md)
- **Date:** 2026-12-16

## Context

The API ([decision 0081](0081-access-tokens-for-the-api.md)) works with a token a person makes and
pastes into their own tool. An app that many people use (an integration a company runs, a desktop
or command-line tool the staff hand out) can't ask each of them to do that: it should send them to
Adiutor, where they approve it, and get a token for them. Decision 0081 promised that OAuth would
hand out the same tokens without changing the API or its rules.

## Decision

- **Adiutor is an OAuth 2.1 authorization server for apps a staff Admin registers** on Settings ›
  Integrations (`staff:manage`): no app registers itself. An app is confidential (it keeps a secret
  on its server) or public (a native or command-line app, on a loopback or app-scheme redirect,
  without a secret). Redirect addresses match exactly as registered.
- **Only the authorization code grant, with PKCE (S256) for every app,** and refresh tokens. The
  person approves on `/oauth/authorize`, which says what the app may do (`read`, or `read` and
  `write`, within what the staff allowed it) and where it will send them back. Approving is a lasting
  way in, like making a token: it needs the second step from the last 15 minutes, is refused while
  signed in as someone (decision 0017), is rate-limited, audited and told to the person.
- **An app's access tokens are the API's own tokens:** `ad_` rows in `api_token` tied to the
  connection, lasting an hour, checked by `callerOf` like any other. So an app never does more than
  its person may now, and the setting `api.enabled`, the scopes, the rate limits and the rules that
  end tokens with the account (deactivation, a promotion to a role that requires MFA) hold for it.
- **A connection lasts as long as its person chose,** 30, 90 or 365 days or without a fixed end,
  and always ends after 90 days without use. Its refresh token changes with every use; one used
  again ends the connection, since it was copied. The person disconnects an app on their Security
  page, staff Admins on the user's page, and removing an app disconnects everyone.
- **No CORS:** the token endpoint and the API answer apps, not web pages, so an app that runs only
  in a browser needs a server of its own.

The flow, the endpoints and the tables are in [the API page](../api.md#apps-oauth).

## Consequences

- A connection without a fixed end is the one way in without an end date. It still ends unused, with
  the account's rules, or when the person or the staff end it; its tokens last an hour.
- Adiutor keeps a small OAuth server of its own (`src/server/oauth/`), so its rules (exact
  redirects, single-use codes, PKCE, rotation) are ours to keep right and tested.
- A browser-only app, and apps that register themselves (as AI assistants' connectors do), need a
  decision of their own.

## Alternatives considered

- **Better Auth's OAuth provider plugin:** it handles the protocol, but issues tokens of its own in
  tables of its own, which `callerOf`, the MFA rules, signing in as someone and the account's rules
  would each have to learn.
- **Connections without an end and no choice:** simpler, but against decision 0081's rule that a
  way in ends; the person picks instead, and 90 days without use always ends it.
