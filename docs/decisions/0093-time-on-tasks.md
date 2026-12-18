# 0093. Time on tasks

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

People work on a project's tasks, and the project's staff want to see how long a task took against
what they expected. Requests already have logged time ([decision 0066](0066-time-logged-on-requests.md)),
but it's the staff's, rounded, counted against a company's reserved hours and shown to companies by
rules of its own. Tasks are their own model ([decision 0088](0088-projects-and-tasks-beside-requests.md)),
and nothing of a project may reach a request list, a report, logged time, a webhook or the API.

## Decision

How it works is in [Projects](../projects.md#time-and-estimates). The choices behind it:

- **Tables of their own beside request time:** `task_time` (each entry as it is now, with its
  version and `removed_at`) and `task_time_version` (each entry as every change left it). The limits
  of an entry (a day from 2000-01-01 to today, 1 minute to 24 hours) are a request's, except that
  "today" is the actor's own time zone (requests use Adiutor's default zone); nothing else is
  shared.
- **Time as it was typed:** no rounding, no counting, no reserved hours, and nothing in the
  hours report, a balance, a webhook, the API or an email. Logging time doesn't move a task's last
  activity.
- **Independent of `hours.enabled`:** it comes with projects (`projects.enabled`), since the
  setting "Log time on requests" is about requests.
- **Everyone who works on the project logs their own time;** its lead and the staff Admins and
  Managers who are its members also log for anyone who works on it, and correct or remove anyone's
  entry. The worker is named by their key in the project and never changes in a correction.
- **Everyone who reads the project sees its time,** since the people on a project share its work;
  nothing is staff-only.
- **Every change keeps its version,** as request time does: a `time` entry in the history and a
  `task_time_version` row, a stale correction or removal is refused, and a removed entry keeps its
  row.
- **An estimate is a detail of the task** (`estimate_minutes`), changed in Edit details by whoever
  may change the task, with its own history entry.

## Consequences

- A project's time can be added up later (the project overview) from rows that are the project's
  own, without touching the requests' time.
- The lead and the managers can change anyone's time, so the history of each entry (its versions)
  is what says who changed it and when.
- Someone who left the project keeps their entries, so the rows may name a person who no longer
  works on it.
- Two kinds of logged time exist in Adiutor, a request's and a task's, with different rules.

## Alternatives considered

- **Reusing `request_time`:** every query and rule of request time (staff-only, reserved hours,
  `hours.enabled`, the report) would then have to tell tasks apart, and a project's time could reach
  a company's balance.
- **Following `hours.enabled`:** a project's time would stop with a setting that is about requests.
- **Only a person's own time:** a lead or manager couldn't enter or fix the time of someone who
  forgot or left.
