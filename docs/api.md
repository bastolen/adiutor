# API

People's own tools (a script, a dashboard, an assistant) read Adiutor, and with a token that may
change things also work on requests, through an HTTP API at `/api/v1`, with an access token that
acts as its owner. Why it works this way is in
[decision 0081](decisions/0081-access-tokens-for-the-api.md) and, for changes,
[decision 0082](decisions/0082-changes-through-the-api.md); what people see of it is in the guide
(Reference › API). This page is for working on it.

## Turning it on

The API is off until a staff Admin turns on **Allow access tokens** on the **API** card of Settings ›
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
  (**Read and change**); the lists say "Reads and changes" for the latter.
- **Revoking one** (`revokeApiToken`): the owner, without a confirmation, or a staff Admin
  (`users:manage`) from the **Access tokens** card on the user's Manage tab, in which case the owner
  gets a security email. Audited as `api_token_revoked`. A token someone can't revoke is
  `not_found`.
- **Listing:** `listOwnApiTokens` and `listUserApiTokens` (`users:manage`) give the tokens in use,
  newest first; ended ones are only in the audit log.

## How a call is checked

Every route is made with `apiRoute(scope, run)` (`src/app/api/v1/_lib/handler.ts`):

1. **The caller.** `callerOf` (`src/server/api/authenticate.ts`) reads `Authorization: Bearer ad_…`
   and nothing else: no cookie, so a browser's session never counts and no other site can use one
   (the API sends no CORS headers either). The token must be in use, the API on, and its owner
   active without MFA left to set up (`mustSetUpMfa`). The owner is loaded afresh
   (`loadActor`, without a session), so a role they lost is lost for the token too. Every refusal is
   the same 401 (`unauthorized`, `WWW-Authenticate: Bearer`).
2. **The scope.** A token without the route's scope gets a 403 (`insufficient_scope`).
3. **The rate limits.** `apiCallsPerToken` (120 calls a minute per token) and `apiCallsPerUser`
   (300 a minute per owner across their tokens), then a 429 (`rate_limited`) with `Retry-After`.
   A call refused in step 1 counts against `apiMissesPerIp` (60 in 15 minutes per IP address), past
   which it gets the 429 instead of the 401.
   A change (a route that needs `write`, decision 0082) also counts against `apiWritesPerToken` (30
   a minute per token), which a token's reading doesn't share.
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
  made, e.g. reading it back). Keys belong to a token and count for 24 hours
  (`IDEMPOTENCY_RETENTION_HOURS`): `keyState` treats an older row as gone (and deletes it), and the
  `retention` job deletes the rest. A status change, an answer, a correction or a removal takes no
  key: sent again, it changes nothing or gets a 409.

## The OpenAPI description

`openApiDocument` (`src/server/api/openapi.ts`) builds it from the zod schemas in
`src/server/api/schemas.ts` with `z.toJSONSchema`. A schema with a `.meta({ id })` becomes a shared
component, and objects don't forbid other properties, so a later version can add some. The routes'
integration tests check every answer against the same schemas, and `openapi.test.ts` checks that
the description names every route folder under `src/app/api/v1` and that every reference resolves.

## Adding an endpoint

1. Write what it reads in `src/server/api/` through the existing services (never a query that
   decides access itself), and its answer's schema in `schemas.ts`.
2. Add the route under `src/app/api/v1/` with `apiRoute('read', …)`, or `apiRoute('write', …)` for
   a change, which reads its body with `readJsonBody`, passes `via: 'api'` and, if it makes
   something new, takes `{ idempotent: true }` and passes the hooks' `onStored` to the service.
3. Add it to `openApiDocument`, to the table above, and to the guide's API reference page.
4. Test it in a `route.int.test.ts` next to the route, parsing each answer with its schema, for a
   reader at a company and one on the staff. The route tests mock `server-only`,
   `@/server/app-context` and `next/server`'s `connection` themselves (see the existing ones).

## Tokens that end with the account

`src/server/auth/access-tokens.ts` revokes tokens as part of a change to the account, in its
transaction, with an `api_token_revoked` audit event each (`reason`):

- **Deactivating** (`deactivate` in `src/server/people/user-admin/`, for a staff Admin and for the
  owner themself) revokes every token of the account (`revokeTokensOfDeactivated`), so
  reactivating it brings none back.
- **A promotion to a role that requires MFA** (`withMfaPromotion`) revokes the tokens whose second
  step doesn't count for the new role (`revokeTokensWithoutMfa`, with `isSessionMfaVerified` as for
  sessions). A token keeps `mfa_verified` and `mfa_method` from the session that made it.

Signing out everywhere and an MFA reset end sessions, not tokens. `/api/v1/openapi.json` is a 404
while the API is off.
