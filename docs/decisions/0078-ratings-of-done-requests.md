# 0078. Ratings of done requests

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

The staff want to learn how their work lands with the companies they work for: not only whether a
request was solved, but how it went. A rating has to be quick to give, easy to change when a
company thinks again, and never feel like a form the company must fill in. Not every staff wants
to ask for one.

## Decision

How it works is in [Requests](../requests.md#ratings). The choices behind it:

- **One rating per request, from one to five stars, with an optional comment.** A row in
  `request_rating`, unique per request, that any Admin or Client of the company gives and changes
  (`mayRate` in `src/lib/requests/rules.ts`). Whoever rated last is named. Watchers only read, and
  the staff never rate their own work; an internal request has nobody to rate it.
- **Only a done request is rated,** not a cancelled one: a cancel says nothing about the work.
  Reopening keeps the rating, and the company may change it once the request is done again.
- **For every reader.** The stars, the comment and who gave them show on the request, to the
  company and the staff, so a rating is something said openly, like a reply. The comment is plain
  text (at most 1000 characters), never Markdown: no mentions, files or links to look after.
- **Each rating and each change is a `rating` entry** in the history, for every reader, and moves
  the request's last activity. Giving the same rating again changes nothing.
- **The company is asked in the email that says a request is done,** with a link for each number
  of stars. A link only chooses: it's the reader's own sign-in link (decision 0036) naming the
  stars, which opens the rating dialog with them chosen, and nothing is saved until the reader
  sends it. A link that saved on a click would rate whatever a mail scanner opened, and would
  leave no room for a comment.
- **The staff on the request are told** by email (`rated`, with the stars and the comment as they
  are when it's sent); nobody at the company is, as the rating is their own news. Webhooks hear
  of it only by choosing it (`ratings`, [decision 0046](0046-webhooks.md)).
- **A setting, `ratings.enabled`, off by default,** that staff Admins turn on in Settings ›
  Requests, with an audit event. While it's off, the request's Rating row is gone (its history
  lines stay), no email or webhook tells of one, and new ratings are refused; what's stored is
  kept.
- **Request work,** through `changeRequest` (decision 0028): a staff member signed in as the user
  may rate as them, and is recorded on the rating.

## Consequences

- The staff see how companies feel about done requests, on each request and in the Requests
  report (the average per month and type, and the latest ratings with their comments).
- A company may change its mind as often as it likes; the history keeps every change.
- Turning ratings off hides them everywhere without losing them.
