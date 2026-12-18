# 0092. Milestones and labels on projects and tasks

- **Status:** Accepted
- **Date:** 2026-12-18

## Context

[Decision 0088](0088-projects-and-tasks-beside-requests.md) makes tasks their own model beside
requests. A project's tasks need two ways to be grouped: a point they work towards (a release, a
deadline) and names that sort them (design, urgent). Requests already have tags
([decision 0073](0073-tags-are-the-staffs.md)), but tags are the staff's own, and everyone who reads a
project reads its tasks, company users included. The grouping also has to survive: a task that was
once in a milestone, and a history entry that names a label, must still say what they point at years
later.

## Decision

- **Milestones and labels belong to one project** (`project_milestone`, `project_label`), read by
  everyone who reads the project and kept by whoever may edit it (`project:edit`: the staff who
  manage projects and the lead while they work on it), on the project's Settings tab. Each change
  runs under the project's row lock (`lockProjectForChange`), is refused in an archived project and
  while signed in as someone, and leaves an audit event in the `projects` group.
- **Never deleted.** A milestone is closed and may be reopened, a label is archived and may be
  restored. Both stay on the tasks that have them, and the foreign keys restrict, so no row that
  points at one can lose it. A closed milestone and an archived label are only no longer given.
- **A label's key** is made from its name when it's added, as a tag's is, and never changes. Its
  name is the project's once, in any capitals, archived labels included. A milestone's name is not
  unique.
- **Limits** (`src/lib/input-rules.ts`), counted under the project's lock: 50 open milestones and
  50 labels in use per project (closed and archived ones don't count), and, since none is ever
  deleted, 200 milestones and 100 labels per project in all, closed and archived ones included
  (counted when one is added); and 10 labels on a task. Each person's changes to milestones and
  labels are rate-limited too (`projectContentChangesPerUser`, 60 an hour).
- **A task's milestone and labels are task work** (`project:work`, through `changeTask`), in
  `src/server/tasks/milestone.ts` and `labels.ts`. They are read while the project's row is held
  `FOR SHARE`, and closing a milestone or archiving a label takes that row `FOR NO KEY UPDATE`, so
  the two take turns: one that closes first refuses the task, one the task went into first keeps it.
  Only the task's own project's milestones and labels count, and one that's closed or archived is
  never newly given, though a task keeps what it has. A milestone change sends the milestone the
  page showed (`from`) and is refused when it changed meanwhile.
- **History for every reader:** a `milestone` entry names both sides and a `labels` entry a label,
  and each moves the task's last activity. The tasks module reads milestones and labels only through
  the projects module's `index.ts`.
- **Nothing leaves the project.** No email, webhook, report or API tells of a milestone or a label,
  as with the rest of a task ([decision 0091](0091-emails-about-tasks.md)).
- **Filters:** the Tasks table and the board filter by one milestone (or none) and by up to five
  labels, a task needing every one. A value that isn't the project's narrows nothing.

## Consequences

- Closing or archiving is the only way to retire one, so a long-running project collects rows: the
  limits on those in use count only those, and the lists show the others last, while the limits in
  all keep what a project's lists and choices read bounded. A project that reaches a limit in all
  can add no more of that kind, ever.
- Everyone who reads a project sees its labels and milestones, so their names must suit company
  users too.
- A new reader of a task's milestone or labels goes through the projects module, never its tables.
- Milestones are only a grouping for now: nothing about progress or overview is built on them yet.

## Alternatives considered

- **Reusing request tags for tasks.** Rejected: tasks never go through requests (decision 0088), and
  tags are the staff's only, while a task's grouping is for every reader of the project.
- **Deleting unused milestones and labels.** Rejected: history entries and restricted keys point at
  them, and a delete would need a rule for what the history then says.
- **Staff-only labels.** Rejected: everything on a task is for every reader of its project, and a
  hidden kind of label would have to be filtered out of every read.
