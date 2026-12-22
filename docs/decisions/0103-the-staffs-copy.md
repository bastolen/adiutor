# 0103. The staff's copy

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

[Decision 0102](0102-a-copy-is-read-as-the-company.md) gives a company what it may read of its own
data. Projects weren't in it yet, and a staff Admin's copy held the same as a company Admin's, so
what the staff keep about a company (internal notes, priorities, logged time in detail) could still
only be read from the database, which no audit log records.

## Decision

- **Every copy holds the company's projects:** those it has access to that the copy's reader sees,
  archived ones too, with their tasks, as the pages show them, a few tasks a step. Nothing while
  projects are off, and never earlier versions of texts.
- **A second kind, the staff's copy** (`company_copy.kind`), made, seen and downloaded only by staff
  Admins (`company:copy-staff`). A company's Admin never learns of one: its address is "not found".
- **It's read as a staff Admin made for the copy** (`copyReader(companyId, 'staff')`, an ID that
  belongs to no account), never as whoever asks, and narrowed to this company's requests and the
  projects it has access to. A link to another company's request or an internal one gives the number
  only. The staff are listed by name and role, never by email address.
- **The same guards as the company's copy:** the second step each time, the audit log, 7 days, parts.
  One of each kind is made at a time per company, and 3 a day of each.
- **Deleting a project, a task or an earlier version of a task's text throws copies away**
  (`forgetProjectCopies`): those of every company with access to the project now, those that hold a
  file of it, and those about to read it. Deleting a request also throws away the staff's copies of
  the other companies that name it by its number (`forgetStaffCopiesNaming`).

Details in [A copy of a company's data](../company-copy.md).

## Consequences

- A copy of either kind is read through services, so a new thing the staff see appears in the staff's
  copy only if the request or task services give it, and anything that names another company has to
  be narrowed in the copy (a linked request in `request.json`'s links and history, a deactivated
  company in `project.json`).
- The staff's copy must not be passed on to the company; the tab and the email say so.
- A deletion for good of anything of a project calls `forgetProjectCopies`, after taking
  `lockCompanyCopies` before the project's row.
- 0102 calls that lock the last step of "Lock order" before sessions and audit events. It is step 6,
  before any request's or project's row, as
  [Lock order](../security-measures.md#lock-order) says.

## Alternatives considered

- **One copy with everything, for staff Admins.** Someone could send it to the company by mistake,
  and a staff Admin couldn't take what the company itself would get.
- **Reading as the staff Admin who asks.** Their own memberships and drafts would shape the file.
- **Leaving projects out.** A company that works in a project would get only part of what it put in.
