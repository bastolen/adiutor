# 0089. Task files share the attachments table

- **Status:** Accepted
- **Date:** 2026-12-17

## Context

A task's description and comments take files, as a request's texts do
([decision 0044](0044-attachments.md)): screenshots, logs, documents. Requests already have the whole
machinery for them: one upload route the proxy leaves alone, the checks and limits of an upload,
previews drawn within limits ([0057](0057-small-previews-of-attached-files.md)), the viewer
([0058](0058-files-open-in-a-viewer.md)), downloads from `/attachments/<id>`, and the jobs that draw
previews and purge what's unsent or removed. Tasks are their own model beside requests
([0088](0088-projects-and-tasks-beside-requests.md)): their code never imports the requests', and
nobody at a company may learn of another company's files.

## Decision

How it works is in [Projects](../projects.md#files-on-a-task). The choices behind it:

- **One table, two kinds of parent:** `request_attachment` keeps its name and gains `task_id` and
  `task_entry_id`; a check allows at most one kind of parent, and a file is sent once it has one.
  So the upload, the previews, the viewer, the download routes, the daily total and the jobs need
  no second copy, and a file uploaded while writing goes with whichever text claims it.
- **What decides nobody's access is a module of its own** (`src/server/attachments/`): storing,
  claiming, serving and deleting files. Each kind of text keeps its own rules in its own module, and
  `src/server/attachment-access.ts`, above both, asks them who may upload at all and who reads a
  file. Neither the requests nor the tasks import each other, and the attachments module imports
  neither.
- **Uploading is for whoever may write somewhere:** requests (as before) or a project's tasks
  (`project:comment`), so a Finance member of a project can attach files there too; each text's
  service checks its own permission when it claims the file.
- **Whoever reads the task reads its files** (`project:view`, decided when read), every file:
  nothing on a task is the staff's alone.
- **Whoever works on the project removes a task's files, and a comment's author their own
  comment's,** in any status, as a request's files are removed at any time. The row stays as the
  mark of who removed it; nobody is told. An archived project's files, and every file while signed
  in as someone, are only read.
- **The pages' attachment pieces are shared** (`src/app/(app)/_attachments/`, the `attachments`
  catalogue), so a task's files look and work as a request's do.

## Consequences

- A change to how files are stored or served reaches requests and tasks at once; a check on who
  reads a file belongs to the text's own module, never to the attachments module.
- Every query that reads a request's or a task's files names its parent's column, and a sent file
  is one with either.
- The table's name says "request" though it holds tasks' files too; renaming it would touch every
  migration and query for no change in behaviour.

## Alternatives considered

- **A `task_attachment` table of its own:** a copy of every rule and both jobs, which would drift.
- **A generic `attachment` table with a polymorphic parent ID:** no foreign keys, so a file could
  outlive its text or point at a row of the wrong kind.
- **Tasks calling the requests' attachment services:** ties tasks to requests, against decision
  0088, and the checks would need to know about projects.
