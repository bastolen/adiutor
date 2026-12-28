# A copy of a company's data

A company's Admins, and the staff Admins, can take a copy of everything a company has put into
Adiutor as one ZIP file: its requests with their conversations and files, its projects with their
tasks, the people at the company and its reserved hours. Staff Admins can also take **the staff's
copy**, which holds everything the staff see about the company. Both are made on the company's
**Data** tab. Why it works this way is in
[decision 0102](decisions/0102-a-copy-is-read-as-the-company.md) and
[decision 0103](decisions/0103-the-staffs-copy.md).

## What people see

- The **Data** tab (`/companies/<company>/data`) is shown to whoever has `company:copy`: an Admin of
  the company and the staff Admins. Everyone else gets the 404 page.
- **Make a copy** starts one. It needs the person's second step from the last 15 minutes (the
  step-up page and back, with the card's anchor `company-copies`), and is refused while signed in as
  someone. Staff Admins choose in its dialog whether the copy is **For the company** or **For the
  staff**; a company's Admin isn't asked and always gets the company's. Of each kind, one copy of a
  company is made at a time, and at most 3 in 24 hours.
- Only staff Admins (`company:copy-staff`) see the staff's copies, marked **For the staff**. For
  everyone else such a copy and its download address are "not found".
- The copy is made in the background. The person who asked gets an email (`company-copy-finished`)
  when it's ready, or when it couldn't be made. The email links to the Data tab, never to the file.
  For the staff's copy it has a subject of its own and warns not to pass the copy on to the company.
- A ready copy has a **Download** link per part. Each download asks for the second step again
  (from the last 15 minutes), and is limited to 60 parts an hour per person. A refused download
  brings the person back to the tab with `?refused=<reason>`, which says why above the list
  (`refusals.ts`).
- A copy can be downloaded for 7 days from when it's ready (`COMPANY_COPY_DAYS`), then it's deleted
  (within the hour, by the `company-copies` job).

## What's in the ZIP

The company's copy is read as a reader of that one company, so it holds what the company's own
people see on their pages, in the files below. The [staff's copy](#the-staffs-copy) holds more.

| File                                    | What it holds                                                                                                                                                                        |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `requests.csv`                          | One row per request: number, title, type, status, who raised it, who it's assigned to, when it was raised, its last activity and its file count                                      |
| `requests/<number>/request.json`        | The request as the API gives it, with its whole conversation, deadlines, the logged time the company sees and its files                                                              |
| `requests/<number>/files/<name>`        | A file attached to the request or one of its replies, under its own name (made unique, safe and short enough for a ZIP, `zip-path.ts`)                                               |
| `projects/ABC/project.json`             | A project: name, description, lead, staff members and companies by name, milestones and labels                                                                                       |
| `projects/ABC/tasks/ABC-1/task.json`    | A task with its whole history, oldest first (comments, status and other changes), people, checklist, subtasks, links within the project, milestone, labels, logged time and estimate |
| `projects/ABC/tasks/ABC-1/files/<name>` | A file attached to the task or one of its comments, named as a request's are                                                                                                         |
| `tasks.csv`                             | One row per task: number, project, title, status, priority, who it's assigned to, milestone, labels, due date, when it was created, estimate, logged minutes and file count          |
| `people.json`, `people.csv`             | The people at the company: name, email address, role and when they joined                                                                                                            |
| `hours.json`, `time.csv`                | The company's reserved hours and the time it sees; only while logging time is on and the company has reserved hours                                                                  |
| `about.json`                            | Which company it is, when it was asked for and finished, and the address of the Adiutor it came from                                                                                 |
| `left-out.txt`                          | Only when the storage no longer has a file: the paths of those files (`left-out-2.txt` in part 2 of several)                                                                         |

**Projects** are every project the company has access to that the copy's reader sees, archived
ones too, with all their tasks, as their pages show them. There are none while projects are turned
off. A deactivated company's copy still has them.

**What never is in the company's copy:** internal notes, priorities, tags, links between requests, the staff's own
custom fields, earlier versions of texts, and the email addresses of the staff, who show by name
only, as they do to the company. A request deleted for good isn't in it, and logged time that
outlived its request is, without the request's number or title. The company's own apps
([decision 0106](decisions/0106-apps-per-company.md)) aren't in it either: they're settings, not its data. The lists are in the
language whoever asked had then (`company_copy.locale`), and times in the files are in UTC.

## The staff's copy

It has the same files as the company's copy, with what the staff see about this company:

- internal notes, priorities, tags, the staff's custom fields and the links between requests;
- all logged time, with the staff's details (rounded minutes, whether it's shown to the company and
  whether it counts), and the staff's view of the reserved hours, bundle notes included;
