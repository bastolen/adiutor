# 0090. Requests linked to tasks

- **Status:** Accepted
- **Date:** 2026-12-17

## Context

[Decision 0088](0088-projects-and-tasks-beside-requests.md) keeps tasks their own model beside
requests: nothing of a project reaches a request list, a report, logged time, a webhook or the API,
the tasks module never imports the requests module, and who reads a task comes from the project's
rows. Yet the work the staff plan in projects often starts as a request: a company asks for
something, and the staff break it down into tasks. They want to see from a request which tasks are
about it, and from a task whom it's for, and to make a task from a request without copying its
text by hand.

A request and a task have different readers. A request is read by the staff and its company's
people; a task by everyone in its project, which may include other companies, and only while
projects are on. A link shown to someone who can read only one side would tell them something of the
other: that a company asked for this, or that the staff work on a request in a project.

## Decision

- **A link is a row of `task_request_link`** (the task, the request, who linked them and when), one
  per pair, owned by the tasks module, which never imports the requests module. A new folder module,
  `src/server/request-tasks/`, is the only code that imports both public APIs. It checks the request
  side through the requests module (`src/server/requests/outside-links.ts`) and the task side
  through the tasks module, and the pages call only it for links.
- **Who links:** staff who work on requests (`requests:manage` on the request, which refuses a
  deactivated company's) and on the task's project (`project:work`), never while signed in as
  someone, from either page, by the other's number. A number the actor can't use gets one answer
  whether it exists or not. At most 20 requests per task and 20 tasks per request, counting every
  link: a request's page says it's full without a number, so the staff who may link can learn that
  a request has links in projects they don't see, never which or how many. Counting only the links
  each reader sees would leave the number of rows a request holds unbounded.
- **Who sees a link:** only someone who reads both sides, decided each time it's read: a task's page
  shows the requests its reader may read (the requests module's own scope), and a request's page the
  tasks in projects its reader sees, none while projects are off. The company's name goes only to the
  staff. Nothing else ever gets a link: no list, report, logged time, webhook, API or email.
- **No history entries on either side.** A request's entry would reach its webhooks and emails and
  move its last activity, which a company would notice; a task's entry naming a request would have to
  be hidden per reader, and would still say that one exists. The row keeps who made the link and when.
- **Turning a request into a task** fills in the new-task form from the request: its title, and its
  description as literal Markdown with mentions as names, written as text so the task mentions
  nobody by them, and without links to the staff's pages, as every task text is. The staff member
  reads and edits it before creating, since everyone in the project will read it; for an internal
  request, which only the staff read, the form says so. Creating makes the task and the link in one transaction. The request stays as
  it was: its status, its people and its files.
- **Lock order:** a task change that links a request takes the request's row `FOR NO KEY UPDATE` last,
  after the task's, so the counts per task and per request hold; a change to a request never locks a
  project or a task, so nothing waits the other way.

## Consequences

- A company's people see the tasks linked to their request only in projects they see, and the staff
  see every link they can read both sides of. Giving a company access to a project shows it
  the links to its requests at once, and taking it away hides them, without touching the rows.
- The tasks module stays free of requests: it takes a request already checked and locked by the
  requests module, through a small object the bridge hands it (`RequestToLink`).
- A link leaves no trace in either history. Who made it, and when, is in the row only.
- Deleting a request or a task removes its links (`ON DELETE CASCADE`); deleting an account keeps the
  links it made, without its person.

## Alternatives considered

- **Tasks as a kind of request, or requests as tasks:** rejected in decision 0088; links keep both
  models whole.
- **History entries on both sides:** the request's would reach its webhooks and emails, and the
  task's would need filtering per reader while still telling that a request exists.
- **Showing a link to everyone who reads one side:** would tell a company in the project about
  another company's request, and a company about work the staff plan for it in a project it isn't in.
- **The tasks module reading requests itself:** would break decision 0088's rule that it never imports
  requests, and put request access rules in two places.
- **Turning a request into a task without the form:** the task's readers differ from the request's,
  so the staff member must see what everyone in the project will read before it's created.
