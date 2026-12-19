# 0094. A project's overview, worked out when it's read

- **Status:** Accepted
- **Date:** 2026-12-19

## Context

A project's Overview tab should open with its numbers: where its tasks stand, what is overdue, how
far its milestones are and who has the open work. The numbers must agree with the Tasks list they
describe, never name someone a reader may not see, and stay right while people change tasks all
day. Tasks are their own model ([decision 0088](0088-projects-and-tasks-beside-requests.md)), and
nothing of a project may reach a request list or a report.

## Decision

How it works is in [Projects](../projects.md#the-overview). The choices behind it:

- **Never stored:** `readProjectOverview` works every number out when the page is read, from one
  access check and a handful of grouped queries on the pool. A stored counter would drift from the
  tasks, and what is overdue differs per reader, since "today" is the reader's own in their time
  zone. The queries are small: every one is by the project, and `task` is indexed by its project
  (`task_project_number_idx`, `task_project_activity_idx`).
- **The same for everyone who reads the project:** a company's Watcher sees what the staff see,
  because nothing on a task is the staff's alone. People show by name with their key in the project,
  never an ID or an address, and an archived project shows the same, read-only.
- **Only people with an open task who still work on the project are listed** in the workload, as the
  Tasks table's Assignee filter has them, so the overview names nobody the tasks don't show already.
  A task whose only assignees have left counts as not assigned.
- **Counting follows the existing rules,** so a number matches the list it links to: a subtask is a
  task of its own, overdue is the Tasks table's own condition (`dueCondition`) in the reader's time
  zone, and a milestone's progress counts as a task counts its subtasks (done, of all but the
  cancelled ones). The counts per status, the overdue ones and the workload's link to the
  Tasks list filtered to exactly what they count. A milestone's name opens its tasks in every
  status, and someone without a name to show isn't linked, since the Assignee filter can't name
  them.
- **Tasks are counted, not estimates or logged time:** estimates are optional, so a sum would
  mislead, and a person's workload would look light just because their tasks have none. Time stays
  on the tasks' own pages ([decision 0093](0093-time-on-tasks.md)).
- **The workload is a graph of lying stacked bars** above its table, drawn with the charts of
  [decision 0070](0070-graphs-drawn-with-recharts.md). The Overview page therefore loads Recharts,
  the only page of projects that does.

## Consequences

- There is nothing to migrate, back-fill or repair: a task changes and the next read is right.
- Each read costs a few queries, which grow with the project's tasks and are paged where a list can
  be long (the workload).
- A change to one of the Tasks table's filters (assignee, milestone, due date) changes what the
  overview's links open, so those filters and the overview change together.
- The Overview page is heavier than before by the chart library.

## Alternatives considered

- **Stored counters per project, status or milestone:** quick to read, but they'd have to be kept
  right on every change and could not know each reader's "today".
- **A separate reports page for projects:** the numbers belong to the project and are wanted when
  it's opened; Reports is the staff's and the project's readers include companies.
- **Hiding the workload from companies:** it names no one the tasks don't show already, and a
  company that works in a project sees who has the work.
