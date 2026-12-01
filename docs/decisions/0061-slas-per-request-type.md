# 0061. SLAs with times per request type, given to companies

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The staff promise companies how fast they answer and how fast a request is resolved, and those
promises differ between contracts and between kinds of work: a hotfix is answered within the hour,
a feature request within a few working days. Some promises run around the clock, others only on
working days or in business hours. Time a request waits for the company isn't the staff's to
count.

## Decision

How it works is in [SLAs](../slas.md). The choices behind it:

- **SLAs are rows staff Admins manage** (`sla`), like request types: a name, and per request type
  (`sla_target`) a way of counting, a response time and a resolution time in minutes, each
  optional. A company has one SLA or none, and its requests follow it.
- **Counting is chosen per type:** all days, working days (the working days whole) or business
  hours. The working days, the business hours and the closed days are one calendar for all the
  staff (`slas.business_hours`, `sla_closed_day`), in the default time zone.
- **Archived, never deleted:** an archived SLA stays with the companies that have it, with its
  times as they were, and can't be given to another.
- **The clock** stands still while a request waits for the company (Waiting for the company,
  Waiting for approval) and while its company is deactivated. The first staff reply the company
  reads decides the response; the first close decides the resolution, for good (Cancelled has no
  outcome). Open requests follow changes to the SLA, the company's SLA, the type and the calendar:
  their deadlines are worked out again from their history.
- **Everyone on a request sees its deadlines**, the company too. A missed deadline is a line in the
  conversation and news for webhooks, never an email.

## Consequences

- The times are data: a change applies to the open requests too, unlike a type's starting
  priority. Decided outcomes stay as they were, and a deadline that passed stays missed when its
  request loses its SLA time (a new type without times, or its company without an SLA), so no
  change hides a miss.
- Counting in a zone with working days, business hours and daylight saving time is our own code
  (`src/lib/slas/`), on `Intl`, until TypeScript has types for `Temporal`.
- A request's deadlines are stored (`request_deadline`) as a cache of its history, worked out
  again in every change that moves them and by a job after a change to the SLAs or the calendar,
  so lists, labels and reports read them without counting.
- Days are kept after they've passed, so requests raised before them count the same way later.
- Holidays are typed in by the staff each year; nothing is fetched from elsewhere.

## Alternatives considered

- **One pair of times per SLA, or times per priority:** too coarse for contracts that treat a
  hotfix and a feature request differently, and the priority is the staff's own, which companies
  never see.
- **Requests keeping the times they were raised with:** predictable, but a corrected SLA would
  leave every open request on the mistake.
- **Hours per day of the week, or a zone per company:** more to set up than the staff asked for;
  one calendar covers them.
- **A date library or a `Temporal` polyfill:** a large dependency for a few functions.
