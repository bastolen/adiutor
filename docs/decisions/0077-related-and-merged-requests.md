# 0077. Related requests: links the staff make

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

Requests that belong together sit apart: a company's request about a broken printer and the
internal request in which the staff replace the printers, or three companies' requests about the
same outage. The staff need to see, from one request, the others they're working on with it. A
company shouldn't see how the staff connect its requests, and must never learn of another
company's request or an internal one.

## Decision

How it works is in [Requests](../requests.md#related-requests). The choices behind it:

- **Links are the staff's alone.** Only readers with `requests:view-internal` see them: the
  services leave them out of a request for everyone else, and the history's `link` entries are in
  `STAFF_ONLY_ENTRY_KINDS`. So a link may join requests of different companies, or an internal
  request, without telling anyone at a company anything. Like a tag, a link made or removed
  emails nobody and doesn't move either request's last activity.
- **A link has no direction:** "related" says the same from both sides, so a pair has one row
  (`request_link`, lower ID first), and both requests get a line in their history.
- **The other request is typed by its number,** as the staff quote it, with or without the
  prefix. A number that names no request the actor works on gets one answer, whether or not such
  a request exists.
- **Request work on two requests at once:** `changeTwoRequests` checks the actor's rights in both
  requests' companies again and locks both rows in ID order, so two changes to one pair take turns
  and never deadlock. It's allowed while signed in as a user, like other request work, and records
  the staff member.
- **At most 20 links a request,** so a request's card and its webhooks stay readable.
- **Webhooks hear of links only by choosing them** (`links`,
  [decision 0046](0046-webhooks.md)), with the other request's number and title.

## Consequences

- Every new place that shows a request to someone at a company must leave links out in the
  service.
- A link's other request is read when it's shown or sent, so its title is always the current one;
  a request deleted with its company leaves "a request that's gone" in the history.
- A deactivated company's requests can't be linked or unlinked, like any change to them.

## Alternatives considered

- **Links the company sees between its own requests:** each line of the history would need a check
  of whether its reader may see the other request, and the staff would have to think before every
  link about who might read it.
- **Typed links** ("blocks", "caused by"): more to choose and explain; "related" covers what the
  staff asked for.
- **Picking the other request from a search:** search comes later in this series; a number is what
  the staff already quote to each other.
