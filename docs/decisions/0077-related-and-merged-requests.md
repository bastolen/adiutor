# 0077. Related and merged requests

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

Requests that belong together sit apart: a company's request about a broken printer and the
internal request in which the staff replace the printers, or three companies' requests about the
same outage. The staff need to see, from one request, the others they're working on with it. A
company shouldn't see how the staff connect its requests, and must never learn of another
company's request or an internal one.

Some requests are plain duplicates: two people at one company ask for the same thing. The staff
want the conversation to go on in one place, without losing what was written in the other, and
Reports shouldn't count a duplicate as solved.

## Decision

How it works is in [Requests](../requests.md#related-and-merged-requests). The choices behind it:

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
- **A merge cancels the duplicate and points it to the original** (`request.merged_into_id`). It's
  an ordinary status change to Cancelled, so SLAs, Reports and webhooks see a cancel, and the
  duplicate keeps its texts, files and history. Nothing moves between the two requests but people:
  the duplicate's people who can read the original are subscribed to it, without an entry, like
  any subscription.
- **Only within one company,** or one internal request into another: everyone who reads the
  duplicate reads the original, so the merge is for every reader (its `merge` entries aren't
  staff-only, and the duplicate's page names the original to everyone).
- **Only a request that's still worked on is merged,** so Reports count it as cancelled (a change
  from Done to Cancelled counts as neither); the original may have any status, but not be merged
  itself, and the requests merged into a duplicate before move on with it to the original, so a
  merge never points to a request that points on.
- **Any change of the duplicate's status ends the merge** (reopening it, in practice), and the
  history keeps it. Its reply form stays: a company that writes there after all reopens nothing by
  itself, and the staff see it.
- **One email to the duplicate's people,** that it was merged and where the conversation goes on,
  in place of the status change; nobody on the original is emailed. The webhooks hear of the
  status change (`status`) and, on both requests, of the merge (`links`, `merged_into` and
  `merged_from`).
- **Webhooks hear of links and merges only by choosing them** (`links`,
  [decision 0046](0046-webhooks.md)), with the other request's number and title.

## Consequences

- Every new place that shows a request to someone at a company must leave links out in the
  service.
- A link's or a merge's other request is read when it's shown or sent, so its title is always the
  current one; a request deleted with its company leaves "a request that's gone" in the history.
- A deactivated company's requests can't be linked, unlinked or merged, like any change to them.
- A new way to change a status goes through `recordStatusChange`, which ends a merge.

## Alternatives considered

- **Links the company sees between its own requests:** each line of the history would need a check
  of whether its reader may see the other request, and the staff would have to think before every
  link about who might read it.
- **Typed links** ("blocks", "caused by"): more to choose and explain; "related" covers what the
  staff asked for.
- **Picking the other request from a search:** search comes later in this series; a number is what
  the staff already quote to each other.
- **Moving the duplicate's replies and files to the original:** each text's mentions, versions and
  files would have to move with it, and the duplicate's history would lose what was said there.
- **Merging across companies:** someone at one company would see another's request named on their
  page, or be subscribed to a request they can't read.
- **A status of its own for a merged request:** every list, filter, board lane, report and webhook
  would need it; Cancelled with a pointer says the same.
