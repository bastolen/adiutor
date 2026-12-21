# 0099. Permanent deletion

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

Only a person's account could be deleted for good. A request, or a password someone typed in one and
edited out, stayed in the database forever, so an operator who was asked to delete something had to
change the database by hand. Doing that wrong breaks what others rely on: a company's balance is
worked out from the time logged on its requests, edits are checked against how many versions a text
has, and an attached file whose row is gone stays in the storage with nothing left that names it.

## Decision

- **Only staff Admins delete for good** (`requests:delete`, internal requests too, and
  `project:delete` in every project), each time with their second step from the last 15 minutes
  (`assertMayDeleteForGood`), never while signed in as someone, and at most 60 an hour.
- **A request goes at once**, after its number is typed, whatever its status and also at a
  deactivated company. Its replies, notes, history, versions, files and the held email it came from
  go with it. There's no bin to take it back from: someone who asks for a deletion is asking for the
  data to be gone.
- **Its logged time stays, without saying what it was for:** the entry loses its request and its
  description and keeps its company, or that it was internal. Balances and the hours report are the
  same before and after.
- **An earlier version of a text loses its text and keeps its place**, with who edited it and when.
  How many versions there are is what an edit is checked against, so a missing row would let someone
  overwrite an edit they never saw.
- **Files are noted before their rows go** (`deleted_file`), and a job deletes them from the storage.
- **Webhook deliveries stay** as the record of what was sent, without the request; ones still waiting
  are cancelled. Webhooks aren't told, and nobody is emailed.
- **The API's kept answers lose their text** (`forgetKeptAnswers`): an answer kept for a call sent
  again quotes the request it raised or the time it logged. The key stays, so the same call never
  raises the request a second time.
- **The audit log says who deleted what and when**, by number only, never by title. It's the one kind
  of request work that records an audit event, since the request's history is gone.
- **Numbers aren't used again.**

## Consequences

- Emails that were sent, mails in the support mailbox, deliveries a webhook took and the operator's
  backups still hold what was deleted.
- A task made from a request keeps the title and description it was given: it's a text of the project
  by then, which others may read and work from. The dialog says so.
- Reports count what there is, so the number of requests raised or solved in a past month can go
  down. Only the hours stay.
- A new table that points at a request, or holds something of one, decides what a deletion does with
  it. `delete.int.test.ts` looks through every table for what was written on the request.
- `request_time.request_id` can be empty, so every query of time joins its request with a left join
  and takes the company from `companyOfTime`.

## Alternatives considered

- **Hiding instead of deleting.** Easier to undo, but the data is still there, which is what someone
  asked to end.
- **A waiting time for requests.** Kept for companies and projects, which hold far more. For one
  request the typed number is enough, and a password in a text should be gone now.
- **Deleting logged time too.** A company's balance would go up by hours that were worked.
- **Deleting files in the same step.** A storage that fails would then stop the deletion, or leave
  files nobody knows of.
