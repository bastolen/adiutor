# Logged time and reserved hours

Back to the [documentation](README.md).

The staff log the time they spend on requests, on each request's page, and correct or remove it
there. Each entry is rounded up as Settings says, says whether it counts, and keeps every version of
itself. The staff reserve hours for companies in bundles, and the counted time is taken off them,
so they see what each company has left. Once a company has a bundle, its people see the time on its
requests that counts or is shown to them, and its Admins its Hours tab. The staff's Reports page adds
it all up per month and per company, and the staff who keep the bundles download the time and the
bundles as CSV files. An hourly job emails a company's Admins, and the staff who chose it, when its
hours run low or are used up, a bundle is about to expire, or hours are added. Why it works this way
is in [decision 0066](decisions/0066-time-logged-on-requests.md) (logged time),
[decision 0068](decisions/0068-reserved-hours-with-a-worked-out-balance.md) (reserved hours),
[decision 0069](decisions/0069-what-companies-see-of-their-hours.md) (what companies see) and
[decision 0071](decisions/0071-emails-about-reserved-hours.md) (the emails).

## Turning it on

Logging time is off until a staff Admin turns it on, on **Settings › Requests**, with **Edit** beside **Time and
reserved hours** (`/admin/settings/requests#request-basics`; `setHoursSettings` in `src/server/hours/`):

