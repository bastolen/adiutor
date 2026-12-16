# 0088. Projects and tasks beside requests

- **Status:** Accepted
- **Date:** 2026-12-16

## Context

The staff want project work beside the service desk: a project with a key of its own (`ABC`)
holding tasks (`ABC-1`, `ABC-2`) that they and the companies given access work on together, with
people at those companies assigned too. Requests are built around one company or none, and about
40 paths assume it: `getRequestAccess`, `visibleRequests`, `assertStillManages`, `membershipIn`,
the side rules, the reports, logged time and reserved hours, the API. Tasks differ in nearly every
rule: several companies, company assignees, other statuses, numbers per project.

## Decision

How it works is in [Projects](../projects.md). The choices behind it:

- **Tasks are their own model, never requests.** Threading a third kind through those paths would
  risk a leak in any one that's missed, and `unsubscribeFrom` would wipe a task's company
  subscribers. Separate tables keep a task out of every request list, report, hours sum, webhook
  and API answer. Tasks reuse only what doesn't decide access: the Markdown field and text,
  `cleanMultilineText`, `searchVector`, storage and previews, the tables, `queueJob`, the email
  blocks.
- **Every project numbers its own tasks** from 1, so `ABC-1` and `DEF-1` both exist; the requests'
  one number series is untouched. The next number is counted on the project's row (`project.last_number`)
  while it's locked, so two tasks created at once never share one.
- **A task's history is its record,** as a request's is: comments and each change of its status,
  priority, due date and title, and no audit events. Its texts are Markdown, stored with their format
  marker. An edit keeps the text it replaced, and only the staff who read the project see those
  versions: the one thing on a task that's theirs alone. A Done or Cancelled task still takes
  comments, but its texts aren't edited until it's opened again.
- **A task's changes don't wait for each other:** each takes the project's row `FOR SHARE` before the
  task's, so changes to different tasks go side by side while a change to who's in the project, or
  its archiving, still waits for them.
- **Tasks will share `request_attachment`** as a second kind of parent, so the one upload route,
  previews, cleanup, viewer and `/attachments/<id>` keep working, with the project's access checked
  for a task's file.
- **A setting, `projects.enabled`, off by default.** Off, no project is found and nothing about one
  changes; what's stored stays. An install that only wants a service desk never sees projects.
- **Access is decided when read, never stored as a grant:** from the project's rows and the
  reader's staff role, memberships and companies' active state (`getProjectAccess`,
  `visibleProjects`), so a role change, a removal or a deactivation counts at once.
- **A company gets a level: Follow (read and comment) or Work (also create, assign, be assigned,
  change).** Everyone at the company gets it, a Watcher only reads, and someone at two companies
  with access gets the higher level.
- **The staff work by their platform role:** a project's staff members who are Admins, Managers or
  Support work, Finance follows. Staff Admins and Managers (`projects:manage`) see and manage every
  project and work in one once they're a member, so its members are its real team. Being a member
  counts only while someone is on the staff: taking them off ends it, so coming back gives them no
  projects until someone adds them again.
- **The lead edits what the project holds, never who's in it,** and counts only while they work on
  it: one of its staff members who works, or an Admin or Client at a Work company.
- **Signed in as someone, projects are read-only:** every change calls `assertNotSignedInAs`.
- **A key is 2 to 10 capitals or digits starting with a letter,** fixed once created and never
  reused, so a task's number always names the same task. It's never the request prefix: a new key
  and a new prefix are each checked against the other under the `project-key` advisory lock.

## Consequences

- Tasks' history, emails and people get code of their own, each with its own access rules, instead
  of branches in the requests' code.
- A task's number names its project, so it never reads like a request's.
- An archived project is only read until it's restored, who's in it too; a project is never
  deleted. People and companies that are deactivated meanwhile lose their access anyway.
- Left out of the series, as later candidates: webhooks and the API for tasks, replying by email,
  sprints, a timeline, project templates, a ranked backlog, custom statuses, reserved hours on tasks,
  and task work while signed in as someone.

## Alternatives considered

- **Tasks as a third kind of request:** less code at first, but every one of those paths needs a
  guard, and one missed shows a company another company's work.
- **One number series for every project:** a global number tells nobody which project a task is in.
- **Access stored per person:** a grant has to be taken away wherever access ends, and one that's
  missed stays.
