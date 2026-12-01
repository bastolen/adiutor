# SLAs

Back to the [documentation](README.md).

An SLA is what the staff promise companies: for each request type, a time to the staff's first
response and a time to resolution, counted on all days, on working days or in business hours. Why
it works this way is in [decision 0061](decisions/0061-slas-per-request-type.md).

## Who manages them

The staff who manage request types (`staff:manage`: staff Admins) add, rename, archive and restore
SLAs and set their times, and set the business hours and closed days, on **Settings › Requests**,
after the request types (`/admin/settings/requests#slas`; the services in `src/server/slas/`).
Nobody else sees them there, and a staff member signed in as a user can't change them
([decision 0028](decisions/0028-request-work-while-signed-in-as-a-user.md)). Every change is in
the audit log (`sla_added`, `sla_changed`, `sla_archived`, `sla_restored`,
`sla_business_hours_changed`, `sla_closed_day_added`, `sla_closed_day_removed`), with what it was
and what it became; a save that changes nothing records nothing.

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

- **Who sees the tab** (`showsCompanySla`): the staff always, every role, so they can give a
  company its SLA; the company's people (Watchers too) once it has one. Anyone else gets the 404
  page, and the tab isn't in the header.
- **What it shows:** the SLA's name, each request type it has times for, with how they're counted
  and its response and resolution times ("Response within 4 h"), a note that the types not listed
  have no deadlines, the business hours, and the closed days to come (at most ten). The staff also
  see whether the SLA is archived.
- **Choosing it:** the staff who edit companies (`company:update`: staff Admins and Managers) get
  a select with **No SLA** and the SLAs that aren't archived (and the company's own, even if it
  is), and **Save SLA**. Nobody else is given the names of other SLAs. An archived SLA is never
  given (`errors.slas.archivedChoice`); a company that has one keeps it until it's given another.
  The change locks the company's row, then the SLA's (see
  [Lock order](security-measures.md#lock-order)), and is in the audit log
  (`company_sla_changed`, with the SLA it had and the one it has now). A staff member signed in as
  a user can't change it.
- **On the SLAs card** in Settings, each SLA says how many companies have it.

**Deactivated companies:** while a company is deactivated, nobody works on its requests, so its
SLA times won't count. Each stretch is kept (`company_inactive_period`, opened and closed by
`setCompanyActive`; the companies deactivated when it was added got the stretch they were in).

## The business hours

One setting for all the staff, `slas.business_hours` (`src/server/settings/registry.ts`), set in
the **Business hours** card: an opening and a closing time, the same on every working day, and the
working days (Monday to Friday unless changed; 09:00 to 17:00 until a staff Admin sets others).
Times counted in business hours count only those hours of the working days, and times counted on
working days count those days whole. Both follow the default time zone (`staff.default_time_zone`,
on Settings › General). The closing time must be after the opening time (business hours never run
past midnight), and at least one day must be a working day (`businessHoursProblem`).

## Closed days

Days such as public holidays (`sla_closed_day`): a date and a name, at most 60 characters, which
companies read with their SLA. A closed day doesn't count for times counted on working days or in
business hours; times counted on all days ignore it. The **Closed days** card lists them in a
table, the latest first (`SLA_CLOSED_DAYS_TABLE`), with **Add closed day** and **Remove** (which
asks first). A day can be closed once (`errors.slas.closedDayTaken`). Days stay after they've
passed: requests raised before a closed day are counted without it.

## In the code

- `src/lib/slas/`: the countings, the limits, the business hours and their rules, clock times and
  calendar days. Free of zod and server code.
- `src/db/schema/slas.ts`: `sla`, `sla_target`, `company_sla` and `sla_closed_day`;
  `company_inactive_period` is in `src/db/schema/companies.ts`.
- `src/server/slas/`: managing SLAs (`manage.ts`), a company's SLA (`company-sla.ts`) and the
  calendar (`calendar.ts`), who may (`access.ts`).
- `src/app/(app)/admin/settings/requests/`: the SLAs card and its dialog (`sla-dialog.tsx`), the
  Business hours card and the Closed days card; `src/app/(app)/companies/[companyId]/sla/`: a
  company's SLA tab.
- The validation of names, days and business hours is in `src/lib/validation.ts`
  (`slaNameSchema`, `slaClosedDayNameSchema`, `calendarDaySchema`, `businessHoursFormSchema`).