- when someone did something while signed in as someone;
- `staff.json` and `staff.csv`: the staff by name, staff role and whether they're deactivated, never
  their email addresses. `people.json` is as in the company's copy.

It holds only this company's requests and the projects it has access to. A link to another company's
request, or to an internal one, gives its number only, without a title or company. Earlier versions
of texts are never in it. `about.json` says `"copy": "staff"` (the company's says `"company"`), and
the ZIP is named `<URL name>-staff-<day>`, the company's `<URL name>-<day>`.

## The reader

`copyReader` (`src/server/company-copy/reader.ts`) makes an `Actor` that is an Admin of the one
company and nothing else: no staff role, no other membership, and an ID that belongs to no account
(all zeros), so every change's `assertStillManages` refuses it. It is never the person who asked: an
Admin of two companies or a staff Admin would otherwise put more in a copy than the company sees.
For the staff's copy, `copyReader(companyId, 'staff')` is a staff Admin with the same ID; it sees
every company, so `collect.ts` and `request-json.ts` narrow what goes in to this one.

The one exception is a deactivated company. The reader's `readsForCopyOf` names the company it
reads, and `closedToMembers` (`src/server/access.ts`), `requestScope`'s `deactivatedToo` and the
projects' `visibleProjects` and `readerCompanies` (`src/server/projects/access.ts`) open that one
company to it, so a copy can be made before the company is deleted. Nothing sets
`readsForCopyOf` but `copyReader`, never `loadActor`.

## How it's made

A copy is a `company_copy` row, made in a step at a time by the `company-copy` job
([Background jobs](jobs.md)).

1. `startCompanyCopy` (`copies.ts`) checks the rights, the second step and `assertStillManages`,
   takes the `company-copies` advisory lock (`lockCompanyCopies`), refuses when one is being made
   (`errors.companyCopy.alreadyMaking`) or 3 were made in 24 hours (`errors.companyCopy.tooMany`),
   inserts the row, queues the first `company-copy` job and records `company_copy_made`. Both limits
   are per company and kind.
2. Each step (`makeCompanyCopy`, `make.ts`) reads, through `collect.ts`, what the copy's stage
   needs: `requests` (25 requests at a time, each with its whole conversation, stopping early after
   10 seconds), then `projects` (25 tasks at a time of one project, each with its whole history read
   200 entries at a time, stopping early the same way), `people`, `hours` and `about`. The row says
   where it goes on (`stage`, `cursor`, the number of the last request or task read, and in the
   `projects` stage `project_key`).
3. It then locks the copy's row (`FOR UPDATE`, only if its state, stage, cursor and project are
   still the ones it read), stores the entries (`company_copy_entry`), moves the copy on and queues the next
   step or the email, all in one transaction. A step that runs twice, or finds the copy gone, stores
   nothing.
4. The last step marks the copy `ready`, sets `endsAt` (7 days on) and queues the
   `company-copy-finished` job. A step that fails its last attempt gives the copy up
   (`giveUpCompanyCopy`: `failed`, what it held dropped, the email queued), and so does the hourly
   `company-copies` job (`tidyCompanyCopies`) for one that has no step queued or running any more (its
   last attempt was stopped halfway) or is still being made after 24 hours.

**The text stays in the database** (`company_copy_entry.content`), so a copy works without file
storage. A file is only an entry that names its attachment (`attachment_id`); its bytes are read
from the storage while the ZIP is sent, so the ZIP is never stored. Entries are divided over parts
of at most 1 GB (200 MB when `VERCEL` is `1`), by `placeInParts` (`parts.ts`): everything Adiutor
writes is in part 1 and the files fill the parts in order, a file larger than a part getting one to
itself. Several entries with one path are one file, joined in the order they were stored, which is
how `requests.csv` grows a step at a time.

## Downloading

