# 0100. Deleting a project waits 14 days

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

[Decision 0099](0099-permanent-deletion.md) let staff Admins delete a request for good, at once. A
project holds far more than a request: its tasks, their comments, files and logged time, which
people at companies work from. Deleting one by mistake, or with a stolen session, loses all of it,
and tasks and projects could not be deleted at all, so an operator who was asked to delete one had
to change the database by hand. A task's number ("ABC-1") also stands in emails, commits and
people's notes, so it must never come to name something else.

## Decision

- **Only staff Admins delete** (`project:delete`, from `projects:delete`), never while signed in as
  someone, and at most 60 an hour, as in decision 0099.
- **A task goes at once**, like a request, after its number is typed and with their second step from
  the last 15 minutes (`deleteTask`). Its comments, files, people, checklist, links, history and
  logged time go with it. Its subtasks stay, as tasks of their own, and another task's history that
  named it only says "another task". Its number is never given again. The project's row is taken
  `FOR NO KEY UPDATE` (the other task changes take it `FOR SHARE`), so a deletion is the only change
  to any of the project's tasks while it runs and can't deadlock with them.
- **A project is planned first, and waits 14 days** (`DELETION_WAIT_DAYS`). It must be archived,
  which is the first step, and its key must be typed. Planning needs the second step from the last
  15 minutes. Restoring it is refused while its deletion is planned.
- **Any staff Admin can cancel the plan, without a second step.** Cancelling gives nothing away, and
  stopping a mistake should be quick: it leaves the project archived, as it was.
- **The other staff Admins are told** by email (`deletion-planned`), which can't be turned off, so
  a plan made by mistake or with a stolen session is noticed while it can still be cancelled.
  Nobody else is emailed. The notice on the project's page is for the staff who manage projects
  only, since companies shouldn't read of it.
- **The `planned-deletions` job starts it once it's due** (hourly, at :20) and deletes the tasks 25
  at a time, each batch in a transaction of its own, then the labels, the milestones and the
  project. From the moment it's started, the project is "not found" for everyone
  (`deletionStartedAt`), so nobody reads one that's half gone, and it can't be cancelled any more,
  because it's deleted in batches. A run that stops halfway is finished by the next one.
- **Nothing runs while projects are turned off.** If they're turned on again after the 14 days, a
  project that's due is deleted at the next hourly run.
- **Time logged on the tasks goes with them.** It never reached reserved hours, reports or balances
  (decision 0093), so nothing else changes.
- **The key is kept as taken** (`retired_project_key`, the key only) and is never given to another
  project or used as the request prefix, so "ABC-1" never names something else.
- **The audit log says who planned and cancelled it, and that it was deleted, by the project's key
  or the task's reference only**, never by name (`project_deletion_planned`,
  `project_deletion_cancelled`, `project_deleted`, `task_deleted`).
- **Finishing takes the `project-key` lock before the project's row**, like creating a project, so
  nobody takes the key in between. Planning, cancelling and starting hold the project's row, so they
  take turns.

## Consequences

- A new table that points at a task or a project decides what a deletion does with it: it goes with
  it, or its rows are emptied. The integration tests look through every table.
- Files are noted in `deleted_file` in the same transactions, and the `attachment-files` job
  deletes them later, as for requests.
- A project that can't be deleted doesn't hold up the others: the run goes on with the next and counts
  as failed, and the next run tries it again.
- What the audit log recorded before the deletion stays until its year is over: creating, renaming
  and archiving a project, and changing its milestones and labels, keep the names they had then. The
  log's page doesn't show them.
- A big project may take more than one hourly run to delete, since each run stops at its deadline.
- What decision 0099 lists as kept (sent emails, the operator's backups) holds here too.
- A planned deletion can be cancelled by any staff Admin, including one who disagrees with the
  planner: the audit log records both.

## Alternatives considered

- **Deleting a project at once.** One typed key would then be enough to lose every task, comment and
  file. A project is worked on by people at companies, so there should be time to notice.
- **A bin to restore from.** The data would still be there, which is what someone asked to end,
  and a bin needs a second way to read, hide and expire everything in it.
- **Naming the project in the audit log.** Its name can hold what was to be forgotten. The key says
  which project it was, and it's kept anyway.
