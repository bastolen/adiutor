# 0064. Emails about new requests: for the staff who choose them, and a confirmation

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

[0031](0031-emails-about-requests.md) left new requests out of the emails: "every staff member's
inbox for each company's request; the list and the dashboard show them". In practice the staff
learnt of a new request only by watching the lists, and whoever raised one heard nothing until
someone replied.

## Decision

How it works is in [Requests](../requests.md#emails). The choices behind it:

- **The staff choose it, each for themselves.** "Emails about new requests" on the account's
  Preferences page, for the staff whose role works on requests (`mayBeAssigned`), off until they
  turn it on (`user.new_request_emails`). Whoever triages turns it on; the rest keep the quiet
  inbox 0031 wanted.
- **Every request someone else raises:** a company's, one raised for someone, and an internal one.
  The raiser is never told of their own (`tellStaffOfNewRequest`, news `new`).
- **A confirmation for the raiser at a company** (news `received`): the staff received it, with
  what they wrote. Not for a staff member raising an internal request, and not for someone a
  request is raised for, who gets that email instead.
- **The rest stays as 0031 has it:** one place decides who is told, a job per person queued with
  the raise and read when sent, one email per person and request per tick, the subject the
  request's number and title, and "Emails about requests" switches off everything, new requests
  included.

## Consequences

- The reader of an email about a request no longer has to be on it: someone who isn't is told
  only that it's new, and only while they still choose it and their role works on requests
  (`newsReader`).
- A request with many such staff members queues a job for each of them in the raise's
  transaction.
- A mention in a new request's description isn't told again to a staff member told it's new.
- Each of these emails carries a link that signs its reader in
  ([0036](0036-sign-in-links-in-request-emails.md)), so an opted-in staff member's mailbox holds
  one for every new request. A link signs in only while they can read the request, which their role
  already lets them, and never counts as a confirmation: the risk 0036 accepted, more often.

## Alternatives considered

- **Everyone who works on requests, always:** what 0031 turned down; loud with many companies.
- **Staff chosen per request type:** most precise, but one more list for staff Admins to keep
  up, for what a personal switch already covers.
- **No confirmation:** the raiser sees the request on its page, but has no record of it in their
  mailbox and no sign that emails about it will follow.
