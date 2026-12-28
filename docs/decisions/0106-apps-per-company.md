# 0106. Apps for one company or only the staff

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

Only staff Admins register apps for OAuth ([decision 0086](0086-oauth-for-registered-apps.md)), and
anyone with an account may connect any of them. Such an app acts as its person everywhere: at every
company they're at, and with their staff role. A company that wants to connect its own tool has to
ask the staff, and the tool could then be connected by people it was never meant for.

## Decision

- **An app says whom it's for** (`oauth_app.audience`): `everyone` (every app from before this
  decision), only the `staff`, or the people at one `company` (`company_id`). Staff Admins choose
  between the first two for the staff's own apps. A company's app stays its company's. One rule,
  `isAppFor` in `src/lib/oauth/`, decides whether an app is for someone, and being on the staff
  doesn't put anyone at a company.
- **A company's Admins manage its apps** (`company:apps`), and staff Admins do too, as they do
  everything else at a company. Decision 0086's rules hold for them: a second step from the last 15
  minutes to add, change or renew, never while signed in as someone, and an audit event, which names
  the company. A company has at most 10 apps, which don't count toward the staff's 50.
- **Everyone at the company may connect its apps,** whatever their role, and an app never does more
  than its person may there.
- **A company's app acts as its person at that company alone.** `actorForApp` gives the API an actor
  without their staff role and their other companies, marked `onlyCompany`, so a right that's read
  again inside a change (`assertStillManages`) is narrowed the same way. Every service of the API
  decides from that actor, so none of them has to know about apps. One right would grow by leaving
  the staff role out: the staff never answer a solution they sent. The actor says that its person
  works on requests as staff (`worksOnRequestsAsStaff`), and the answer is refused as on the page.
- **The rule is checked every time:** on the consent page, when allowing, at each token and at each
  call. Someone an app isn't for gets the answer an unknown app gives. Leaving the company or the
  staff also ends the connections for good, so coming back doesn't bring them back.
- **While a company is deactivated, its apps wait.** Calls are refused and a refresh answers
  `temporarily_unavailable`, which leaves the refresh token unused, so everything goes on once the
  company is active again, unless the connection ended meanwhile by its own rules. Deleting a company
  deletes its apps and their connections.
- **The people connected to a company's app show by name only** to its Admins, who may disconnect
  them. The person is emailed that an Admin of their company did it.

## Consequences

- A person at two companies who wants one tool for both connects two apps, or one the staff
  registered for everyone.
- A company's Admin decides where their colleagues' access goes, for their own company. The consent
  page and the email about a new connection tell each person, and each may refuse or disconnect.
- A new service for the API has to take its rights from the actor it's given, never from the person's
  rows, or a company's app would reach past its company. `company-app.int.test.ts` calls every route
  that names a request with such a token.

## Alternatives considered

- **Leaving the token as wide as its person and only limiting who may connect:** simpler, but an app
  one company's Admin made would then read another company's requests, or the staff's.
- **A list of companies per app:** nobody asked for it, and with it no single company's Admins could
  be the ones who manage the app.
- **Ending the connections when a company is deactivated:** cleaner at that moment, but everyone would
  have to connect again after a deactivation that's often short.
