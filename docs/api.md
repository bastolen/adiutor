# API

People's own tools (a script, a dashboard, an assistant) read Adiutor, and with a token that may
change things also work on requests, through an HTTP API at `/api/v1`, with an access token that
acts as its owner. Why it works this way is in
[decision 0081](decisions/0081-access-tokens-for-the-api.md) and, for changes,
[decision 0082](decisions/0082-changes-through-the-api.md); apps that people connect without
copying a token get the same tokens through OAuth ([Apps (OAuth)](#apps-oauth),
[decision 0086](decisions/0086-oauth-for-registered-apps.md)). What people see of it is in the guide
(Reference › API), and a collection in `postman/` tries every endpoint in Postman
([Postman](#postman)). This page is for working on it.

## Turning it on

The API is off until a staff Admin presses **Turn on** beside **Access tokens** on Settings ›
Integrations (`api.enabled`, `src/server/api/setting.ts`, audited as `api_settings_changed`). While
it's off, no token can be made and every call is refused, but no token is deleted: turning it on
again brings back the ones that haven't expired.

## Access tokens

A token is `ad_` and 32 random bytes in base64url (`newApiToken` in `src/server/api/tokens.ts`;
the prefix lets secret scanners find a leaked one). The `api_token` table keeps only its SHA-256
hash (`hashApiToken`, unique), its first 8 characters to tell tokens apart, its name, its scopes
(`read`, and `write` for the changes below), when it expires (30, 90 or 365 days,
`API_TOKEN_LIFETIMES` in `src/lib/api-tokens.ts`), when it was last used (written at most once a
minute) and, once revoked, when and by whom. A revoked token keeps its row.

- **Making one** (`createApiToken`, from the **Access tokens** card on the Security page) is a
  lasting way in: it's refused while signed in as someone, while the API is off and until MFA the
  role requires is set up, and it needs a confirmation from the last 15 minutes
  (`needsRecentConfirmation`) or a fresh sign-in, like changing sign-in methods. It's rate-limited
  (`apiTokensPerUser`), at most 25 are in use (`MAX_API_TOKENS_PER_USER`), it's audited
  (`api_token_created`) and the owner gets a security email. The dialog's **What it may do** gives `read` (**Read**, the default) or `read` and `write`
  (**Read and write**); the lists say "Reads and writes" for the latter.
- **Revoking one** (`revokeApiToken`): the owner, without a confirmation, or a staff Admin
  (`users:manage`) from the **Access tokens** card on the user's Manage tab, in which case the owner
  gets a security email. Audited as `api_token_revoked`. A token someone can't revoke is
  `not_found`.
- **Listing:** `listOwnApiTokens` and `listUserApiTokens` (`users:manage`) give the tokens in use,
  newest first; ended ones are only in the audit log. An app's tokens (`grant_id` set, below) are
  never listed, revoked here or counted against the 25: people see the app's connection instead.

## How a call is checked

Every route is made with `apiRoute(scope, run)` (`src/app/api/v1/_lib/handler.ts`):

1. **The caller.** `callerOf` (`src/server/api/authenticate.ts`) reads `Authorization: Bearer ad_…`
   and nothing else: no cookie, so a browser's session never counts and no other site can use one
   (the API sends no CORS headers either). The token must be in use, the API on, and its owner
   active without MFA left to set up (`mustSetUpMfa`). The owner is loaded afresh
   (`loadActor`, without a session), so a role they lost is lost for the token too. Every refusal is
   the same 401 (`unauthorized`, `WWW-Authenticate: Bearer`).
2. **The scope.** A token without the route's scope gets a 403 (`insufficient_scope`).
3. **The rate limits.** `apiCallsPerToken` (120 calls a minute per token, or per connection for an
   app's tokens) and `apiCallsPerUser` (300 a minute per owner across their tokens), then a 429 (`rate_limited`) with `Retry-After`.
   A call refused in step 1 counts against `apiMissesPerIp` (60 in 15 minutes per IP address), past
   which it gets the 429 instead of the 401.
   A change (a route that needs `write`, decision 0082) also counts against `apiWritesPerToken` (30
   a minute per token, or per connection), which a token's reading doesn't share. An app's
   `Idempotency-Key`s count per connection too (`api_idempotency.grant_id`), so a change sent again
   after the app got a new token still happens once.
4. **The body,** for a change: JSON only (`Content-Type: application/json`, else a 415,
   `unsupported_media_type`), read up to 64 KiB before it's parsed (else a 413, `payload_too_large`;
   `readJsonBody` in `src/app/api/v1/_lib/body.ts`), then checked with the route's schema.
5. **The route,** which calls the same services the pages use, with the owner as the actor. They
   check permissions and leave out what the reader may not see, exactly as for a page.

`/api/v1` is in the proxy's `PUBLIC_PATHS`, since each route checks its token itself.

## Answers

- **JSON,** with `Cache-Control: no-store`. A list is a page: `data`, `page`, `pageSize`, `total`
  and `links` (`self`, `next`, `prev`), with `page` from 1 and `pageSize` 25, 50 or 100
  (`pageAsked`; anything else is a 400). The links are built by `pageLinks` on `ctx.baseUrl`, with
  only the parameters the endpoint knows, never from the host or the query a call came in with.
- **Refusals** are RFC 9457 problem details (`application/problem+json`): `type`, `title`,
  `status`, `code` and `detail`. The code is the service's (`invalid` 400, `forbidden` 403,
  `not_found` 404, `conflict` 409) or the API's own (`unauthorized`, `insufficient_scope`,
  `rate_limited`, `payload_too_large`, `unsupported_media_type`, `idempotency_key_reused`). A
  refusal of a field the route's schema checks names the field (`"minutes: …"`). The detail is the service's message in en-US, from the `errors` catalogue
  (`errors.api.*` for the API's own). Anything else that goes wrong is thrown for Next.js to record.
- **Requests** are described as webhooks describe them (`src/server/api/present.ts`): machine
  values (a status, a type's key), the request's reference and address, people by name and side
  only (`personOf`; a user ID only where the services give one, to readers with `users:view`), texts
  in Markdown with each mention as "@" and the name (`markdownOf`), custom fields by key with typed
  values (a number keeps every digit, `fieldValueJson` in `src/server/field-json.ts`, which webhooks
  share). Priorities, tags, links and the staff's details of time appear only where the services
  give them, to the staff.

## Endpoints

| Path                                    | What it reads                                                 | Service                      |
| --------------------------------------- | ------------------------------------------------------------- | ---------------------------- |
| `GET /api/v1/openapi.json` (no token)   | The OpenAPI 3.1 description                                   | `openApiDocument`            |
| `GET /api/v1/me`                        | The token's owner (name, staff role, companies) and the token | `describeCaller`             |
| `GET /api/v1/request-types`             | Every request type, archived ones too                         | `listRequestTypes`           |
| `GET /api/v1/requests`                  | A page of requests, with the list's filters and sorts         | `listRequests`               |
| `GET /api/v1/requests/{ref}`            | One request, by number (`AD-142`, `142`) or ID                | `getRequest`                 |
| `GET /api/v1/requests/{ref}/entries`    | A page of its history, oldest first                           | `getRequest` with a `window` |
| `GET /api/v1/requests/{ref}/time`       | The time logged on it, as its page shows it                   | `getRequest`                 |
| `GET /api/v1/companies`                 | Every company for the staff, otherwise the owner's own        | `listCompanies`              |
| `GET /api/v1/companies/{company}/hours` | A company's reserved hours, as its Hours tab shows them       | `getCompanyHours`            |

The history comes from `getRequest`'s `window` option: every entry the reader may see (internal
notes and other staff-only kinds only with `requests:view-internal`, logged time only while
logging time is on), oldest first, whatever view the owner saved on the request's page.

## Changes

A route that needs `write` (decision 0082) does exactly what the owner could do on the request's
page, through the same service, so every rule, email, webhook and rate limit of the page applies.
Each passes `via: 'api'` (`VIA_API` in `src/server/api/writes.ts`), stored on the request and every
entry it writes, so its history shows "via the API" and webhooks get `"via": "api"`.

| Path                                      | What it does                                         | Service               |
| ----------------------------------------- | ---------------------------------------------------- | --------------------- |
| `POST /api/v1/requests`                   | Raises a request (201, `Location`)                   | `raiseRequest`        |
| `POST /api/v1/requests/{ref}/replies`     | Replies; `solution: true` sends it as the solution   | `replyToRequest`      |
| `POST /api/v1/requests/{ref}/status`      | Changes the status; `from` refuses a stale one (409) | `changeRequestStatus` |
| `POST /api/v1/requests/{ref}/solution`    | Approves or denies a solution                        | `answerSolution`      |
| `POST /api/v1/requests/{ref}/notes`       | Adds an internal note (201, no body)                 | `addNote`             |
| `POST /api/v1/requests/{ref}/time`        | Logs time, in minutes (201)                          | `logTime`             |
| `PATCH /api/v1/requests/{ref}/time/{id}`  | Corrects time from the `version` read (409 if stale) | `changeTime`          |
| `DELETE /api/v1/requests/{ref}/time/{id}` | Removes time, `?version=` required (204)             | `removeTime`          |

- **Texts** are Markdown as typed on the page. No mention is made: `storeMentions` only takes a
  marker with a key the writer may mention, and the API gives out no keys, so an `@Name` stays text.
  No files and no raising for someone else yet.
- **A raise** must fill in required custom fields, like the page; only a raise from a mail
  (`via: 'email'`) skips them.
- **Sent again** (`withIdempotencyKey` in `handler.ts`, `src/server/api/idempotency.ts`): the
  routes made with `{ idempotent: true }` (a raise, a reply, a note, logged time) take an
  `Idempotency-Key` of 1 to 255 visible ASCII characters (else a 400). The first call claims the
  key in the change's own transaction (the service's `onStored`, a row in `api_idempotency` with
  status 0), so a refused change leaves no row and a row means the change was made; its answer is
  noted on the row once given. The same key, method, path and body (`callHash`) gets that answer
  again, as it was kept, with `Idempotent-Replayed: true`; another call a 422
  (`idempotency_key_reused`); two at once meet at the unique index and the second's change is
  rolled back with a 409. A key claimed without an answer is a 409 too: "still being made" for a
  minute (`ANSWER_GRACE_SECONDS`), then "its answer wasn't kept" (the change failed after it was
  made, e.g. reading it back, or what it quotes was deleted for good since,
  [decision 0099](decisions/0099-permanent-deletion.md)). Keys belong to a token and count for 24 hours
  (`IDEMPOTENCY_RETENTION_HOURS`): `keyState` treats an older row as gone (and deletes it), and the
  `retention` job deletes the rest. A status change, an answer, a correction or a removal takes no
  key: sent again, it changes nothing or gets a 409.

## Apps (OAuth)

An app built for many people (an integration a company uses, a desktop or command-line tool)
connects to a person's account through OAuth instead of a pasted token
([decision 0086](decisions/0086-oauth-for-registered-apps.md)). Adiutor is a small authorization
server of its own, in `src/server/oauth/` (rules the forms share in `src/lib/oauth/`), that gives out
the API's own access tokens: an app's access token is an `api_token` row with `grant_id` set, so
`callerOf`, the scopes, the rate limits and the account's rules work for it unchanged. It's an
OAuth 2.1 subset: the authorization code grant with PKCE (S256, required of every app) and the
refresh token grant, nothing else (no implicit, password or client credentials grant, no OpenID
Connect).

- **Apps** (`oauth_app`, `apps.ts`) are registered by staff Admins (`staff:manage`) on Settings ›
  Integrations, or by a company's Admins for their company alone (see [Whom an app is
  for](#whom-an-app-is-for)), never by themselves. The client ID is the row's ID. A _confidential_ app runs on a
  server and gets a client secret (`ads_` and 32 random bytes, kept as a SHA-256 hash, shown once,
  renewed with `renewAppSecret`); a _public_ app runs on a device, keeps no secret and proves itself
  with PKCE alone. Its kind is fixed once added. Redirect addresses (at most 10) are checked by
  `redirectUriProblem`: `https`, or `http` on `127.0.0.1` or `[::1]` only; a public app may also use
  a scheme of its own with a dot (`dev.adiutor.sync:/callback`). They match exactly, but a loopback
  address takes any port (RFC 8252). Narrowing an app's scopes ends the connections that held a
  scope it lost; removing an app (`removeApp`) ends them all and keeps its row. Audited as
  `oauth_app_added`, `oauth_app_changed`, `oauth_app_secret_renewed` and `oauth_app_removed`.
- **The consent page** (`/oauth/authorize`, signed in; `authorize.ts`). `checkAuthorizeRequest`
  shows a fault on the page, sending nobody anywhere, for an unknown or removed app or one that isn't for the person, a redirect
  address the app didn't register, or the API being off; any other fault goes back to the app as
  `error`, its `state` and `iss` (RFC 9207). Allowing (`approveApp`) is a lasting way in, like
  making a token: refused while signed in as someone and until the MFA the role requires is set up,
  it needs a confirmation from the last 15 minutes or a fresh sign-in, is rate-limited
  (`oauthApprovalsPerUser`) and allows at most 25 live connections per person
  (`MAX_CONNECTIONS_PER_USER`), locking the person's row and then the app's, so a change to the app, or to the person's
  roles, at the same moment is seen. A connection whose code expired unexchanged gave out nothing: it neither shows nor counts
  (`neverExchanged`), and the retention job ends it (`code_unused`). The person chooses how long it lasts (30 days, 90 days, a year or
  until they disconnect it). It stores the connection (`oauth_grant`, with the session's MFA facts)
  and a code that works once for 2 minutes (`oauth_code`, only its hash, bound to the redirect
  address and the PKCE challenge), audits `oauth_grant_created` and emails the person
  (`app_connected`). Because the CSP's `form-action` is `'self'`, the action returns the app's
  address and the page goes there itself.
- **The token endpoint** (`POST /api/oauth/token`, `token.ts`) takes a form only (8 KiB at most) and
  answers in JSON nobody keeps, with RFC 6749's errors. A confidential app proves itself with
  `client_secret_basic` or `client_secret_post` (compared by hash, in constant time). Each exchange
  checks the person again (active, no MFA left to set up, someone the app is for), the app, the connection and the API
  (off, or a company's app whose company is deactivated: `temporarily_unavailable`, which leaves the
  refresh token unused). It gives an access token
  for an hour (or until the connection ends) and a refresh token (`adr_`, a hash in
  `oauth_refresh_token`) that works once: every refresh gives a new one. A code or refresh token
  sent again ends the connection (`code_reused`, `token_reused`), and the person is emailed
  (`app_token_reused`): someone else may have a copy. Each connection gets at most
  `oauthTokensPerConnection` tokens an hour; a used or expired code or refresh token doesn't count,
  so filling the limit never keeps one sent again from ending the connection.
- **Revoking** (`POST /api/oauth/revoke`, RFC 7009, `revoke.ts`): the app's refresh token ends its
  connection, its access token only that token. Another app's token, or an unknown one, is left
  alone, and the answer is always the same 200.
- **The metadata** (`GET /.well-known/oauth-authorization-server`, RFC 8414, `metadata.ts`) names
  the endpoints, so a library sets itself up from Adiutor's address. It's a 404 while the API is
  off, like the OpenAPI description.
- **Connections** (`connections.ts`): a person sees and disconnects theirs on the Security page
  (`listOwnConnections`, which names the company of a company's own app), a staff Admin anyone's on the user's Manage tab (`listUserConnections`,
  `users:manage`), which emails the person (`app_disconnected`). Ended connections keep their rows,
  audited as `oauth_grant_revoked` with a `reason`. A connection ends at the end the person chose,
  and always after 90 days without use (`CONNECTION_IDLE_DAYS`, `connectionLive()`): `callerOf`
  notes each use at most once a minute, as getting a token does.

### Whom an app is for

An app is for everyone, only the staff, or the people at one company (`oauth_app.audience` and
`company_id`, [decision 0106](decisions/0106-apps-per-company.md)):

- **Who manages it:** staff Admins the staff's own apps, for which they choose everyone or only the
  staff; a company's Admins and staff Admins that company's (`company:apps`). The services in
  `apps.ts` take the company, or `null` for the staff's, and `owner.ts` checks the right, again in the
  change's transaction, and keeps every query to that owner's apps. A company has at most 10 apps
  (`MAX_COMPANY_OAUTH_APPS`), the staff 50 (`MAX_OAUTH_APPS`), and none can be added to a deactivated
  company.
- **Who may connect it:** `isAppFor` (`src/lib/oauth/audience.ts`), with the person's roles as they are
  now. A company's app takes a membership there, whatever its role; a staff role alone doesn't count.
- **Whom it acts as:** `actorForApp` (`src/server/app-actor.ts`), at each call. A company's app gets its
  person without their staff role and their other companies (`Actor.onlyCompany`), so it reaches that
  company's requests as someone there and nothing else; `/me` and the companies list show the same.
- **When it ends:** leaving the company or the staff ends the connections
  (`endConnectionsOutsideAudience`, `left_company`, `no_longer_staff`), and so does making an app
  staff-only for those who aren't staff (`audience_narrowed`). While the company is deactivated they
  only wait. Deleting the company deletes its apps.
- **Who is connected** (`app-connections.ts`): those who manage a company's app see the people by name
  only (their ID with `users:view`) and may disconnect one, who is emailed that an Admin of the company
  did it (`app_disconnected_by_company`), or which staff member (`app_disconnected`).

The calls that don't count (`invalid_client`, `invalid_grant`) count against
`oauthTokenMissesPerIp` (60 in 15 minutes per IP address). `/api/oauth` and the metadata are in the
proxy's `PUBLIC_PATHS`; the consent page isn't, so a signed-out person signs in first and comes
back. Nothing sends CORS headers: an app that runs only in a browser needs a server of its own. The
retention job deletes an app's access tokens a week after they expire, and codes and refresh tokens
a day after they expire, used or not: a used refresh token stays known until then, so one sent again
weeks later still ends its connection.

## The OpenAPI description

`openApiDocument` (`src/server/api/openapi.ts`) builds it from the zod schemas in
`src/server/api/schemas.ts` with `z.toJSONSchema`. A schema with a `.meta({ id })` becomes a shared
component, and objects don't forbid other properties, so a later version can add some. The routes'
integration tests check every answer against the same schemas, and `openapi.test.ts` checks that
the description names every route folder under `src/app/api/v1` and that every reference resolves.

## Postman

`postman/` holds a Postman collection of every endpoint and two environments, in Postman's
collection format v3 (YAML, one file per request), which Postman 12 reads and writes in its Local
Mode:

- `collections/Adiutor API/`: the requests, one `*.request.yaml` each, in folders (About the API,
  Request types, Requests, Time, Companies, Apps (OAuth)), each with a test that checks its success
  status. The collection's and each folder's description, auth and variables are in their
  `.resources/definition.yaml`.
- `environments/Adiutor (local).environment.yaml`: `baseUrl` `http://localhost:3000`.
- `environments/Adiutor (your server).environment.yaml`: `baseUrl` `https://adiutor.dev` as a
  placeholder: replace it with your own Adiutor's address.

**Opening it.** In Postman's Local Mode, open the repository's folder (its root, so Postman finds
`postman/collections/` and `postman/environments/`), or press **Import** and choose the
`postman/collections/Adiutor API` folder and the two environment files. Postman writes a
`.postman/` folder at the root with a link to your own workspace, and `postman/globals/` with your
global variables; both are in `.gitignore`. Pick an
environment and set `baseUrl`. Make a token on the **Access tokens** card of the Security page
(**Make token**, with **Read and write** to try the changes) and paste it into `token`. Put the
token, and an app's `clientSecret` and `oauthRefreshToken`, only in the **current** value, never
the initial value, which Postman writes into the environment's file and syncs to a shared
workspace, and never commit an environment with its values. The files hold no secret.

**How the requests chain.** Raising a request, the first of **Requests**, saves its reference in
the `ref` variable, which the other requests of **Requests** and **Time** use. Logging time saves
the time's `id` and `version` in `timeId` and `timeVersion`; correcting it saves the new version,
and reading the time fills them when they're empty. `company` and `requestType` are variables too:
change them to a company and a request type of your Adiutor. The log time request sets `today`
itself. **Answer a solution** comes last: it needs someone at the company and a request waiting for
approval, so a run with a staff member's token stops short of it.

**From the command line,** the Postman CLI runs the collection, or one folder of it, without
signing in, with the token in an environment variable of the shell, so it stays out of the command.
Newman can't read format v3.

```bash
pnpm dlx postman-cli collection run "postman/collections/Adiutor API" \
  -e "postman/environments/Adiutor (local).environment.yaml" --env-var "token=$ADIUTOR_TOKEN"
```

`pnpm dlx postman-cli collection lint "postman/collections/Adiutor API"` checks the files against
the format.

**Apps (OAuth).** The folder uses Postman's own helper (the authorization code grant with PKCE,
S256). A staff Admin adds an app on Settings › Integrations, or a company's Admin on its Apps tab,
(**Add app**) with Postman's callback
address as a redirect address: `https://oauth.pstmn.io/v1/callback`, or
`https://oauth.pstmn.io/v1/browser-callback` when "Authorize using browser" is on in Postman. Then
set `clientId` (and `clientSecret` for an app that runs on a server) and `oauthScope`, and press
**Get New Access Token** on the folder's Authorization tab. The folder's description has the steps.

**Keeping it in step.** An endpoint added, changed or removed updates the collection in the same
change: its request file, its example body and its test, and its folder's `definition.yaml`. Edit
the YAML itself or in Postman's Local Mode, which writes the files in place. Before committing,
look at the diff for what Postman adds: the `accessToken` that **Use Token** writes into the Apps
(OAuth) folder's auth, and any value a secret variable was given. Then check that no `ad_`, `ads_`
or `adr_` value is left in `postman/`, and lint the collection.

## Adding an endpoint

1. Write what it reads in `src/server/api/` through the existing services (never a query that
   decides access itself), and its answer's schema in `schemas.ts`.
2. Add the route under `src/app/api/v1/` with `apiRoute('read', …)`, or `apiRoute('write', …)` for
   a change, which reads its body with `readJsonBody`, passes `via: 'api'` and, if it makes
   something new, takes `{ idempotent: true }` and passes the hooks' `onStored` to the service.
3. Add it to `openApiDocument`, to the table above, to the Postman collection (a
   `*.request.yaml` in its folder of `postman/collections/Adiutor API/`) and to the guide's API
   reference page.
4. Test it in a `route.int.test.ts` next to the route, parsing each answer with its schema, for a
   reader at a company and one on the staff. The route tests mock `server-only`,
   `@/server/app-context` and `next/server`'s `connection` themselves (see the existing ones).

## Tokens that end with the account

`src/server/auth/access-tokens.ts` revokes tokens, and ends apps' connections, as part of a change
to the account, in its transaction, with an `api_token_revoked` or `oauth_grant_revoked` audit event
each (`reason`):

- **Deactivating** (`deactivate` in `src/server/people/user-admin/`, for a staff Admin and for the
  owner themself) revokes every token of the account and ends every connection
  (`revokeTokensOfDeactivated`), so reactivating it brings none back.
- **A promotion to a role that requires MFA** (`withMfaPromotion`) revokes the tokens whose second
  step doesn't count for the new role (`revokeTokensWithoutMfa`, with `isSessionMfaVerified` as for
  sessions), and ends the connections allowed without one. A token keeps `mfa_verified` and
  `mfa_method` from the session that made it, and a connection from the session that allowed it.

Signing out everywhere and an MFA reset end sessions, not tokens. `/api/v1/openapi.json` is a 404
while the API is off.