- **Log time on requests** (`hours.enabled`). While it's off, nothing about logged time or reserved
  hours shows anywhere (the Time card, the history lines, "Time counts" on the request types, the
  companies' Hours tab), every change to them is refused (`errors.time.off`), and what was logged
  and the bundles are kept for when it's turned on again.
- **Round time up to** (`hours.rounding`): the minute (no rounding, to begin with), or 5, 10, 15 or
  30 minutes (`TIME_ROUNDINGS` in `src/lib/hours/`). Each entry is rounded up when it's logged and
  keeps that rounding; a new one is for time logged from then on.
- **Reserved hours are low below** (`hours.low_minutes`): 2 hours to begin with, from 1 minute to
  999 hours (`errors.hours.lowLimit`). One limit for every company: a balance below it is **Low**.
- **Emails about reserved hours**: whether each of the four goes out, **Running low**
  (`hours.email_low`), **Used up** (`hours.email_used_up`), **About to expire**
  (`hours.email_expiring`) and **Hours added** (`hours.email_added`), for the whole of Adiutor;
  all four are on to begin with (`HOURS_NOTICE_KINDS` in `src/lib/hours/`).

Only staff Admins (`staff:manage`) see the setting, and a staff member signed in as a user can't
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
  (`timeDescriptionSchema`). The field says the company may get to read it.
- **Counts:** ticked as the request type says (`timeCountsByDefault`). On an internal request the
  dialog says its time never counts instead, and the service stores it as not counting whatever
  the form sent.
- **Show to** the company, only while Counts is unticked: the company then sees the time, marked
  **Not counted** (see [What a company sees](#what-a-company-sees)). Time that counts is shown
  anyway, so the service stores `shown` only for time that doesn't count, on a company's request.

The dialog's description says what the company sees: time that counts, and time shown to it, from
the first day of its reserved hours; on an internal request, that only the staff see it.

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
  with Log time), and takes the same days, times and descriptions. Time that comes to count is no
  longer marked as shown; ticking or unticking **Show to** alone is a change of its own. The entry keeps the rounding it
  was logged with, so its rounded time is worked out again with that rounding, never a newer one.
  Staff Admins and Managers may give it to a colleague: someone newly chosen must be active and
  work on requests (`errors.time.notWorker`), but a colleague who left, or whose account is gone,
  keeps the time they worked, which stays correctable (the form sends `keep`, `KEEP_TIME_WORKER`).
  A correction that changes nothing changes nothing and leaves no line in the history.
- **Remove** (`removeTime`) asks first (`ConfirmDialog`). The entry no longer shows or counts, and
  its row stays, with `removed_at` set. The focus moves to the card's heading.

Change sends the version its dialog opened with (`keptFields`) and Remove the one the page showed,
and both are refused when the entry was changed or removed meanwhile (`conflict`,
`errors.time.changed`); the page is then refreshed (`refreshOnConflict`), so it shows the entry as it
is. In the dialog the refusal says to close it to see the change (`errors.time.changedInDialog`),
since a second Save would be refused too. Like logging time, they're changes to the request
(`changeRequest`) that count against the limit of request changes, check the actor's right to change
someone else's time again in their transaction, and lock the actor and the colleagues whose time it
is or becomes before the request (`alsoLock`), then the entry itself. A staff member signed in as a
user may correct and remove that user's time, and each change records them.

## What it leaves

- **The entry** (`request_time`): the request (empty once it was deleted, see [When a request is
  deleted](#when-a-request-is-deleted)), who worked (`user_id`, empty once their account is
  gone), the day (`worked_on`), the time as typed (`minutes`), the rounding it got and the rounded
  time (`rounded_minutes`, checked against the two in the database), whether it counts, what was
  done, whether it's shown to the company although it doesn't count (`shown`, which the database
  refuses together with `counts`), a version number (1 when it's logged, one more with each
  change), and `removed_at`, which stays empty while it counts for anything.
- **A line in the history:** a `time` entry (`logged`, `changed` or `removed`; `TIME_CHANGES`), by
  whoever made the change, on the staff's side. It's in `STAFF_ONLY_ENTRY_KINDS`, so
  nobody at a company gets it, and it's under **Other changes** in the activity groups. It emails
  nobody and doesn't move the request's last activity. It's news for the webhooks that chose
  logged time (`time`, see [Webhooks](#webhooks)). The conversation reads it
  from the version it made: "Logged 1 h 15 min worked on Mon, Nov 30, 2026.", "Logged 2 h that Sam
  worked on …", "Changed time logged for … to 45 min.", "Removed 45 min logged for …", with **Not
  counted** when it doesn't count (never on an internal request).
- **Its version** (`request_time_version`): the entry as that change left it, with its version
  number, tied to the history entry (`entry_id`, one each). Every change leaves one, the first too,
  so each version can be read with who made it and when; a removal's is the entry as it was when it
  was removed.

## When a request is deleted

Deleting a request for good ([decision 0099](decisions/0099-permanent-deletion.md), see
[Requests](requests.md#deleting-a-request)) keeps the time logged on it, so a company's balance,
usage and months and the hours report are the same before and after.

- **What stays:** every entry that wasn't removed. It loses its request (`request_id` is empty) and
  its description (empty), and keeps who worked, the day, the times, whether it counts and whether
  it's shown. `deleted_from` says what the request was (`company` or `internal`), and `company_id`
  names its company for a company's request, while that exists. The database checks the three
  together (`request_time_deleted_from_fits`, `request_time_company_fits`).
- **What goes:** the entries that were removed, since they counted for nothing, and the versions of
  every entry, with the request's history.
- **How it shows:** the Hours tab's list of time and the hours report's CSV file name it "A deleted
  request", without a number or a link; the file leaves the number's cell empty and its type and
  description empty. Time from a deleted internal request still never counts, and nobody at a
  company sees it. The staff can't correct or remove such an entry anymore.
- **When the company is deleted too** ([decision 0104](decisions/0104-deleting-a-company.md), see
  [Deleting a company](companies-and-roles.md#deleting-a-company)): `company_id` is emptied, so the
  entry has no request and no company. The hours report counts it in its own row, **Deleted
  companies**, and the CSV file of time names its company "A deleted company", so the report's
  totals don't move. The company's bundles go with it.
- **In the code:** every query of time joins its request with a left join and takes the company
  from `companyOfTime` (`coalesce` of the request's company and `request_time.company_id`), or
  filters with `timeOfCompany`, in `src/server/hours/company-time.ts`; `seenByCompany` takes it
  too.

## Who sees it

The Time card shows while logging time is on (`getRequest`'s `time`,
`src/server/requests/detail-time.ts`). The staff (`requests:view-internal`, every staff role) see
all of it (`audience: 'staff'`): how much time was logged and how much of it counts (on an
internal request, that it never counts), and every entry that wasn't removed, newest day first:
the rounded time, **Not counted** when it doesn't count, **Shown to** the company when it's shown,
what was done, who worked it and the day, and the time as typed when rounding changed it. The
first five show, then **Show all**. An entry that was changed says **Changed**, a button that opens
how it was logged and each change since, newest first, with who did it and when; every staff role
sees these. Someone at the company gets the company's view of the card, described next, and never
the history lines.

### What a company sees

A company sees time only once it has a bundle that isn't removed, and then only time worked from
the first day of its earliest bundle that counts, or that is shown to it, and wasn't removed. One
SQL condition says so, `seenByCompany` (`src/server/hours/company-time.ts`), and every query that
reads time for someone at the company uses it:

- **A request's Time card** for everyone at the company (`audience: 'company'`,
  `loadCompanyTimeRows`), once it sees some time on the request: how much of it is taken off the
  company's reserved hours, and each entry with what it counts as (time that doesn't count as it was
  typed, marked **Not counted**, outside the total), what was done, who worked it and the day.
  Never the time as typed of time that counts, the rounding, the versions, controls or the balance.
- **The Hours tab** for its Admins (`hours:view` in the company's Admin role,
  `showsCompanyHours`), described under [Where it shows](#where-it-shows).
- **Mentions:** someone at the company may mention the staff whose time on the request it sees
  (`listMentionable`), as they may mention the staff who replied.

What's for the staff only is decided with `requests:view-internal` in the services, never with
`hours:view`, which a company's Admin has too.

## Reserved hours

The staff reserve hours for a company in **bundles**, which they add on its **Hours** tab
(`/companies/[companyId]/hours`). The tab shows while logging time is on (`showsCompanyHours`), to
every staff role (`hours:view`), and to the company's Admins once it has a bundle that isn't
removed. Its Clients and Watchers don't get it.

### Bundles

The staff who keep reserved hours (`hours:manage`: staff Admins, Managers and Finance) add, change
and remove bundles (`addBundle`, `changeBundle` and `removeBundle` in
`src/server/hours/bundles.ts`), also of a deactivated company. A bundle has:

- **Hours reserved**, in hours and minutes (`DurationFields`): at least 1 minute, at most 9,999
  hours (`errors.hours.bundleTime`).
- **First day** and an optional **last day**, from 2000 to 2099 (`validation.bundleDay`); the last
  day is on or after the first (`errors.hours.bundleEnds`). What's left after the last day expires;
  without one, the hours don't expire.
- An optional **reference**, such as an order number (100 characters), which the company's Admins
  see, and an optional **note** for the staff (300 characters), each one line by the rules for
  short texts.

A company has at most 200 bundles that aren't removed (`BUNDLES_MAX`, `errors.hours.tooMany`): far
more than anyone reserves, and a bound on the work every balance does. It's counted without a lock,
so two bundles added at the same moment can pass it by one; it bounds work, it isn't a rule anyone
relies on.

Every change, the first too, leaves the bundle as it then is in `hours_bundle_version` (`added`,
`changed` or `removed`; `BUNDLE_CHANGES`), with who made it, and an audit event
(`hours_bundle_added`, `hours_bundle_changed`, `hours_bundle_removed`, with the company, and what
the bundle was and became). A change that changes nothing leaves nothing. A removed bundle keeps its
row (`removed_at`), stays in the list marked **Removed**, and counts for nothing. Deleting the company
for good is the one thing that deletes its bundles, the removed ones too. A change or
removal sends the version the page showed (the change's dialog the one it opened with,
`keptFields`), and is refused when the bundle was changed or removed meanwhile (`conflict`,
`errors.hours.bundleChanged`); the page is then refreshed, and in the dialog the refusal says to
close it to see the change (`errors.hours.bundleChangedInDialog`), since a second Save would be
refused too. The rights are checked before the transaction, which then locks only the bundle's
row, never the company's. A staff member signed in as a user can't change bundles.

### The balance

The balance is worked out every time it's read, never stored (`hoursBalance` in
`src/lib/hours/balance.ts`), from the bundles that aren't removed and the counted time of the
company's requests: the rounded minutes of the entries that count and weren't removed, per day
(`company-hours.ts`). It walks the days in order:

- A bundle's hours are there from its first day. Counted time is taken off the bundle that ends
  first: one with a last day before one without, then the one that started first
  (`bundleTakeOrder`).
- What's left of a bundle after its last day expires.
- Time can go over: the balance goes below zero, and the next bundle to start makes that up first.
- Time worked before the company's first bundle starts is never taken off.
- Bundles that start after today are counted apart (**upcoming**).

For example, 10 hours from 1 January to 31 March and 20 hours from 1 February without a last day,
with 4 hours worked in January and 8 in February: the first bundle is used up, 2 hours come off the
second, and 18 hours are left. A bundle added or changed with a first day in the past takes off the
time counted since that day at once, so its dialog says what the balance becomes as it's typed
(worked out in the browser with the same function, from the counted time per day the page passes
only to those who change bundles). It also shows the company the time since that day, so the dialog
says how many more entries the company gets to see (`entriesNewlySeen` in `src/lib/hours/seen.ts`,
from the entries per day the company would see, `seenEntries`).

How the balance stands (`hoursLevel`): **none** before a bundle has started, **used up** once
nothing is left (at zero, or over: below it), **low** below the low limit, and enough otherwise.
Every screen that says the hours are used up asks this one rule, so they agree at exactly zero.

### Where it shows

- **The Hours tab:** the balance, with **Low** or **Used up**, the time counted since the first
  bundle started and what bundles still to come add; the bundles, the latest first day first, with
  what's used and left of each (or what expired), their reference and note, and **Changed**, which
  opens how a bundle was added and changed; **By month** (card `company-hours-months`), this month
  and the 11 before, with the hours **Reserved** (a bundle's hours count in the month of its first
  day), the time **Counted** and, for the staff, **Not counted** (in the month it was worked), as a
  graph above a table ([Reports and graphs](reports.md#the-graphs)), with the rules behind **How this
  is counted**; and a table of all the time
  logged on the company's requests (`COMPANY_TIME_TABLE`), the latest day first, removed time left
  out.
  The company's Admins (`audience: 'company'`) get the balance, the bundles that aren't removed
  with their references, without notes, **Changed** or how often a bundle changed (its
  `version`), and only the time the company sees, as it sees it: **By month** shows them only the
  counted time that `seenByCompany` covers, no **Not counted** column, and in its rules nothing about
  rounding or removed time and bundles.
- **A request's Time card:** for the staff with `hours:view`, what the company has left, with a
  link to its Hours tab (`readCompanyBalance`, `getRequest`'s `time.balance`); none before a bundle,
  nor on an internal request. Once the hours are used up, Log time says so, and logs the time all
  the same.

## The hours report

While logging time is on, the staff's Reports page (`/admin/reports`, `reports:view`) has an
**Hours** tab after its others (`ReportsHeader`, `showsHoursReport`); the Hours tab is
`/admin/reports/hours` (`getHoursReport` in `src/server/hours/report.ts`). Every staff role reads it
(it also needs `hours:view` and `requests:view-internal`, which every staff role has); a company's
Admin, who has `hours:view` only for their own company, never does. It's "not found" while logging
time is off. Its months are this month and the 11 before (`reportMonths` in
`src/lib/hours/report.ts`), as days of the default time zone. Removed time and removed bundles count
for nothing, and time counts as it's rounded, so logged time is always counted plus not counted.
**By month** and **Reserved hours left** draw their numbers above their tables
([Reports and graphs](reports.md#the-graphs)).

- **By month** (card `hours-months`): per month, the hours **Reserved** (a bundle's hours count in
  the month of its first day), and the time **Logged**, **Counted** and **Not counted** (in the
  month it was worked), across every company and internal request. A dash, read as "None", stands
  for no time.
- **By company** (card `hours-companies`, table `HOURS_COMPANIES_TABLE`): the same per company with
  any in the 12 months, by name ignoring case, each linking to its Hours tab, and the time on
  internal requests in the table's foot (it never counts), with the time of companies deleted for
  good in one row below it, **Deleted companies**. Its **Month** menu (`?month=`, one of the
  report's months; any other counts as none) narrows it, and the file of time, to one month.
- **Reserved hours left** (card `hours-balances`, table `HOURS_BALANCES_TABLE`): every company with
  a bundle that isn't removed, with what it has left today (`hoursBalance`), **Low** or **Used up**
  (`hoursLevel`, with the low limit), what's over, or **Not started** before its first bundle, and
  the hours of the bundles that **Start later**. It sorts by what's left, the least first
  (companies whose bundles haven't started last), or by name ignoring case.

### The CSV files

The staff who keep reserved hours (`hours:manage`: staff Admins, Managers and Finance) get a link
under each table to download it as a file, a plain `<a download>` (`DownloadLink`), never a link
the router would prefetch. Each file is a route that reads the actor and calls its service, which
checks `hours:manage` itself (`exportTime` and `exportBundles` in `src/server/hours/export.ts`);
anyone else, and everyone while logging time is off, gets "not found". The files are UTF-8 with a
byte order mark and CRLF line ends, in the reader's language, kept by no cache
(`Cache-Control: private, no-store`), and written by `toCsv` (`src/lib/csv.ts`). Their cells are
separated as a spreadsheet in the reader's language expects (`csvSeparator`): by a semicolon where
the decimal mark is a comma (nl-NL, es-ES), by a comma elsewhere (en-US), so Excel opens them in
columns. Every text cell is quoted, and one that starts with `=`, `+`, `-` or `@` (after spaces,
also in their full-width forms), a tab or a line break gets a leading `'`, as does such a start
right after a `;` or `,` inside the text, where a spreadsheet that splits on the other sign would
begin a cell: a spreadsheet never reads someone's text as a formula. Numbers stay numbers.

- **The time** (`/admin/reports/hours/time`, `?month=` as the Month menu has it): every entry that
  isn't removed in the 12 months or the month, the oldest day first: the day, the company and its
  URL name (none for an internal request; "A deleted company" and no URL name for one deleted for
  good), the request's number and title, its type, who worked it
  (none once their account is deleted), the minutes as typed and as counted, whether it counts,
  whether the company sees it (as its own views decide, `seenByCompany`: it counts or is shown to
  the company, and was worked from its first bundle's first day on; never on an internal request),
  and what was done. Time from a deleted request has no number, "A deleted request" as its title
  and nothing else of the request. Named `time-2026-11.csv`, or
  `time-2026-01_2026-12.csv` for the 12 months.
- **The bundles** (`/admin/reports/hours/bundles`): every bundle, the removed ones too, by company
  name ignoring case and first day: the company and its URL name, the minutes reserved, the first
  and last day, the reference and the note, its state, the minutes used, left and expired today,
  and whether it's removed (a removed one has no state or use, and one that starts later nothing
  used, left or expired yet). Named after the day, `bundles-2026-12-09.csv`.

## Emails about reserved hours

The `reserved-hours` job (hourly at :40, `checkHoursNotices` in `src/server/hours/notices.ts`)
looks at every company with a bundle that isn't removed, the one looked at longest ago first, each
in a transaction of its own that holds a lock on that company's check (so two checks never tell the same news). It works the balance out and
compares it with what it saw last time: the level (`hoursLevel`) and the total of counted time on
the company's requests, rounded, whatever the bundles. While logging time is off it does nothing.

- **Running low** (`low`): the level was enough and is now **Low**, and the counted time rose since
  the last look (`levelNews` in `src/lib/hours/notices.ts`).
- **Used up** (`usedUp`): the level was enough or low and is now **Used up**, and the counted time
  rose. Hours that expire, a bundle that's reduced, removed or not started yet, and a raised low
  limit change the level without an email: the job notes the new level all the same.
- **About to expire** (`expiring`): a bundle whose last day is today or within 30 days
  (`EXPIRY_NOTICE_DAYS`, `expiresSoon`), with hours left, once per last day
  (`hours_bundle.expiry_told_for`), so a moved last day is warned of again.
- **Hours added** (`added`): a bundle that isn't told of yet (`hours_bundle.added_told_at`), to
  everyone but the staff member who added it. A new bundle that already ends within 30 days gets
  this email only, which names its last day.

The first look at a company notes what it sees and tells nothing of its balance, and the migration
took every bundle that was there before as told of (with its last day, when that was within 30
days), so nothing old goes out. A company without a bundle loses its row and starts afresh with its
next one. While an email is switched off in Settings, or the company is deactivated, the job notes
what it sees and what it would have told all the same, so turning it on again sends nothing old.

Who gets them (`hoursNoticeRecipients` in `src/server/hours/notice-recipients.ts`): the company's
Admins (`hours:view` in it) unless they turned them off (`user.hours_emails`, on to begin with),
and the staff who keep reserved hours (`hours:manage`) once they turned them on for themselves
(`user.staff_hours_emails`, off to begin with). Each chooses on their account's Preferences page,
in the **Emails about reserved hours** row (`#emails`, which the emails' footers link to;
`ownHoursEmails` and `setOwnHoursEmails` in `src/server/people/hours-emails.ts`), shown while
logging time is on to the staff who keep reserved hours and the Admins of an active company with a
bundle; a staff member signed in as a user can't change it. Deactivated accounts get none, and someone who is
both chooses as staff and gets only the staff's emails. Clients, Watchers and Support get none. The job queues one `hours-notice` email per person and piece of news in the company's
transaction (`hoursNoticeJob`: the person, as whom, the company, the kind and the bundle, by ID
only); each is read again when it's sent (`readHoursNotice`) and skipped when logging time or that
email is off, the company is gone or deactivated, the person is no longer one to tell, the bundle
was removed, the level is no longer the one it tells of, or a bundle about to expire has a new last
day or nothing left. The email (`src/emails/hours-notice.tsx`) names the company, what it has left
and the bundle's hours, days and reference, and links to the company's Hours tab.

## Webhooks

Logged time is a webhook event of its own, `time` ("Logged time" in Settings), which a webhook
hears of only once a staff Admin chooses it ([decision 0046](decisions/0046-webhooks.md)): the
webhooks from before it don't get it. Each change of time (`logTime`, `changeTime`, `removeTime`)
queues it in its transaction, from `recordTimeChange`, for the webhooks that chose it and cover the
request's type; a correction that changes nothing queues nothing. Like every webhook, it's for a
place that the staff alone read, and the note under the events says so.

What's sent is read when it's sent (`readWebhookNews`): the entry as that change left it (its
version), with every detail the staff see of it. That's the logged time's ID and version, who
worked it by name (`null` once their account is gone), the day, the typed and the counted minutes,
the rounding, whether it counts, whether it's shown to the company, and what was done, with
`change` (`logged`, `changed` or `removed`) and who made the change, by name and side. Never a user
ID, an address or who was signed in as whom, and nothing about time in the request's own fields,
so a webhook that didn't choose it learns nothing of it. A chat message says it as the history
does, with the person's name: "Ann Admin logged 1 h 15 min that Sam Support worked on …: Replaced
the toner".

While logging time is off, nothing about it is told: news queued before it was turned off is left
out when it's sent. Settings neither offers nor shows the event (`listWebhookEvents`), and a webhook
keeps the choice it had (`checkedFields` in `src/server/webhooks/manage.ts`), as a request type
keeps whether its time counts. Once logging time is on again, a webhook that chose it hears of
logged time again, wherever it sends by then.

## In the code

- `src/lib/hours/`: the roundings, the limits and `roundUpMinutes`, the balance
  (`hoursBalance`, `hoursLevel`) and which news the emails tell (`notices.ts`), free of server code.
- `src/lib/calendar.ts`: hours and minutes, the duration fields' values and today in a zone, which
  SLAs use too.
- `src/lib/requests/rules.ts`: `mayLogTime`, `mayLogTimeForOthers`, `mayChangeTime` and
  `timeCountsByDefault`.
- `src/db/schema/hours.ts`: `request_time`, `request_time_version`, `hours_bundle`,
  `hours_bundle_version` and `company_hours`.
- `src/server/hours/`: the settings, the bundles (`bundles.ts`), what the staff and the company's
  Admins read of a company's reserved hours (`company-hours.ts`), which time a company sees
  (`company-time.ts`, `seenByCompany`), the hours report (`report.ts`), its CSV files
  (`export.ts`) and the emails (`notices.ts`, `notice-recipients.ts`). It never imports the
  requests.
- `src/server/jobs/recurring/reserved-hours.ts` and `src/server/jobs/queued/hours-notice.ts`: the
  hourly check and the email it queues.
- `src/lib/hours/report.ts`: the report's months and the period a month chooses; `src/lib/csv.ts`:
  the CSV text, safe against formulas.
- `src/lib/hours/seen.ts`: the pure mirror of `seenByCompany` the bundle dialog works with.
- `src/server/requests/delete.ts` keeps the time of a request that's deleted (`keepTime`).
- `src/server/requests/time.ts`: logging, correcting and removing time; `detail-time.ts`: the Time
  card's data, the staff's with each changed entry's versions and the company's;
  `read-webhook-news.ts`: what a webhook is told of a change of time.
- `src/app/(app)/requests/[number]/request-time.tsx`, `log-time-dialog.tsx`,
  `change-time-dialog.tsx` and `time-fields.tsx`: the card, its dialogs and their fields;
  `src/app/(app)/admin/settings/requests/hours-settings-dialog.tsx`: the settings;
  `src/app/(app)/companies/[companyId]/hours/`: the Hours tab (bundles as compact rows) and its bundle dialog;
  `src/app/(app)/admin/reports/hours/`: the hours report, its cards and the routes of its files.
