# 0066. Time logged on requests, with every version kept

- **Status:** Accepted; what a company sees of its time is decided in
  [0069](0069-what-companies-see-of-their-hours.md)
- **Date:** 2026-12-08

## Context

Companies buy hours from the staff in advance, and the staff need to know the time they spent on
each request: per request, per company and per month, and with what of it a company pays for. A
log of time is only worth something when people trust it, so a correction must never quietly
replace what was there. Not every installation sells hours, and time written by the staff isn't
something a company should see before it's decided what it sees.

## Decision

How it works is in [Logged time](../hours.md). The choices behind it:

- **One switch** (`hours.enabled`), off until a staff Admin turns it on. Off, nothing about time
  shows anywhere and every change is refused; what was logged is kept.
- **Time is logged on a request, with Log time,** by the staff who work on requests, for
  themselves (`requests:manage`), and by staff Admins and Managers for a colleague too
  (`requests:manage-time`): the day, the time, one line of what was done, and whether it counts.
  Also on closed requests; never on a deactivated company's.
- **Rounding is fixed when it's logged:** each entry keeps the time as typed, the rounding it got
  (`hours.rounding`, 1 to 30 minutes) and the rounded time, which is checked in the database.
  A new rounding is for time logged from then on.
- **What counts:** each request type says whether its time counts (`request_type.time_counts`),
  and whoever logs time can change that per entry. An internal request's time never counts.
- **Every version is kept:** an entry is a `request_time` row with a version number, and every
  change, the first one too, leaves a `time` entry in the request's history and the entry as it
  was then in `request_time_version`, tied to that history entry. A removed entry keeps its row.
- **Corrections:** whoever logs time corrects and removes their own, and staff Admins and Managers
  anyone's (`mayChangeTime`). A correction keeps the rounding the entry was logged with, and a
  colleague who left keeps the time they worked. A change sends the version it started from and
  is refused when the entry changed meanwhile, so one correction never overwrites another. Every
  staff role reads the versions.
- **Staff-only for now:** the history entry is in `STAFF_ONLY_ENTRY_KINDS`, emails nobody, tells
  no webhook and doesn't move the request's last activity; the Time card is only for the staff.
- **Request work:** logging time goes through `changeRequest` like every change to a request, so
  it's allowed while a staff member is signed in as the actor, and records them
  ([decision 0028](0028-request-work-while-signed-in-as-a-user.md)).

## Consequences

- Corrections and removals (and reading the versions) build on the rows that exist from the first
  entry: no history has to be made up later.
- The time a company has used is worked out from the entries, never stored, so a correction or a
  backdated entry needs no repair.
- Every query that shows time to someone at a company must decide what they see in the service,
  never in a page, as for notes.
- The days follow Adiutor's default time zone, and a day is never in the future.
- **2026-12-10:** a change of time is news for the webhooks that choose logged time (`time`,
  [decision 0046](0046-webhooks.md)), with every detail the staff see of it, as the change left
  it; it still emails nobody.

## Alternatives considered

- **Time as a field of a reply:** fewer controls, but time without a reply, or a reply without
  time, would need special cases, and a correction would edit what the company read.
- **Storing only the rounded time:** simpler, but a changed rounding couldn't be explained, and
  the typed time is what the person actually wrote.
- **Overwriting an entry on a correction, with the audit log as the record:** the audit log is
  cleaned after a year and Finance can't read it.
- **A timer:** left out of the first version; Log time covers both.
