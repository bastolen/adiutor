# 0073. Tags are the staff's

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

The staff sort their work by more than a request's type and priority: a request about billing, one
that's part of a company's onboarding, a fix someone promised to rush. A type is what the company
chose when it raised the request, and a request has one; the staff need labels of their own, several
on a request, to find what belongs together. A company shouldn't see how the staff file its
requests: a label such as "Difficult customer" is the staff's business.

## Decision

How it works is in [Requests](../requests.md#tags). The choices behind it:

- **Tags are the staff's alone.** Only readers with `requests:view-internal` see them: the services
  leave them out of the list, the board, a request and its history for everyone else, the history's
  `tags` entries are in `STAFF_ONLY_ENTRY_KINDS`, and the Tags filter applies only for the staff.
  Like a change of priority, a tag put on or taken off emails nobody and doesn't move the request's
  last activity.
- **Rows that staff Admins manage,** like request types
  ([decision 0027](0027-request-types-the-staff-manage.md)): a name, unique ignoring case, and one
  of six tones (`tag`, `src/server/requests/tags.ts`, `staff:manage`, each change an audit event).
  A key made from the name never changes, so links and webhooks keep working after a rename.
- **Archived, never deleted:** an archived tag can't be put on a request any more, but the requests
  that have it keep it, and their history still names it.
- **Request work:** putting tags on a request and taking them off is a change to the request
  (`changeRequestTags` in `src/server/requests/request-tags.ts`, `requests:manage`, through
  `changeRequest`), so it's allowed while signed in as a user and records the staff member. Only the
  difference is saved, each tag with an entry in the history, and a request holds at most ten.
- **Several tags in the filter mean all of them:** at most five keys in `?tags=`, and a request
  shows only when it has every one.
- **Fixed tones, not colours:** six soft tones of the theme, apart from the status colours, that
  pass contrast in both modes; a tag always shows its name, so colour never carries meaning alone.
- **Webhooks hear of tags only by choosing them** (`tags`,
  [decision 0046](0046-webhooks.md)), with the request's tags in each JSON delivery to them.

## Consequences

- Every new place that shows requests to someone at a company must leave tags out in the service.
- A tag's name is read when it's shown or sent, so a rename reaches the history and webhooks.
- Tags can't be deleted, so a mistaken one is archived; its key isn't free again.

## Alternatives considered

- **Tags companies see too:** the staff couldn't label requests freely, and a company would read
  its requests through the staff's filing.
- **Free text tags typed on a request:** quick, but "Billing", "billing" and "Bills" would split the
  filter, and nobody could rename one everywhere.
- **Any colour:** a colour picker would need a contrast check for every choice, in both modes.
- **A filter that matches any chosen tag:** finding what is both "Billing" and "Urgent fix" is the
  common case; one tag at a time already finds either.
