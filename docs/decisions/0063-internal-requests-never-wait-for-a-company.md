# 0063. Internal requests never wait for a company

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

[0048](0048-internal-requests-have-no-company.md) gave internal requests, which have no company,
every status of a company's request, "Waiting for the company and its words too", and left out only
Waiting for approval, which nobody could give. But nobody can answer an internal request either: a
reply from the company is what moves a waiting request back in progress (`statusAfterReply`), and
an internal request has no company side. Its **Send and wait for the company** button, its status
select and the board's Waiting lane offered a status that waits for no one, and the guide had to
describe that as it was.

## Decision

An internal request never gets Waiting for the company, just as it never gets Waiting for approval.
The rule lives in one place, `maySetStatus` in `src/lib/requests/rules.ts`, which refuses `waiting`
and `proposed` for `place === 'internal'`. `mayChangeStatus`, `mayWaitWithReply` and
`statusChoices` take the request's place and follow it, so the request's page (the reply button and
the status select), the board's moves and the services (`replyToRequest`, `changeRequestStatus`)
all refuse it. How it works is in [Requests](../requests.md#internal-requests).

## Consequences

- A staff member who waits on someone outside, such as a supplier, keeps the request In progress or
  To do and says so in a reply or a note.
- An internal request that was already waiting keeps that status until the staff move it: its
  select still shows the status it has, and every other move is allowed. Nothing changes stored
  data.
- The Waiting list and the board's Waiting lane can still hold such a request, as they hold any
  request with that status.

## Alternatives considered

- **Keep it, as 0048 decided.** The status names a company the request doesn't have, and nothing
  ever ends the wait but a staff member's own change.
- **Keep it under another name for internal requests ("Waiting").** Every place that names a status
  (badges, filters, the board's lanes, emails, webhooks) would need a second wording for one kind of
  request, for a status that In progress already covers.
