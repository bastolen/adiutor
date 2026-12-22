# Background jobs

Back to the [documentation](README.md).

Adiutor does some of its work in the background: cleaning up data nobody can use any more, keeping
data only as long as it may, reminding people of invitations and sending emails that can wait a few
minutes. That work runs as jobs, in `src/server/jobs`
([decision 0018](decisions/0018-background-jobs-in-postgres-with-one-tick.md)). How to start them on
each kind of hosting is in [Background jobs](https://docs.adiutor.dev/self-hosting/background-jobs/) in the guide.

## Words

- **Tick:** one pass over the jobs, started every 5 minutes (every minute by `pnpm dev`, see
  [Development](development.md#background-jobs)). It runs the recurring jobs that are due, then the
  queued jobs that are due.
- **Recurring job:** runs on its own schedule ("scheduled" on the Jobs page).
- **Queued job:** work the app hands off to run once, at the next tick. Its **kind** says what it
  does, such as `security-notice`.
- **Run:** one recurring job's turn in a tick, or one kind's queued jobs in a tick. Every run is kept
  in the history.
- **Attempt:** one try at a queued job. A failed attempt is attempted again later, until the job is
  **given up** (`failed` in the database). Staff can **retry** a job that was given up.

## The tick

A tick runs every recurring job that's due, one after another, then the queued jobs that are due
(`runTick` in `tick.ts`), until its deadline; what's left waits for the next tick.

- **Due** means the job never ran, or its schedule named a moment since its last run started. After
  a long silence a job runs once, not once per missed moment (`isDue` in `schedule.ts`).
- **One run at a time:** a run holds its job under a lease (`job_state.locked_until`), so a second
  tick leaves the job alone. A lease row is used because PostgreSQL's session locks don't survive a
  pooled connection, such as Neon's.
- **Paused** jobs are skipped by the tick (`job_state.paused_at`). Running one by hand still works.
- **Failures** don't stop the other jobs (see [Failures](#failures)).

## The jobs

| Job                          | Schedule (UTC)            | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `leftover-provider-tokens`   | every 5 minutes           | Clears OAuth tokens a failed GitHub or Google sign-in left behind, after 10 minutes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `finished-sign-ins-as-users` | every 5 minutes           | Ends and records staff sign-ins as a user whose time is up or whose staff session is gone                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `expired-sign-in-data`       | hourly                    | Deletes expired sign-in links, codes and sessions, ended links in emails about requests, reply addresses 30 days after they expired, mails held to raise requests 30 days after they were used or expired (an unfinished one after an hour; the title and text of an expired one at once), and finished rate-limit windows                                                                                                                                                                                                                                                                                                                                                                                              |
| `task-reminders`             | hourly, at :15            | Reminds the people on an open task of its due date (decision 0091): the day before and once on a day after it passed, from 8:00 in their own time zone, queuing a `task-update` job per person; reads the tasks due within two days of today, soonest first, a page at a time until it's through them or its deadline comes; notes each reminder once per due date, also while the person's emails are off, and does nothing while projects are off. Its summary is the tasks checked and the emails queued                                                                                                                                                                                                             |
| `invitation-reminders`       | hourly, at :10            | Emails a reminder 48 hours before an invitation expires, soonest first, until its deadline; the rest go next run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `attachment-files`           | hourly, at :25            | Purges attached files never sent with a text, a request's or a task's (after 25 hours, or once the uploader's account is gone) and uploads unfinished after an hour, deletes removed files the storage kept, and deletes the files of mails held to raise requests once they're used, expired, deleted or left unfinished an hour, and the files of requests, tasks, projects and companies deleted for good, at least 10 minutes after                                                                                                                                                                                                                                                                                 |
| `planned-deletions`          | hourly, at :20            | Deletes the projects (decision 0100) and companies (decision 0104) whose planned deletion is due: starts each one, which makes it "not found" for everyone, then deletes a project's tasks or a company's requests 25 at a time, each batch in a transaction of its own, then, when that was chosen, the accounts of the people only at the company, one per transaction, each with its security email, and last the project (noting its key as taken, `retired_project_key`) or the company. A run that stops at its deadline is finished by the next one; it deletes no project while projects are off. Its summary is `deletedProjects`, `deletedTasks`, `deletedCompanies`, `deletedRequests` and `deletedAccounts` |
| `company-copies`             | hourly, at :50            | Deletes the copies of companies' data whose 7 days are over (decision 0102), and gives up those nothing is making any more (no step of theirs is queued or running, or they've been in the making for 24 hours), so the company can make another; whoever asked is emailed that it couldn't be made. Its summary is the copies deleted and given up                                                                                                                                                                                                                                                                                                                                                                     |
| `attachment-previews`        | every 5 minutes           | Draws the previews of sent files that have none, on a request's text or a task's: files attached before previews existed, or whose upload couldn't draw or store one                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `missed-deadlines`           | every 5 minutes           | Notes the SLA deadlines that passed (decision 0061): works each request's deadlines out again under its lock, then gives each passed one its line in the conversation and its webhook news, once; emails nobody and leaves the last activity alone                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `reserved-hours`             | hourly, at :40            | Emails about reserved hours (decision 0071): compares each company with a bundle with what it saw last time and queues an email per person for hours that run low or are used up because of logged time, a bundle about to expire and hours added; notes what it saw while an email is off, and does nothing while logging time is off                                                                                                                                                                                                                                                                                                                                                                                  |
| `retention`                  | daily, at 03:15           | Deletes audit events after a year, sign-in errors and other recorded errors after 7 days, and job runs, finished queued jobs, deliveries to webhooks after 30 days, the notes of mails taken for replies after 60 (as long as a mail to their reply address is read), the counts of tries at mails no longer in the mailbox after 7, and the answers kept for changes through the API sent again after 24 hours                                                                                                                                                                                                                                                                                                         |
| `incoming-mail`              | every minute (every tick) | Reads replies by email (decision 0072) and mails that raise requests or add to one (decision 0075): while incoming mail is set up, takes the 20 oldest mails in the mailbox, adds each reply from its person's own address to its request, holds a mail to the plain address from someone who may raise requests until they confirm it, refuses the rest with a notice to the account or sets them aside, and moves every mail it read to `Processed` (see [Incoming mail](email.md#incoming-mail)); does nothing while incoming mail isn't set up                                                                                                                                                                      |

`attachment-files` works on one storage connection a run, deletes each file and its preview before
its row (or, for a removed file, before noting that it's deleted: its row stays as the mark of who
removed it), and the note of a deleted request's file (`deleted_file`) only after its file,
so a run that stops halfway leaves nothing behind that the next one can't find, and does nothing
while no storage is chosen, or while its folder isn't set up as Adiutor's (see
[File storage](https://docs.adiutor.dev/self-hosting/file-storage/) in the guide). It also runs from a jobs
container, which therefore needs the storage too: the same volume, for local disk.

`attachment-previews` draws each preview as an upload does
([decision 0057](decisions/0057-small-previews-of-attached-files.md)), newest file first, on one
storage connection a run. It claims a file before it draws it (marking it as one without a
preview), so a file that brings the process down is never tried again, and a kind of file without a
preview (a log, an archive, a video whose frame never came) stays that way, so no run looks at it
again. It marks a file drawn once its preview is stored, while the file isn't removed; a preview of a
file removed meanwhile is deleted. A drawing library that won't load puts its file back and leaves
that kind for the next run while the others are drawn; a storage that fails puts the file back and
ends the run. Either is the run's failure, saying which. Like `attachment-files`, it does nothing
while no storage is chosen or its folder isn't set up.

`incoming-mail` is due at every tick, so replies by email arrive as often as the tick runs: ticking
every minute brings them within a minute. It runs last of the scheduled jobs, so a mailbox full of
mail never takes the others' time. A run that found no mail stays out of the history, and its lease
keeps two runs from reading the mailbox at once. It starts no mail past its deadline, and every call
to the mailbox has a time limit (`IMAP_STEP_TIMEOUT_MS`, 15 seconds, as long as one email may take)
that never runs past one limit after the deadline, signing out 2 seconds at most; so a slow mail
server holds the tick no longer than one email would. A mail the mailbox can't deliver within that,
or that fails to be taken, fails the run, and is tried again at the next tick; after 3 tries it's
moved to `Processed` unread (`MAX_MAIL_ATTEMPTS`), so it never holds up the mails behind it.

`planned-deletions` sits above the modules that each delete their own rows. It takes the due
projects, then the due companies, each kind with one that an earlier run started first. For a
project, it deletes 25 of its tasks in a transaction that holds the project's row, repeats until
none is left or the deadline comes, then deletes the project in one more. It never starts a project
that was cancelled, restored or not yet due, checked again under the project's row. For a company,
it does the same with its requests under the company's row, then, when that was chosen, deletes one
account per transaction and sends its `account_deleted` email once that has committed, and deletes
the company only when no request and no account to delete is left. It never starts a company that
was cancelled, reactivated or not yet due, checked again under the company's row. The files of what
was deleted are only noted (`deleted_file`) for the `attachment-files` job. One project or company
that fails doesn't hold up the others: the run goes on and counts as failed.

`retention` deletes 10,000 rows at a time until its deadline, so a large backlog is cleared over a
few runs without holding the database for long. Each chunk picks its IDs into an array first
(`id = any(array(select ... limit))`, `chunkDeleteStatement`): the `in (select ... limit)` form can be
planned as a per-row nested loop when the table's statistics say it is empty, which took seconds.

`invitation-reminders` sends 3 reminders at a time (as many as the mail pool has connections,
`SMTP_MAX_CONNECTIONS`), and never lets a run that's stopped cost an invitee their link. A run
first claims the invitation (`invitation.reminder_claimed_at`), which leaves the link alone; it
stores the reminder's new link, with `reminder_sent_at`, only once the email is out; and a reminder
that can't be sent gives the claim back. A run that's stopped mid-send (the platform's 60 seconds,
a crash) leaves its claim behind: the link they have keeps working, and after 15 minutes
(`REMINDER_LEASE_MINUTES`) the next run takes the invitation again. That costs a second reminder,
and the first one's link, if it arrived, never works.

| Kind of queued job         | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `security-notice`          | Emails a user about a security change on their account (see [Security emails](authentication.md#security-emails))                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `added-to-company`         | Emails a user that staff added them to a company; skipped when the membership is gone by then                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `staff-admin-added`        | Emails one staff Admin that someone became a staff Admin (one job per Admin, so a refusal for one never resends the others); skipped for an Admin who stepped down                                                                                                                                                                                                                                                                                                                                                                          |
| `smtp-changed`             | Emails one staff Admin that the mail server changed, when it couldn't go out straight away through the previous one (see [Where email goes](security-measures.md#where-email-goes)); skipped for an Admin who stepped down                                                                                                                                                                                                                                                                                                                  |
| `incoming-mail-changed`    | Emails one staff Admin that the mailbox replies by email are read from changed, or that replies by email were turned off (see [Where replies by email are read](security-measures.md#where-replies-by-email-are-read)); skipped for an Admin who stepped down                                                                                                                                                                                                                                                                               |
| `sign-in-provider-changed` | Emails one staff Admin that signing in with GitHub or Google was set up, changed or turned off (see [GitHub and Google sign-in](security-measures.md#github-and-google-sign-in)); skipped for an Admin who stepped down                                                                                                                                                                                                                                                                                                                     |
| `reply-notice`             | Emails someone that the reply they emailed about a request wasn't added, and why, or was added without some of its files, and which, at their account's own address (see [Incoming mail](email.md#incoming-mail)); skipped for a deactivated or deleted account, a deleted request, or files whose names were cleared because the email went already                                                                                                                                                                                        |
| `held-mail`                | Emails someone, at their account's own address, asking whether to raise the mail they sent to the support address as a request (or to add it to the request its subject names), with a link to the page that does it (see [Raising by email](email.md#raising-by-email)); makes the link only then, and is skipped while incoming mail is off, or once the mail was confirmed or expired or its person can no longer raise by email                                                                                                         |
| `webhook-delivery`         | Makes a later attempt of a delivery to a webhook when it's due: one job per attempt, queued by the attempt before it or by a staff Admin's Send again, and a first attempt queued with every delivery as a safety net (see [Retries and turning off](webhooks.md#retries-and-turning-off)); skipped when the attempt is already recorded, or the webhook is off                                                                                                                                                                             |
| `webhook-turned-off`       | Emails one staff Admin that Adiutor turned a webhook off (one job per Admin); skipped for someone who no longer manages webhooks, or a webhook that's on again or gone                                                                                                                                                                                                                                                                                                                                                                      |
| `request-update`           | Emails someone on a request what happened to it, and a staff member who chose them a new request: one job per person and piece of news, batched into one email per person and request (see [Emails](requests.md#emails)); skipped for someone who is no longer on the request or can't read it. A job can be for a webhook instead: one tick's news for a webhook about a request is one delivery, whose first attempt the job makes (see [Webhooks](webhooks.md#how-news-reaches-a-webhook)); skipped for news the webhook no longer wants |
| `task-update`              | Emails someone on a task what happened to it, or reminds them of its due date (see [Emails about tasks](projects.md#emails-about-tasks)): one job per person and piece of news, batched into one email per person and task; skipped for someone deactivated, who turned the emails off, who is no longer on the task or no longer reads its project, for a task of an archived project or while projects are off, and for news that is no longer true                                                                                       |
| `request-deadlines`        | Works the SLA deadlines of open requests out again (decision 0061) after a change that moves many at once: an SLA's times, a company's SLA, its deactivation or reactivation, the business hours, the closed days or the default time zone. 50 requests a run, each locked as a change locks it, then it queues itself for the next 50; skipped when there was nothing to work out                                                                                                                                                          |
| `hours-notice`             | Emails a company's Admin, or a staff member who chose it, about the company's reserved hours: running low, used up, a bundle about to expire or hours added (see [Emails about reserved hours](hours.md#emails-about-reserved-hours)); skipped when logging time or that email is off, the company is gone or deactivated, the person is no longer one to tell, or the news is no longer true                                                                                                                                               |
| `deletion-planned`         | Emails one staff Admin that another staff Admin planned to delete a project or a company for good, with the date and a link to its Settings, where any staff Admin can cancel it (see [Deleting a project](projects.md#deleting-a-project) and [Deleting a company](companies-and-roles.md#deleting-a-company)); one job per other active staff Admin, which can't be paused; skipped for someone who is no longer an active staff Admin, and once the deletion was cancelled or has started                                                |
| `company-copy`             | Makes one step of a copy of a company's data (decision 0102, see [A copy of a company's data](company-copy.md)): reads a few of its requests or of its projects' tasks, or its people, hours or what the copy is, stores them and queues the next step in the same transaction; a step done already does nothing, and one that fails its last attempt gives the copy up                                                                                                                                                                     |
| `company-copy-finished`    | Emails whoever asked for a copy of a company's data that it's ready, with the date it's deleted, or that it couldn't be made, with a link to the company's Data tab; skipped once the copy is gone or for someone who may no longer have it                                                                                                                                                                                                                                                                                                 |

## The endpoint

`GET /api/jobs` runs one tick (`answerTickRequest` in `endpoint.ts`). It asks for
`Authorization: Bearer <CRON_SECRET>`, compared in constant time, and is off (503) without
`CRON_SECRET`. A wrong secret answers 401 and counts against the sender's IP address, 429 past 20 in
15 minutes, but the right secret always runs the tick. It answers 200, or 500 when a run failed,
with each run's counts and whether the tick `continues`. It's public in the proxy, since it checks
its own secret, and never cached. `pnpm dev` calls it too, every minute, so its ticks run the code as
it is now (see [Development](development.md#background-jobs)).

**Continuing a tick:** when a tick stops at its deadline with work still due and it ran something,
the endpoint calls itself again after answering (`afterAnswer`, run with `after()`), so a backlog
doesn't wait for the next tick. The call goes to the app's own address (`BETTER_AUTH_URL`, never a
host from the request) with the secret, the step in `x-adiutor-tick-continuation` and, on a
protected Preview, `x-vercel-protection-bypass`. A continued call answers 202 at once and runs its
tick afterwards, so no function waits on another. It stops after 16 steps in a row
(`MAX_TICK_CONTINUATIONS`, nearly 7 minutes of extra work), or when only jobs waiting for a later
attempt are left. A continuation
that fails is logged, and the next tick takes over. `pnpm jobs:run` doesn't continue: it runs until
the queue is empty or its time is up.

## Queued jobs

The app queues a job with `queueJob(tx, kind, payload)` from `src/server/queue`, inside the
transaction of the change it belongs to, so the job only exists if the change was saved. Several
jobs of one kind go in one statement with `queueJobs(tx, kind, payloads)` (the news about a request
for everyone on it), in the order given.

- **Payload:** IDs and small settings only, such as `{ userId, kind: 'password_changed' }`. Never
  names, addresses or other personal data: the job reads what it needs when it runs. Each kind checks
  its payload with a zod schema when it's queued and when it runs.
- **Running:** the kinds take turns, one job each, oldest first (`runQueue` in `run-queue.ts`), so a
  kind with many jobs can't keep the others waiting. Jobs are taken with `FOR UPDATE SKIP LOCKED`,
  so two ticks never run the same job.
- **How it ends:** `done`, or `skipped` when what it was about is gone (say, the user was deleted).
- **Attempts:** a job that throws is attempted again after 5 minutes, then 15, an hour and 6 hours.
  After its kind's last attempt (`maxAttempts`, 5 by default) it's given up. A job whose attempt
  died (see [Failures](#failures)) is taken again, as its next attempt.

**Batches:** some jobs belong together, such as a status update and a reply on the same request
for the same person, which should make one email (the `request-update` and `task-update` jobs do exactly that). A kind declared with `batch: { group, key }` is
queued with a batch key; when the tick takes one of its jobs, it takes every waiting job with the
same key too, of any kind in the group, and hands them to the group's batch in one call (its
kinds are handled with `batchedJobRunner`, and the batch, made with `defineJobBatch`, goes in
`JOB_BATCHES`). Each job is in exactly one batch, so an email never repeats an earlier one, and a batch
that throws is attempted again with whatever was queued for its key meanwhile.

**At least once:** a job's work and the note that it's done are two steps. When the note can't be
written (the database dropped the write), only that job is attempted again, so its work can happen
twice; the jobs of its batch that were noted stay finished. A failure never puts a finished job back
in the queue (`retryQueuedJobLater` and giving up only touch jobs that are still `running`).

## Failures

A failure is recorded as an error in the app (`recordJobError`), so staff Admins look it up by its
reference under **Logs → Errors**. The run in the history keeps the reference, and so does a queued
job that failed. The server log gets the job and the reference, never the error's message, which can
quote personal data.

**The limits:** a tick starts new runs for 25 seconds from the endpoint (and when a job is run
from the Jobs page) and 4 minutes from the command line, and the recurring jobs get at most the
first half of that, so the queue always has time. On Vercel the platform stops the endpoint's
function after 60 seconds. The 25 follow from that (`REQUEST_RUN_SECONDS` in `tick.ts`): work
started just before the deadline must still end and be recorded. The longest such piece is one
email, which fails after 15 seconds (`SEND_TIMEOUT_MS` in `src/lib/email-limits.ts`; an attempt to
deliver to a webhook gives up after 10, `WEBHOOK_TIMEOUT_MS`); when that
job fails for good, the staff Admins' alert follows (below), up to another 15; then 5 seconds to
answer: 60 − 15 − 15 − 5 = 25. A lease lasts 15 minutes.

**A run that never finishes** (say, the platform stopped it at 60 seconds) fails too. A recurring
run always frees its lease when it ends, so a lease that ran out means its run died: the next tick
records it as a failed run (`recordUnfinishedRuns` in `run.ts`), once, and the job runs again at its
next scheduled moment. A queued job whose attempt died uses up that attempt.

**The staff Admins are told** when a job keeps failing (`alerts.ts`): after a recurring job's third
failed run in a row, or when queued jobs are given up. Each active staff Admin gets an email in their
own language with the error's reference, at most once a day per job, sent straight away rather than
through the queue, in time the tick keeps for it (see the limits above): an alert cut off mid-send
would be lost and still count as the day's. An alert that reached nobody (not one email could be sent, as when the mail
server is what's down) doesn't count as the day's alert: the next failure sends it.

**When the ticks stop**, no job runs and none can tell anyone. So every tick notes when it started
(the `jobs.last_tick` setting, `recordTick` in `src/server/tick-record.ts`), and when none started in the last 45 minutes
(`TICK_LATE_MINUTES`; Vercel's 15-minute schedule can fire up to 30 minutes apart), or none ever did,
the Jobs page and the dashboard of staff who see the jobs warn that background jobs aren't running
(`getTickWarning`), and the setup's server check says so too.

## History

Every run is a row in `job_run`: the job, what started it (`tick`, `cli` or `page`), when, how it
ended and what it did as counts, e.g. `{ "sessions": 12 }`, never personal data. A tick's run for a
scheduled moment that succeeded without doing anything isn't kept, or the every-5-minutes jobs would
bury the rest; its job's state still says when it last ran. Runs started by hand are always kept. The
`retention` job deletes runs after 30 days.

## From the command line

| Command                  | What it does                                                                                                   |
| ------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `pnpm jobs:run`          | One tick. Exits with 1 when a run failed, after the other jobs ran.                                            |
| `pnpm jobs:run <name>`   | Runs one recurring job now, whether it's due or paused (unless another run holds it).                          |
| `pnpm jobs:list`         | Every job with its state, last and next run; each kind of queued job with how many wait and failed; failed IDs |
| `pnpm jobs:retry <id>`   | Retries a failed queued job, with a fresh count of attempts; `--kind <name>` for every failed job of a kind    |
| `pnpm jobs:discard <id>` | Discards a failed queued job; `--kind <name>` for every failed job of a kind                                   |

## For staff

Staff Admins and Managers (`jobs:view`) see the jobs under **Logs → Jobs** (`/admin/logs/jobs`). At the
top it says what needs attention (`jobs-status.tsx`): scheduled jobs whose last run failed, failed queued
jobs, paused jobs and leftovers of a kind that's no longer used, each a link to its card, or that all is
well, which it never says while the ticks are late. Below it come the failed queued jobs (one line when
there are none); the scheduled jobs with what each does, its schedule in words, its last and
next run, and when the last tick started, all in the reader's time zone (a schedule's hour and minute come from its next run,
`nextRunOf`, so they stay right when the clocks change; one words can't say shows its cron
expression, marked as UTC); the kinds of queued job with how many wait and failed, the quiet ones (nothing
waiting or failed, not paused) behind **Show all**; and the
runs of the last 30 days that did something, failed or were started by hand. The cards and their rows
keep their order whatever is wrong, so nothing moves away from a button that was just used. Error
references link to Logs → Errors for those who may see it (`errors:view`).

Staff Admins (`jobs:manage`) also run a recurring job now (for at most 25 seconds of new work; the
page's `maxDuration` is 60), pause and resume jobs, and retry or discard failed queued jobs, one or
all of a kind (`controls.ts`). Each is recorded in the audit log, never allowed while signed in as
someone, and discarding asks first. A failed job of a kind the registry no longer lists can only be
discarded, from the page and from the command line: no tick would take it, so a retry leaves it
failed (`retryFailedQueuedJobs`). Jobs that keep Adiutor secure can't be paused (`pausable:
false`: security notices, new staff Admins, leftover provider tokens and finished sign-ins as a
user), and run even with a pause left in the database.

## Adding a recurring job

1. Add a file to `src/server/jobs/recurring/` that exports a job made with `defineRecurringJob`:
   - `name`: stable, in kebab-case, since it's stored with the job's state and history;
   - `schedule`: a cron expression in UTC with five fields, e.g. `0 6 1 * *` for 06:00 on the 1st
     (a name or schedule that's wrong stops the app from loading);
   - `run(ctx, { deadline })`: does the work and returns `{ summary }` with counts, plus `failure`
     when it finished but something went wrong. Each count is one of `JOB_SUMMARY_KEYS` in
     `src/lib/job-names.ts`, with its words in `jobs.summary.<count>`.
2. Add it to `RECURRING_JOBS` in `registry.ts` (the tick runs them in that order), and its name to
   `RECURRING_JOB_NAMES` in `src/lib/job-names.ts` in the same place, with what it does in
   `jobs.descriptions.<name>` in every language.
3. Test it next to its file (`*.int.test.ts`), calling its `run`.

A job must be safe to run again at any time. Keep each piece of work to seconds, with a time limit
on every network call (`ctx.sendEmail` has one: 15 seconds for a whole send, `SEND_TIMEOUT_MS`), and
stop starting new pieces at `deadline`, leaving the rest for the next run (see
[the limits](#failures)). A piece of work that can take longer than an email needs the tick's
deadline moved up with it (`REQUEST_RUN_SECONDS`).

## Adding a queued job

A queued job comes in two parts, in two modules, so code that queues jobs never imports the code
that runs them:

1. **Declare the kind** in `src/server/queue/` with `defineQueuedKind`, and export it from that
   module's `index.ts`: its `name` (stable, in kebab-case), its `payload` schema, and optionally
   `maxAttempts`, `pausable: false` (for jobs that keep Adiutor secure) and `batch`.
2. **Handle it** in `src/server/jobs/queued/` with `handleQueuedJob(kind, run)`, and add it to
   `QUEUED_JOBS` in `registry.ts` and its name to `QUEUED_JOB_NAMES` in `src/lib/job-names.ts`, with
   what it does in `jobs.descriptions.<name>`. `run(ctx, job)` reads what it needs with the IDs in
   `job.payload` and returns `'done'`, or `'skipped'` when what it was about is gone. It throws when
   it can't do its work, and must be safe to run again, taking seconds like a recurring job.
3. **Queue it** with `queueJob(tx, kind, payload)` in the change's transaction, and test the handler
   next to its file.
