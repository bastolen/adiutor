# 0101. The menu and the dashboard show only what someone can use

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

A new section appeared in the menu for everyone whose role could open it. Someone in no company got
a Requests page that could never hold anything, Finance and Support got an empty list of companies
they couldn't add to, and the dashboard kept tiles that said nothing was assigned or overdue.
Projects already did better: it shows once someone sees a project or may create one.

## Decision

Who gets what is in
[Navigation and dashboard](../companies-and-roles.md#navigation-and-dashboard).

- **A section shows when its page opens for the person, and it holds something for them or they may
  add something.** So whoever can make the first one always finds the way, and nobody else gets an
  empty page. Projects that are all archived don't count, as
  [decision 0088](0088-projects-and-tasks-beside-requests.md) has it.
- **Each rule lives with its module** (`showsRequests`, `showsProjects`, `showsMyTasks`,
  `showsCompanies`, `showsReports`), from the same scope and permissions as its page, and looks for
  one row at most. `loadSections` asks them once per request for the menu and the dashboard, so the
  two never differ.
- **Tiles that count what needs doing** (Assigned to you, Overdue, My tasks) show only above 0. My
  tasks stays in the menu, where it's looked for.
- **Hiding is never the check.** A page still opens by its link and decides for itself.

## Consequences

- A new section needs a rule of its own when it can be empty for someone who can't add to it.
- An item can come and go: a Watcher's Requests appears with their company's first request. The menu
  follows when the page loads in full, or after an action of the person's own, so until then the
  dashboard may show a tile the menu doesn't have yet.
- The dashboard no longer says that nothing is overdue: no tile says it.
- The tiles move when a count goes from 0 to 1.
- Each full page load asks the database a few small questions more.

## Alternatives considered

- **By role alone:** simple and steady, but it keeps the empty pages.
- **Greyed-out items:** they explain nothing, and stay in the way.
- **Keeping the count tiles at 0:** a steadier dashboard, of which half says there is nothing to do.
