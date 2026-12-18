# 0091. Emails about tasks

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

The people on a task ([decision 0088](0088-projects-and-tasks-beside-requests.md)) had to open
Adiutor to learn that someone commented, changed its status, assigned it to them or mentioned them,
and nothing reminded them of a due date. Requests already have the machinery: one place decides
who is told ([0031](0031-emails-about-requests.md)), a queued job per person and piece of news,
emails read again when they're sent, and links that sign their recipient in
([0036](0036-sign-in-links-in-request-emails.md)). Tasks are their own model, so their code never
imports the requests', and who may read a task is decided by its project, never by the email.

## Decision

How it works is in [Projects](../projects.md#emails-about-tasks), [Email](../email.md) and
[Links in emails about tasks](../authentication.md#links-in-emails-about-tasks). The choices behind
it:

- **One place decides who is told** (`tellPeopleOnTask`): a comment and a status change go to
  everyone on the task but whoever made them, and someone a comment mentions is told of the mention
  instead. Being assigned or subscribed by someone else, and being mentioned in a new task's
  description or newly in an edited text, are told to that person only. A title, priority, due date,
  subtask or checklist change tells nobody.
- **One job per person and piece of news,** the `task-update` kind, queued in the change's
  transaction with only IDs in its payload and batched per person and task, so one email carries
  what a tick finds. This is the requests' machinery, with a template and a reader of its own.
- **Everything is read again when the email is sent** (`readTaskUpdate`): nothing goes to someone
  deactivated, who turned the emails off, who is no longer on the task or no longer reads its
  project, and nothing about a task of an archived project or while projects are off. News that
  isn't true any more is left out. People show by name only, and a comment's files are named, never
  attached or linked.
- **A switch on the account's Preferences,** "Emails about tasks" (`user.task_emails`, on by
  default), shown only to people who see projects. It covers updates and reminders; a subscriber
  can also unsubscribe from one task.
- **Replying by email isn't for tasks:** the email carries no reply address and says so. It
  threads by task and is sent as automatic.
- **The links sign in, as a request's do.** One table (`request_sign_in_link`, with a `task_id`
  beside `request_id`; a check says exactly one is set), one endpoint and one confirmation page,
  worded for the kind. A task's link signs in only while its person reads the task's project now,
  which the tasks decide (`taskSignInTarget`, which `src/server/auth` calls; the tasks never import
  auth), and tells nothing of a task they can't read, not even its number. The session is as
  unconfirmed as a request link's.
- **Reminders are noted once per due date.** An hourly job reminds the people on an open task, who
  read its project now, the day before it's due and once on a day after it passed, from 8:00 in
  their own time zone. Each reminder is a row of `task_reminder` (unique per task, person, kind and
  due date), written in the transaction that queues its email, so a run tried again reminds nobody
  twice and a moved due date reminds again. It's written also while the person's emails about tasks
  are off, so turning them on never sends old reminders.

## Consequences

- A task's email can't be answered by replying, and a person who wants fewer emails has one switch
  for all of them.
- `request_sign_in_link` serves two kinds; every rule about request links (14 days, trusted
  devices, the rate limits, the clean-up) holds for task links, and a new one must keep both.
- The job reads the open tasks due within two days of today, soonest first, a page at a time, until
  it's through them or its deadline comes; a reminder noted already costs no access check, so a
  busy window doesn't keep later tasks from theirs, and the next run finishes what one didn't.
- `task_reminder` rows grow with due dates; they go with their task.

## Alternatives considered

- **Telling people from the request machinery:** tasks would then import the requests, which
  decision 0088 rules out.
- **A table of their own for task links:** a second endpoint, page and clean-up with the same
  rules, which would drift apart.
- **Reminders without a record, by comparing the due date with the time of the last run:** a run
  tried again, or a late tick, would remind twice or skip a reminder.
- **Replies by email on tasks:** each reply is a way to write that needs its own rules for who may
  write in a project; left for when it's wanted.
