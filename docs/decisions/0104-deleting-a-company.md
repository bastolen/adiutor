# 0104. Deleting a company

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

[Decision 0100](0100-deleting-a-project-waits-14-days.md) let staff Admins delete a project for
good after 14 days. A company could still only be deactivated, so an operator asked to remove one,
with what it raised and who was at it, had to change the database by hand. A company holds more than
any project: its requests with their replies, notes and files, its reserved hours, the time logged
for it, and the accounts of the people who work there. Some of that must outlive it: the time the
staff worked is part of their totals, and the audit log has to say which company its events were
about.

## Decision

- **Only staff Admins delete a company** (`company:delete`), never while signed in as someone, with
  their second step from the last 15 minutes and at most 60 deletions an hour, as in
  [decision 0099](0099-permanent-deletion.md).
- **It's planned first, and waits 14 days** (`DELETION_WAIT_DAYS`), as a project does. The company
  must be deactivated, which is the first step, and its name typed (in any case). Reactivating is
  refused while its deletion is planned. Any staff Admin can cancel it, without a second step, which
  leaves it deactivated.
- **The other staff Admins are told** by email (`deletion-planned`, now for a company or a project).
  Nobody at the company is: they can't use a deactivated company anyway, and a notice could reach
  someone the deletion is about.
- **The `planned-deletions` job deletes it once it's due**: it marks it started
  (`company.deletion_started_at`), from when the company and its requests are "not found" for
  everyone, the staff too, and it can't be cancelled. It then deletes the requests 25 at a time, each
  as deleting one request does, without an audit event per request; then, when that was chosen, the
  accounts; then the company. A run that stops goes on at the next.
- **The accounts of the people who are only at the company go only when that's ticked** (off by
  default), and the job decides who that is again for each account, with the person's row locked:
  someone on the staff, or at another company by then, stays. Each is deleted as deleting one
  account does, and gets the same "your account was deleted" email once it's done, so nobody loses
  an account without a word.
- **Its logged time stays**, without a request or a company, and counts in the hours report as
  "Deleted companies" (and as "A deleted company" in the time CSV), so the report's totals don't
  move. Its bundles of reserved hours go: nobody can use them any more.
- **The audit log keeps the company's name** (`audit_event.company_name`, written when it's deleted)
  on the events that were about it, and finds them by it. The events themselves stay until their year
  is over, as every event does.
- **Projects the company had access to stay.** Its access goes with it, as when a company is taken
  off a project; its people left those projects' tasks when it was deactivated.
- **Every copy of its data is thrown away when the deletion starts**, and no later copy can be made
  of a company that's "not found".

## Consequences

- A new table that points at a company decides what deleting one does with it: it goes with it
  (`on delete cascade`), or it's emptied or kept without the company. The test of the job looks for
  the company's ID in every table afterwards.
- The company's row is the first lock of every step, so planning, cancelling, reactivating and the
  job take turns; deleting an account then takes the person's row, and deleting requests the copies'
  lock, then the requests', as the lock order says.
- Request numbers of the deleted requests are never given again, as for one deleted request.
- What decision 0099 lists as kept (sent emails, mails in the support mailbox, delivered webhooks,
  downloaded copies, the operator's backups) holds here too.
- A big company may take more than one hourly run to delete. Until it's done, a few of the staff's
  lists (a user's companies, the hours report) may still name it, without a way in: its page, its
  requests and its people's memberships are gone from the start, and nothing can be changed there,
  since it's deactivated and can't be reactivated.

## Alternatives considered

- **Deleting the accounts always.** Someone at the company may be on the staff or at another company
  by then, or may still want their account; the staff Admin chooses, and the job checks again.
- **Telling the company's people that it's planned.** They can't do anything about it, and the
  company is deactivated so they no longer use it; the account email tells those whose account goes.
- **Keeping the bundles.** A balance without a company to use it means nothing, and the time logged
  already keeps the totals.
