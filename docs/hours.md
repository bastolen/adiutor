# Logged time

Back to the [documentation](README.md).

The staff log the time they spend on requests, on each request's page, and correct or remove it
there. Each entry is rounded up as Settings says, says whether it counts, and keeps every version of
itself. Why it works this way is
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

## Correcting and removing time

Each entry in the Time card has **Change** and **Remove** for whoever may correct it
(`mayChangeTime`): the staff who log time correct and remove their own, and staff Admins and
Managers (`requests:manage-time`) anyone's. Nobody changes the time of a deactivated company's
request.

- **Change** (`changeTime`) opens the Log time fields as the entry is now (`TimeFields`, shared
  with Log time), and takes the same days, times and descriptions. The entry keeps the rounding it
  was logged with, so its rounded time is worked out again with that rounding, never a newer one.
  Staff Admins and Managers may give it to a colleague: someone newly chosen must be active and
  work on requests (`errors.time.notWorker`), but a colleague who left, or whose account is gone,
  keeps the time they worked, which stays correctable (the form sends `keep`, `KEEP_TIME_WORKER`).
  A correction that changes nothing changes nothing and leaves no line in the history.
- **Remove** (`removeTime`) asks first (`ConfirmDialog`). The entry no longer shows or counts, and
  its row stays, with `removed_at` set. The focus moves to the card's heading.

Both send the version the page showed, and are refused when the entry was changed or removed
meanwhile (`conflict`, `errors.time.changed`); the page is then refreshed (`refreshOnConflict`), so
it shows the entry as it is. Like logging time, they're changes to the request (`changeRequest`)
that count against the limit of request changes, check the actor's right to change someone else's
time again in their transaction, and lock the actor and the colleagues whose time it is or becomes
before the request (`alsoLock`), then the entry itself. A staff member signed in as a user may correct and remove that
user's time, and each change records them.

## What it leaves

- **The entry** (`request_time`): the request, who worked (`user_id`, empty once their account is
  gone), the day (`worked_on`), the time as typed (`minutes`), the rounding it got and the rounded
  time (`rounded_minutes`, checked against the two in the database), whether it counts, what was
  done, a version number (1 when it's logged, one more with each change), and `removed_at`, which
  stays empty while it counts for anything. `shown` stays off: it's for time the company may read,
  which comes later.
- **A line in the history:** a `time` entry (`logged`, `changed` or `removed`; `TIME_CHANGES`), by
  whoever made the change, on the staff's side. It's in `STAFF_ONLY_ENTRY_KINDS`, so
  nobody at a company gets it, and it's under **Other changes** in the activity groups. It emails
  nobody, tells no webhook and doesn't move the request's last activity. The conversation reads it
  from the version it made: "Logged 1 h 15 min worked on Mon, Nov 30, 2026.", "Logged 2 h that Sam
  worked on …", "Changed time logged for … to 45 min.", "Removed 45 min logged for …", with **Not
  counted** when it doesn't count (never on an internal request).
- **Its version** (`request_time_version`): the entry as that change left it, with its version
  number, tied to the history entry (`entry_id`, one each). Every change leaves one, the first too,
  so each version can be read with who made it and when; a removal's is the entry as it was when it
  was removed.

## Who sees it

The Time card is only for the staff (`requests:view-internal`, every staff role) while logging
time is on (`getRequest`'s `time`, `src/server/requests/detail-time.ts`). It shows how much time
was logged and how much of it counts (on an internal request, that it never counts), and every
entry that wasn't removed, newest day first: the rounded time, **Not counted** when it doesn't
count, what was done, who worked it and the day, and the time as typed when rounding changed it.
The first five show, then **Show all**. An entry that was changed says **Changed**, a button that
opens how it was logged and each change since, newest first, with who did it and when; every staff
role sees these. Someone at the company sees no time yet: neither the card
nor the history lines.

## In the code

- `src/lib/hours/`: the roundings, the limits and `roundUpMinutes`, free of server code.
- `src/lib/calendar.ts`: hours and minutes, the duration fields' values and today in a zone, which
  SLAs use too.
- `src/lib/requests/rules.ts`: `mayLogTime`, `mayLogTimeForOthers`, `mayChangeTime` and
  `timeCountsByDefault`.
- `src/db/schema/hours.ts`: `request_time` and `request_time_version`.
- `src/server/hours/`: the settings. It never imports the requests.
- `src/server/requests/time.ts`: logging, correcting and removing time; `detail-time.ts`: the Time
  card's data, with each changed entry's versions.
- `src/app/(app)/requests/[number]/request-time.tsx`, `log-time-dialog.tsx`,
  `change-time-dialog.tsx` and `time-fields.tsx`: the card, its dialogs and their fields; `src/app/(app)/admin/settings/requests/hours-settings-form.tsx`: the settings.
