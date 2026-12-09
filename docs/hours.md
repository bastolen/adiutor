# Logged time

Back to the [documentation](README.md).

The staff log the time they spend on requests, on each request's page. Each entry is rounded up as
Settings says, says whether it counts, and keeps every version of itself. Why it works this way is
in [decision 0066](decisions/0066-time-logged-on-requests.md).

## Turning it on

Logging time is off until a staff Admin turns it on, on **Settings › Requests**, in the **Logged
time** card (`/admin/settings/requests#hours`; `setHoursSettings` in `src/server/hours/`):

- **Log time on requests** (`hours.enabled`). While it's off, nothing about logged time shows
  anywhere (the Time card, the history lines, "Time counts" on the request types), every change to
  it is refused (`errors.time.off`), and what was logged is kept for when it's turned on again.
- **Round time up to** (`hours.rounding`): the minute (no rounding, to begin with), or 5, 10, 15 or
  30 minutes (`TIME_ROUNDINGS` in `src/lib/hours/`). Each entry is rounded up when it's logged and
  keeps that rounding; a new one is for time logged from then on.

Only staff Admins (`staff:manage`) see the card, and a staff member signed in as a user can't
change it. A change is in the audit log (`hours_settings_changed`, with what it was and what it
became); a save that changes nothing records nothing. The settings are read with
`readHoursSettings`, and every change of time checks them first (`assertHoursOn`).

### Time counts, per request type

While logging time is on, each request type's dialog asks whether its **time counts**
(`request_type.time_counts`, on to begin with, and for every type that was there before). It's what
**Counts** starts as when someone logs time on a request of that type; it never changes time
already logged, also not when a request's type changes. The types' list marks a type whose time
doesn't count. `listRequestTypes` gives it only to the staff (`requests:view-internal`), like the
starting priority. While logging time is off, the dialog doesn't ask, the service ignores the field
(`timeCountsGiven`), and a type keeps what it had.

## Logging time

The **Time** card on a request's page, between its details and its files, has **Log time** for
the staff who work on requests (`mayLogTime`: `requests:manage`, staff Admins, Managers and
Support), also on a done or cancelled request and on an internal one. Finance reads the time and
logs none. Nobody logs time on a deactivated company's request (`requestToChange` refuses it, and
the card has no button). The dialog (`logTime` in `src/server/requests/time.ts`) asks for:

- **Who worked**, only for staff Admins and Managers (`mayLogTimeForOthers`:
  `requests:manage-time`), themselves to begin with: anyone who can be assigned, so an active
  account whose staff role works on requests (`errors.time.notWorker` otherwise). Everyone else logs
  their own time.
- **Day:** today to begin with, never a day still to come, and from 1 January 2000 on
  (`errors.time.day`). Days follow Adiutor's default time zone (`todayIn`).
- **Time worked**, in hours and minutes (`DurationFields`): at least 1 minute, at most 24 hours
  (`errors.time.amount`).
- **What was done:** one line of plain text, at most 300 characters, by the rules for short texts
  (`timeDescriptionSchema`). The dialog says the company may get to read it.
- **Counts:** ticked as the request type says (`timeCountsByDefault`). On an internal request the
  dialog says its time never counts instead, and the service stores it as not counting whatever
  the form sent.

Logging time is a change to the request like any other (`changeRequest`): it counts against the
limit of request changes, checks the actor's rights again in its transaction (the right to log for
someone else too), and locks the actor and the colleague before the request (`alsoLock`). A staff
member signed in as a user may log time as that user's work, and the entry records them
([decision 0028](decisions/0028-request-work-while-signed-in-as-a-user.md)).

## What it leaves

- **The entry** (`request_time`): the request, who worked (`user_id`, empty once their account is
  gone), the day (`worked_on`), the time as typed (`minutes`), the rounding it got and the rounded
  time (`rounded_minutes`, checked against the two in the database), whether it counts, what was
  done, a version number (1 when it's logged), and `removed_at`, which stays empty while it counts
  for anything. `shown` stays off: it's for time the company may read, which comes later.
- **A line in the history:** a `time` entry (`logged`, and later `changed` or `removed`;
  `TIME_CHANGES`), by whoever logged it, on the staff's side. It's in `STAFF_ONLY_ENTRY_KINDS`, so
  nobody at a company gets it, and it's under **Other changes** in the activity groups. It emails
  nobody, tells no webhook and doesn't move the request's last activity. The conversation reads it
  from the version it made: "Logged 1 h 15 min worked on Mon, Nov 30, 2026.", "Logged 2 h that Sam
  worked on …", with **Not counted** when it doesn't count (never on an internal request).
- **Its version** (`request_time_version`): the entry as that change left it, with its version
  number, tied to the history entry (`entry_id`, one each). Every change leaves one, the first too,
  so each version can be read later with who made it and when.

## Who sees it

The Time card is only for the staff (`requests:view-internal`, every staff role) while logging
time is on (`getRequest`'s `time`, `src/server/requests/detail-time.ts`). It shows how much time
was logged and how much of it counts (on an internal request, that it never counts), and every
entry that wasn't removed, newest day first: the rounded time, **Not counted** when it doesn't
count, what was done, who worked it and the day, and the time as typed when rounding changed it.
The first five show, then **Show all**. Someone at the company sees no time yet: neither the card
nor the history lines.

## In the code

- `src/lib/hours/`: the roundings, the limits and `roundUpMinutes`, free of server code.
- `src/lib/calendar.ts`: hours and minutes, the duration fields' values and today in a zone, which
  SLAs use too.
- `src/lib/requests/rules.ts`: `mayLogTime`, `mayLogTimeForOthers` and `timeCountsByDefault`.
- `src/db/schema/hours.ts`: `request_time` and `request_time_version`.
- `src/server/hours/`: the settings. It never imports the requests.
- `src/server/requests/time.ts`: logging time; `detail-time.ts`: the Time card's data.
- `src/app/(app)/requests/[number]/request-time.tsx` and `log-time-dialog.tsx`: the card and the
  dialog; `src/app/(app)/admin/settings/requests/hours-settings-form.tsx`: the settings.
