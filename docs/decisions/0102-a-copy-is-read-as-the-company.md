# 0102. A copy of a company's data is read as the company

- **Status:** Accepted; projects in every copy and a second copy for the staff since [0103](0103-the-staffs-copy.md)
- **Date:** 2026-12-21

## Context

A company may want what it has put into Adiutor back: its requests with their conversations and
files, its people and its reserved hours. Staff Admins may be asked for it, and an operator may need
it before a company is deleted. Without a feature for it, someone reads the database by hand, which
no company can check and no audit log records. A copy holds everything people at the company wrote,
so it must hold exactly what they may read and nothing the staff keep to themselves, and it must not
survive what is deleted for good ([decision 0099](0099-permanent-deletion.md)).

## Decision

- **A copy is read as an Admin of this one company and nobody else** (`copyReader`), through the
  services the company's own pages use (`getRequest`, `listMembers`, the company's hours), never as
  the person who asked. Someone who is an Admin at two companies, or on the staff, would otherwise
  put more in one company's copy than the company sees. What the services leave out for that reader
  is never in it, so there is no second list of what a company may read.
- **The one exception is a deactivated company:** this reader still reads its own company (the
  actor's `readsForCopyOf`, decided in `closedToMembers`), so a copy can be made before it is
  deleted. It opens no other company and no other account, and it can't change anything: its ID
  belongs to no account, so every change's re-check (`assertStillManages`) refuses it.
- **Only a company's Admins and staff Admins** can make and download one (`company:copy`), never while
  signed in as someone, and each needs their second step from the last 15 minutes, **for making and
  for downloading** (every download checks it again, as well as the person's rights and the copy's
  7 days). One copy of a company is made at a time, and at most 3 in 24 hours (`company_copy` rows
  counted, so a copy that failed or that a deletion threw away doesn't count). Downloads are limited to 60 parts an hour
  per person (`companyCopyDownloadsPerUser`). The audit log records making one and each download
  (`company_copy_made`, `company_copy_downloaded`).
- **What's in the ZIP:** `requests.csv` and, per request, a folder with `request.json` (the API's
  shape, with its conversation, deadlines, logged time as the company sees it and its files) and the
  attached files; `people.json` and `people.csv`; `hours.json` and `time.csv` once logging time is on
  and the company has reserved hours; `about.json`. **What never is in it:** internal notes,
  priorities, tags, links between requests, the staff's own custom fields, earlier versions of
  texts, and the email addresses of the staff (they show by name only, as to the company).
- **It's collected in steps by a job that queues itself** (`company-copy`): each step reads a few
  requests, then stores them, moves the copy on and queues the next step in one transaction, so a step
  that runs twice stores nothing twice. The text is **kept in the database**
  (`company_copy_entry`), so a copy works without file storage. The attached files are **read from the
  storage only while the ZIP is sent**, one at a time, and the ZIP itself is never stored.
- **A copy comes in parts of 1 GB (200 MB on Vercel)**, so one download never takes long: everything
  Adiutor writes is in the first part and the files fill the parts in order. A file larger than a part
  gets one to itself.
- **A copy is kept 7 days** once it's ready, then the hourly `company-copies` job deletes it. One
  whose step failed its last attempt is given up, and so is one that nothing is making any more, so the
  company can try again. Whoever asked gets an email (`company-copy-finished`) when it's ready or
  failed. It links to the Data tab, **never to the file**, which needs a sign-in and a confirmation.
- **Deleting for good throws copies away** (`forgetCompanyCopies`, called by deleting a
  request, an earlier version of its text and an account): a request or an earlier version of its text takes that
  company's copies, an account takes every company's, since their name can be in any of them. It
  takes a shared advisory lock (`company-copies`, the last step of "Lock order" before sessions and
  audit events), which starting a copy takes too, so a copy never starts while a deletion is
  uncommitted, and it's called after what's deleted is locked and before any of it is deleted. A step
  that is still storing finds its copy gone and stores nothing.
- **Between making a copy and downloading it,** a file that was removed from its text is left out; a
  file the storage no longer has is named in `left-out.txt` in the ZIP; and a storage that fails breaks
  the download off, so nobody takes half a copy for a whole one.
- **The ZIP is written with `yazl`**, a small package that writes a ZIP from streams.

## Consequences

- A new kind of data a company sees is added in `collect.ts`, read through the service its page
  uses; anything new that is deleted for good calls `forgetCompanyCopies`. The integration tests
  check that a deletion leaves no copy that could hold what it deleted.
- A copy is a snapshot: what changed after a step read it isn't in it, and a request deleted since it
  was listed is skipped.
- The text of a copy sits in the database for up to 7 days, and the operator's backups may hold it
  longer, like what decision 0099 lists as kept.
- A company that is deleted loses its copies with it (the foreign key).
- A deletion takes away copies someone may still have wanted to download, of every company when it's
  an account. They can make a new one at once, since the 3 in 24 hours count the copies there are.
- What was downloaded before a deletion can't be taken back.
- A copy can't be had through the API, on purpose: it is taken by a person, who confirms it each time.
- The staff don't get one company's data through a page of their own: a staff Admin's copy holds the
  same as a company Admin's.

## Alternatives considered

- **Reading as whoever asks.** Simpler, but what's in a copy would depend on who asked: a staff Admin
  would put internal notes in one a company can download, and someone at two companies would mix them.
- **Storing the ZIP in the storage.** It would need file storage for every copy, which is optional,
  would keep every file twice for a week and has to be deleted with each of them. Writing it from the
  rows while it's sent needs neither.
- **Emailing a download link.** A link in an email is read by whoever reads the mailbox and doesn't ask
  for a second step. The email only says it's ready, and the page asks for the person and their
  confirmation each time.
