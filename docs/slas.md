# SLAs

Back to the [documentation](README.md).

An SLA is what the staff promise companies: for each request type, a time to the staff's first
response and a time to resolution, counted on all days, on working days or in business hours. Why
it works this way is in [decision 0061](decisions/0061-slas-per-request-type.md).

## Who manages them

The staff who manage request types (`staff:manage`: staff Admins) add, rename, archive and restore
SLAs and set their times, and set the business hours and closed days, on **Settings › SLAs**
(`/admin/settings/slas`; the services in `src/server/slas/`).
Nobody else sees them there, and a staff member signed in as a user can't change them
([decision 0028](decisions/0028-request-work-while-signed-in-as-a-user.md)). Every change is in
the audit log (`sla_added`, `sla_changed`, `sla_archived`, `sla_restored`,
`sla_business_hours_changed`, `sla_closed_day_added`, `sla_closed_day_removed`), with what it was
and what it became; a save that changes nothing records nothing.

## Until the first SLA

While Adiutor has no SLA at all (`slasInUse` in `src/server/slas/manage.ts`; an archived SLA
counts, and an SLA is never deleted, so this means nobody has added one yet), the staff's screens
leave out what's about SLAs:

- the SLAs tab of Reports, whose page is not found ([The Reports page](reports.md#the-reports-page))
- the Overdue tile on the dashboard
- the Deadline filter and the **Next deadline** sort of the lists and the board (an address with
  `?deadline=` or `?sort=due` falls back to the default quietly)
- the **Missed deadlines** event of webhooks
- a company's SLA tab, whose address is not found then, for the staff too
- the **SLA** column of the staff's companies table, and its line under the name

Settings › SLAs shows the **SLAs** card's empty state, with **Add SLA**, and the **Working time**
card, so the business hours and closed days can be set up before the first SLA.

The rest needs nothing of its own: without an SLA, no request has deadlines, so the badges, the
deadline rows and the history's missed deadlines never show, and a request's dates card is called
**Dates** instead of **Dates and deadlines**. The API keeps its `deadline` filter and `due` sort,
which find nothing then. The jobs that note missed deadlines and work deadlines out still run, and
find nothing.

## An SLA

The **SLAs** card lists each SLA (the ones that can be given first, each group by name) with how
many request types it has times for. **Add SLA** and each SLA's **Edit** open one dialog, wider
than most (`ActionDialog`'s `wide` size), with everything about it, saved at once (`addSla`,
`updateSla`):

- **A name**, such as "Standard" or "Priority": one text for every language, like a request type's,
  at most 60 characters by the rules for names, and unique among the SLAs in any capitals (the
  unique index on `lower(name)` decides it, `errors.slas.nameTaken`).
- **Its times per request type** (`sla_target`): a group per type, in the types' order, with
  **Counted on** lined up with the times' fields:
  - **Counted on:** **All days** (every hour of every day), **Working days** (every hour of the
    working days) or **Business hours** (only the business hours of the working days), chosen per
    type (`SLA_COUNTINGS` in `src/lib/slas/`).
  - **Response time** and **Resolution time**, each in hours and minutes, from 1 minute to
    999 hours and 59 minutes. Both fields of a time left empty mean no deadline of that kind; one
    left empty counts as nothing (2 hours and no minutes is 2 hours). A type with neither time has
    no row. A time that isn't one is refused with a message that names the type and the time
    (`errors.slas.time`).

  The dialog shows every type that isn't archived, and an archived type only while the SLA has
  times for it, so they can be seen and cleared; an archived type never gets times it hasn't
  (`errors.requestTypes.unavailable`). A type added later has no times in any SLA until they're
  filled in. A save sets every type the dialog sends; a type it doesn't send keeps what it has.
  The action reads the dialog's fields in one pass and at most one type past the limit
  (`SLA_TIMES_MAX_TYPES`, which the service refuses), since it reads them before the service
  checks who sent them.

- **Archived, never deleted:** **Archive** asks first. An archived SLA can't be given to another
  company and its times can't be changed (`errors.slas.archived`; its dialog shows them with the
  fields off and sends none), so the companies that still have it keep them as they were. It can
  still be renamed, since those companies read its name. **Restore** makes it available again.

## A company's SLA

A company has one SLA or none (`company_sla`, a row of its own so the company schema needn't know
SLAs), given on the company's **SLA** tab (`/companies/<URL name>/sla`, after **Requests**;
`getCompanySla` and `setCompanySla` in `src/server/slas/company-sla.ts`):