`openCompanyCopy` (`download.ts`) is called by the route
`/companies/<company>/data/<copy>/<part>`. For every download it checks `assertNotSignedInAs`,
`company:copy` (for the staff's copy also `company:copy-staff`), that the copy is the company's, ready and not over (otherwise `not_found`), the
second step from the last 15 minutes, and the rate limit, then records `company_copy_downloaded`
(with the part) and returns a stream. The ZIP is written with [`yazl`](https://www.npmjs.com/package/yazl)
while it's sent, one file at a time (files compressed lightly, texts the usual way), so a large part
takes little memory, and the browser going away stops the storage's read too.

- A file removed from its text since the copy was made (`request_attachment.removed_at`) is left out;
  its name stays in `request.json`, as a copy is a snapshot. A text edited since is in it as it was.
- A file the storage no longer has is left out and named in `left-out.txt`; in a copy of several parts, each part
  has a list of its own (`left-out-2.txt`).
- A storage that fails, or is not set up, breaks the download off, so nobody takes half a copy for a
  whole one. The route answers with a redirect to the tab (`?refused=storage`) when it fails before
  it starts.
- `HEAD` is answered with `405`, since Next.js would otherwise run the `GET`, which records a download.

## Deleting for good

A copy must never hold what was deleted for good ([decision 0099](decisions/0099-permanent-deletion.md)).
`forgetCompanyCopies` (`src/server/forget-company-copies.ts`, which imports no other module) takes the
`company-copies` lock and deletes the copies:

- a request or an earlier version of its text (`eraseRequest`, `deleteRequestTextVersion`): that
  company's copies, and for a request also the staff's copies of every company whose requests link
  to it or whose history names it (`forgetStaffCopiesNaming`), since those name it by its number;
- an account (`deleteUser`, or with its company's deletion): every company's, since the person's
  name can be in any of them;
- a company (`startCompanyDeletion`, see
  [Deleting a company](companies-and-roles.md#deleting-a-company)): its copies, when the deletion
  starts. From then on it's "not found", so no copy of it can be made;
- a project, a task or an earlier version of a task's text (`startProjectDeletion`, `deleteTask`,
  `deleteTaskTextVersion`, through `forgetProjectCopies`): the copies of every company with access
  to the project now, any copy that holds a file under `projects/<key>/` (a company that lost its
  access since), and any copy whose next step works on the project or on a first project whose key
  it hasn't stored yet.

It's called once what's deleted is locked and **before any of it is deleted**, in the deletion's
transaction (see [Lock order](security-measures.md#lock-order)). Starting a copy takes the same
lock, so a copy never starts while a deletion is uncommitted, and a step that read what's going finds
its copy gone and stores nothing. A new kind of thing that is deleted for good calls it too.
The company can make a new copy at once: the 3 a day count the copies there are, so one that was
thrown away, or failed, doesn't count. Whoever waits for a copy that's thrown away while it's being
made gets no email about it; the Data tab no longer shows it.

## Limits

| What                           | Limit                                      |
| ------------------------------ | ------------------------------------------ |
| Copies being made per company  | 1 of each kind (a unique index)            |
| Copies per company in 24 hours | 3 of each kind (`COMPANY_COPIES_PER_DAY`)  |
| Parts downloaded per person    | 60 an hour (`companyCopyDownloadsPerUser`) |
| How long a copy is kept        | 7 days (`COMPANY_COPY_DAYS`)               |
| How long a copy may take       | 24 hours (`COMPANY_COPY_STUCK_HOURS`)      |
| A part                         | 1 GB, 200 MB on Vercel                     |

## Where the code is

- `src/lib/company-copy/` the states, stages, limits and the download's path, free of server code.
- `src/server/company-copy/` the module (`index.ts` is its API): `copies.ts`, `make.ts`,
  `collect.ts`, `collect-projects.ts`, `request-json.ts`, `task-json.ts`, `parts.ts`, `reader.ts`, `download.ts`, `notice.ts`, `zip-path.ts`.
  A new kind of data a company sees is added in `collect.ts`.
- `src/server/projects/copy.ts` (`companyProjectKeys`) and `src/server/tasks/numbers.ts`
  (`listTaskNumbers`) say which projects and tasks a copy goes through.
- `src/db/schema/company-copies.ts` the `company_copy` and `company_copy_entry` tables.
- `src/server/jobs/queued/company-copy.ts` and `company-copy-finished.ts`, and the queue's
  definitions in `src/server/queue/company-copies.ts`.
- `src/app/(app)/companies/[companyId]/data/` the Data tab, its action and the download route.
- `src/emails/company-copy-finished.tsx` the email.

Nothing about a copy is offered by the API.

## Tests

- Unit tests next to the files: `parts.test.ts`, `zip-path.test.ts`, and the email in
  `src/emails/emails.test.tsx`.
- Integration tests (`*.int.test.ts` in `src/server/company-copy/`): asking for a copy and its
  limits, making one (what's in it, what never is, a deactivated company, another reader's rights; projects in
  `projects.int.test.ts`, the staff's copy in `staff.int.test.ts`),
  downloading (the ZIP's contents, the confirmation, a missing file, a failing storage) and
  `forget.int.test.ts` (each deletion for good, also at the same moment as a step).
- End-to-end tests in `e2e/company-copy.spec.ts`: making and downloading a copy with the keyboard,
  confirming first, a refused download and who has the tab; and the page in `e2e/a11y.spec.ts`.