- **Who sees the tab** (`showsCompanySla`): the staff, every role, once there is any SLA
  (`slasInUse`), so they can give a company its SLA; the company's people (Watchers too) once it
  has one. Anyone else gets the 404
  page, and the tab isn't in the header.
- **What it shows:** the SLA's name, each request type it has times for, with how they're counted
  and its response and resolution times ("Response within 4 h"), a note that the types not listed
  have no deadlines, and the company's
  report (see [Reports](#reports)). The staff also
  see whether the SLA is archived. Below the times, only when one of them is counted in business hours
  or on working days, it says which hours or days those are, with the closed days to come (at most
  ten).
- **Choosing it:** the staff who edit companies (`company:update`: staff Admins and Managers) get
  a **Current SLA** row with **Edit**, which opens a dialog with a select of **No SLA** and the SLAs that aren't archived (and the company's own, even if it
  is), and **Save SLA**. Nobody else is given the names of other SLAs. An archived SLA is never
  given (`errors.slas.archivedChoice`); a company that has one keeps it until it's given another.
  The change locks the company's row, then the SLA's (see
  [Lock order](security-measures.md#lock-order)), and is in the audit log
  (`company_sla_changed`, with the SLA it had and the one it has now). A staff member signed in as
  a user can't change it.
- **On the SLAs card** in Settings, each SLA says how many companies have it.
- **In the staff's companies table** (`/admin/companies`), an **SLA** column after the company's
  name, from tablet width, and a line under the name ("SLA: Standard") below it: the SLA's name,
  with **Archived** when the company should get another (in the line's text on a phone: "SLA:
  Priority (archived)", so every row keeps its height), or "No SLA" (`companySlas`, for whoever
  lists every company, `company:view`; only the companies on the table's page). It has no sort or
  filter.

**Deactivated companies:** while a company is deactivated, nobody works on its requests, so its
requests' deadlines stand still. Each stretch is kept (`company_inactive_period`, opened and closed by
`setCompanyActive`; the companies deactivated when it was added got the stretch they were in).

## A request's deadlines

A request in a company with an SLA that has times for its type gets a deadline for each time:
**Response**, to the staff's first reply, and **Resolution**, to its first close. An internal
request has none, and a request the staff raised themselves has no response to wait for, so only
a resolution deadline (one they raised for someone at the company has both). How they're worked
out is in `src/lib/slas/deadlines.ts` (`workOutDeadline`), counted with
`src/lib/slas/work-calendar.ts`, both free of server code:

- **The clock** runs from when the request was raised, the way its type's times are counted, in
  the default time zone. It stands still while the request waits for the company (**Waiting for
  the company** and **Waiting for approval**, `PAUSING_STATUSES`) and while its company is
  deactivated (`company_inactive_period`).
- **The response** is decided by the first reply from the staff's side that the company reads,
  "Send and wait for the company" and a solution too; an internal note, a status change or an
  assignment isn't one. In time it's met, late it's missed.
- **The resolution** is decided by the first close, for good: **Done** meets or misses it,
  **Cancelled** ends it without an outcome ("No longer applies"), unless it was already past due,
  which misses it. Reopening brings no deadline back, and closing before the first reply ends the
  response the same way.
- **Due soon** is the last quarter of a deadline's counted time (`DUE_SOON_SHARE`), and
  **overdue** is a running deadline past its due moment. A deadline that stands still after it
  passed shows as paused, with the time over.
- **Since when:** a deadline applies from when the request was raised, or from when its company
  was given its SLA if that was later (`applies_from`). A reply or a close from before then ends
  it without an outcome.

**Stored, and worked out again:** each deadline is a row of `request_deadline` (one per request
and kind) that holds what it was worked out with (the SLA, the type, how it's counted, its time)
and where it stands (running with its due and due-soon moments, paused with the counted time left,
met or missed with the counted time left or over at the decision, or ended). It's a cache of the
request's history, worked out again by `syncDeadlines` (`src/server/requests/deadlines.ts`) in the
transaction of every change that moves it, with the request's row locked: raising it, a status
change (also from a reply that sets one, an approval and an email's Approve and Deny links), the
staff's reply, and a new type. A change to an SLA's times, a company's SLA, the business hours,
the closed days, the default time zone, or a company's deactivation or reactivation queues the
`request-deadlines` job (`queueDeadlineSweep`, with the IDs of the company or the SLA, or none for
every company; `src/server/jobs/queued/request-deadlines.ts`), which works the open requests'
deadlines out again 50 at a time, each in a transaction of its own with its row locked, and queues
itself for the rest. A change made while a sweep of the same requests (or of every company's) is
queued and hasn't started queues none: that sweep reads it when it starts. Each deadline is worked
out on the database's clock, the one its request's history is timed with. A decided deadline
stays as it was decided. An undecided one goes when the request no longer has a time for it (its
company lost its SLA, or its type has none), unless it has passed already: then it's decided as
missed at that moment, with the counted time it was over (`retireUndecided`), so no change hides a
miss from the reports, and the `missed-deadlines` job notes it if it hadn't. Decided, it stays
so, with the type and the time it was missed under, even if the request later gets times again.

**Who sees them:** everyone who reads the request, the company's people too (`getRequest` gives
them as `deadlines`, `src/server/requests/deadline-view.ts`; how each stands is read when the page
is, `deadlineStatus`, so it never lags behind the clock):

- **The request's Dates and deadlines card** (called **Dates** on a request without an SLA's name or
  deadlines to show) shows the SLA's name (while it's the company's SLA: a deadline decided
  under an SLA the company no longer has stays, without that SLA's name) and a row per deadline: when it's due while it
  runs (with **Due soon** or **Overdue** once it gets there), **Paused** with the counted time
  left or over, "Met in 1 h 20 min", **Missed** with the counted time over, or "No longer
  applies". Times are counted time, as the SLA's are. A deadline that's due soon or overdue shows in
  the Details card too, under the status.
- **The lists and the board** label a request's deadlines that are due soon, overdue, missed or
  paused under its title ("Response overdue", "Resolution paused"; at most two,
  `deadlineLabels`), at every width.

## The staff's views

Only the staff (`requests:view-internal`, every staff role) get these, since they're about the work
of the staff, and only once there is an SLA ([Until the first SLA](#until-the-first-sla)); the
services ignore them for anyone else (`requestTableState`, `requestListCondition`):

- **Sorting by the next deadline** (`?sort=due`, in the lists and the board): the request whose
  next running deadline is due soonest first (or latest first), and those without a running
  deadline last either way (`requestListOrder`).
- **The Deadline filter** (`?deadline=overdue`): the requests with a deadline that's running and
  past due. A paused deadline doesn't count, even once it's over its time.
- **The Overdue tile** on the dashboard, after **Assigned to you**: how many requests still worked
  on are overdue, of those the reader sees (`countOverdueRequests`), linking to the list with the
  filter on. It isn't there while it counts 0.

## Reports

An SLA report (`getSlaReport` in `src/server/slas/report.ts`, the card `SlaReportCard` in
`src/app/(app)/_slas/`, titled **Deadlines met and missed**) counts the deadlines met and missed this month and in the 11 months before
(`REPORT_MONTHS`), in the default time zone: a met deadline in the month of the reply or close that
met it, a missed one in the month it passed, also while its request is still open (a running
deadline past due counts from its due moment until it's worked out again). A deadline that ended
without an outcome counts for neither. It has a table of the months, this month first, and a table
of totals per request type, each row with the response's and the resolution's **Met**,
**Missed** and **Met in time** (the share met, a dash without any), and a **Type** menu
(`?type=`). Above the tables, a graph per deadline shows the months' met and missed, side by side on
one scale ([Reports and graphs](reports.md#the-graphs)). The rules of what counts are behind **How
this is counted** ([The Reports page](reports.md#the-reports-page)).

- **On a company's SLA tab** (card `sla-report`): that company's, for whoever reads the tab.
- **On the staff's Reports page**, its SLAs tab (`/admin/reports/slas`, `reports:view`, every
  staff role; card `staff-report`): every company's, or the one its **Company** menu chooses
  (`?company=`). The page opens on its Requests tab, and has an Hours tab while logging time is on
  ([The Reports page](reports.md#the-reports-page)); its heading and tabs are the section's layout
  (`src/app/(app)/admin/reports/layout.tsx`).
- **Every number above zero is a link** to the list of the requests it counts, for everyone who
  reads the report: every status, the report's type, `outcome` (`response-met`,
  `response-missed`, `resolution-met`, `resolution-missed`, `REPORT_OUTCOMES`) and, for a month's
  number, `month` (`YYYY-MM`). The list applies them for everyone, to the requests they see
  (`outcomeCondition`, the report's own condition), and says what it shows ("Requests whose
  response deadline was missed in November 2026.") with **Show every request**; there's no menu
  for them. Each link is named in full for screen readers ("1 response deadline missed in November
  2026: show the request").

## Missed deadlines

When a deadline passes, the `missed-deadlines` job (every five minutes,
`src/server/jobs/recurring/missed-deadlines.ts`, which runs `noteMissedDeadlines` in
`src/server/requests/missed-deadlines.ts`) notes it, whether its time ran out or a change made it
late (a late reply, a close after it passed, times made shorter):

- **A line in the conversation**, by nobody and for everyone who reads the request: "The response
  deadline was missed." (a `deadline` entry, whose value is which deadline; its own check keeps it
  without an author, on the staff's side for the column's sake). It's in the **Other changes**
  group, never moves the request's last activity, and emails nobody. A deadline gets its line once
  (`missed_noted_at`, and a unique index on the request and the deadline over its `deadline`
  entries), and the line stays if a later change undoes the miss.
- **News for webhooks** that chose **Missed deadlines** (the `deadline` event, offered once there
  is an SLA; the webhooks from before it don't hear of it until they choose it): `{ "type": "deadline", "deadline":
"response" }`, without a `by`, and in chat "This request missed its response deadline." See
  [Webhooks](webhooks.md).

The job takes the deadlines that haven't been noted and were passed or past due when they were
last worked out, a request at a time (up to 200 requests a run, until the run's deadline). Each
request is locked as a change locks it and its deadlines worked out again first, so a deadline a
change met or moved meanwhile gets no line; two runs at once take turns on the lock, and the
second finds it noted. The deadlines that had passed when the job came (migration 0037) count as noted,
without a line: an upgrade doesn't add lines for misses from before it.

## The business hours

One setting for all the staff, `slas.business_hours` (`src/server/settings/registry.ts`), set with **Edit**
beside **Business hours** in the **Working time** card: an opening and a closing time (`TimeField`, which takes a time as people type one), the same on every working day, and the
working days (Monday to Friday unless changed; 09:00 to 17:00 until a staff Admin sets others).
Times counted in business hours count only those hours of the working days, and times counted on
working days count those days whole. Both follow the default time zone (`staff.default_time_zone`,
on Settings › General). The closing time must be after the opening time (business hours never run
past midnight), and at least one day must be a working day (`businessHoursProblem`).

## Closed days

Days such as public holidays (`sla_closed_day`): a date and a name, at most 60 characters, which
companies read with their SLA. A closed day doesn't count for times counted on working days or in
business hours; times counted on all days ignore it. **Closed days**, below the business hours, lists them in a
table, the latest first (`SLA_CLOSED_DAYS_TABLE`), with **Add closed day** and **Remove** (which
asks first). A day can be closed once (`errors.slas.closedDayTaken`). Days stay after they've
passed: requests raised before a closed day are counted without it.

## In the code

- `src/lib/slas/`: the countings, the limits, the business hours and their rules, clock times and
  calendar days, counting time on the calendar (`work-calendar.ts`) and the deadline rules
  (`deadlines.ts`). Free of zod and server code.
- `src/db/schema/slas.ts`: `sla`, `sla_target`, `company_sla`, `sla_closed_day` and
  `request_deadline`; `company_inactive_period` is in `src/db/schema/companies.ts`.
- `src/server/slas/`: managing SLAs (`manage.ts`), a company's SLA (`company-sla.ts`) and the
  calendar (`calendar.ts`, with `loadWorkCalendar`), who may (`access.ts`).
- `src/server/slas/report.ts` (`getSlaReport`, `outcomeCondition`) and `src/lib/slas/report.ts`
  (the outcomes and months); the report's card and its type menu in `src/app/(app)/_slas/`, and
  the SLAs tab of Reports in `src/app/(app)/admin/reports/slas/`.
- `src/server/requests/deadlines.ts` (`syncDeadlines`), `deadline-view.ts` (how readers see
  them) and `missed-deadlines.ts` (noting them); the `request-deadlines` job in
  `src/server/jobs/queued/` (queued through `src/server/queue/request-deadlines.ts`) and the
  `missed-deadlines` job in `src/server/jobs/recurring/`.
- `src/app/(app)/admin/settings/slas/`: the SLAs card and its dialog (`sla-dialog.tsx`), and the
  Working time card with the business hours and the closed days; `src/app/(app)/companies/[companyId]/sla/`: a
  company's SLA tab; `src/app/(app)/requests/[number]/deadline-value.tsx`: a deadline's row in a
  request's cards, and `DeadlineBadge` in `src/app/(app)/_requests/request-badges.tsx`.
- The validation of names, days and business hours is in `src/lib/validation.ts`
  (`slaNameSchema`, `slaClosedDayNameSchema`, `calendarDaySchema`, `businessHoursFormSchema`).
