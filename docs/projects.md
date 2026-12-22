# Projects

Back to the [documentation](README.md).

The staff run projects beside requests. A project has a name, a **key** of its own ("WEB") that its
tasks are numbered with ("WEB-1"), a description in Markdown, a **lead**, its **staff members** and
the **companies** given access, each with a **level**: Follow or Work. How to use them is in the
guide's [Projects section](https://docs.adiutor.dev/projects/projects/). This page covers how they
work: projects, who's in them, their [tasks](#tasks), the [people on tasks](#people-on-a-task),
[files on a task](#files-on-a-task), [My tasks](#my-tasks), [subtasks](#subtasks),
[checklists](#checklists), [links between tasks](#links-between-tasks), [requests and
tasks](#requests-and-tasks), [the board](#the-board), [emails about tasks](#emails-about-tasks) with
their reminders, [milestones and labels](#milestones-and-labels), [time and
estimates](#time-and-estimates) and [the overview](#the-overview). Why projects and tasks sit beside
requests instead of inside them is in [decision
0088](decisions/0088-projects-and-tasks-beside-requests.md), why milestones and labels are a
project's own content in [decision 0092](decisions/0092-milestones-and-labels.md), and why the
overview is worked out when it's read in [decision
0094](decisions/0094-a-projects-overview-worked-out-when-its-read.md).

## Words

- **Project:** the staff's own piece of work with a key, which staff Admins and Managers create.
  Archived, it's only read until it's restored; a staff Admin can delete an archived one for good
  ([Deleting a project](#deleting-a-project)). Its description is stored like a
  request's text: cleaned with `cleanMultilineText`, with its format marker (`description_format`,
  `WRITTEN_TEXT_FORMAT` for every new one: Markdown), and, since companies read it, with links to
  the staff's pages kept as their text only (`withoutStaffPageLinks`).
- **Key:** the capitals a project's tasks are numbered with, "WEB" in "WEB-12". Chosen when the
  project is created, and never changed or reused (see [Keys](#keys)).
- **Staff member** (of a project): someone on the staff added to it (`project_member`). Only the
  staff are members; people at a company come in through their company's access.
- **Company access:** a company given access to a project (`project_company`), with its level.
  Nothing is stored per person: everyone at the company gets the level.
- **Level:** what a company may do in a project (`PROJECT_LEVELS` in `src/lib/projects/`):
  **Follow** (read and comment) or **Work** (also create tasks, assign them, be assigned and change
  them).
- **Lead:** the person who edits what the project holds, never who's in it (see
  [The lead](#the-lead)).
- **Assignee** (of a task): someone who does its work, one of the people who work on the project.
  A task can have several, or none.
- **Subscriber** (of a task): someone who follows it, one of the people in the project (its staff
  members and everyone at its companies).
- **Subtask:** a task of the project put under another, its **parent** (`task.parent_id`), one level
  deep: a subtask has no subtasks of its own.
- **Milestone:** a point a project's tasks work towards, with a name and maybe a due date. It's
  closed, never deleted (see [Milestones and labels](#milestones-and-labels)).
- **Label:** a name and a tone that sorts a project's tasks. It's archived, never deleted.
- **Checklist:** a task's one list of short items to tick (`task_checklist_item`), kept beside its
  subtasks for steps too small to be tasks.

## Turning it on

Projects are off until a staff Admin turns them on, with the **Projects** row of the Basics card on
**Settings › General** (`/admin/settings`; the `projects.enabled` setting; `setProjectsEnabled` in `src/server/projects/`, which needs
`staff:manage` and is refused while signed in as someone). Each change leaves a
`projects_settings_changed` event in the audit log, in its Companies and staff group.

While it's off, every project is "not found" to everyone, the staff who manage projects too
(`assertProjectsOn`, in every service, also inside a change's transaction), the Projects section is
gone from the menu and the dashboard, and nothing about a project can change. What's stored is kept
for when it's turned on again.

## Keys

- A key is 2 to 10 capitals or digits, starting with a capital: "WEB", "WEB2"
  (`PROJECT_KEY_PATTERN` in `src/lib/projects/keys.ts`, also the `project_key_form` check in the
  database). It may be typed in either case (`PROJECT_KEY_INPUT_PATTERN`, checked before the text
  is put in capitals, so a letter such as "ß" can't turn into "SS") and is saved in capitals
  (`projectKeySchema`). An address finds a project in either case: `/projects/web` is WEB.
- A key is chosen when the project is created and never changes, and no other project ever gets it,
  an archived one's or a deleted one's either (`project_key_idx` and `retired_project_key`;
  `errors.projects.keyTaken`), so a task's number always names the same task.
- A key is never the prefix request numbers are shown with ("AD" in "AD-142"; see
  [Numbers](requests.md#numbers)), so a number never names a task and a request at once. Creating a
  project refuses the prefix (`errors.projects.keyIsPrefix`), and changing the prefix refuses a
  project's key (`errors.projects.prefixIsKey`, in `setRequestPrefix`). Both take the `project-key`
  advisory lock first (`lockProjectKeys`), so two such changes at once can't cross (see
  [Lock order](security-measures.md#lock-order)).
- The new-project form suggests a key as the name is typed (`projectKeyFromName`): the first letter
  of each word ("Website relaunch" becomes "WR"), or the first three letters of a single word
  ("Website" becomes "WEB"), with accents dropped. Whether another project has it already is for the
  service to say.

## Who may do what

Seven permissions in a project (`PROJECT_PERMISSIONS` in `src/lib/authz/projects.ts`), worked out by
`getProjectPermissions` from the reader and the project:

| Permission          | What it allows                                                                  | Who has it                                                                                              |
| ------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `project:view`      | See the project and who's in it                                                 | Staff Admins and Managers; its staff members; everyone at an active company with access                 |
| `project:subscribe` | Follow its tasks: subscribe to them and be subscribed to them                   | The people in the project: its staff members; everyone at an active company with access                 |
| `project:comment`   | Comment on its tasks                                                            | Its staff members; Admins and Clients at a company with access                                          |
| `project:work`      | Work on its tasks: create them, assign them, be assigned and change them        | Its staff members who are Admins, Managers or Support; Admins and Clients at a company with Work access |
| `project:edit`      | Edit what the project holds: its description, milestones and labels             | Staff Admins and Managers; its lead, while they work on it                                              |
| `project:manage`    | Manage the project: its name, its lead, who's in it, archiving and restoring it | Staff Admins and Managers (`projects:manage`)                                                           |
| `project:delete`    | Delete for good: a task, an earlier version of a task's text, or the project    | Staff Admins (`projects:delete`), also once the project is archived                                     |

- **Staff Admins and Managers** have the one global permission, `projects:manage`
  (`src/lib/authz/permissions.ts`): they create projects, see and manage every one without being in
  it, and work on its tasks and follow them once they add themselves to its staff members, like the
  rest of the staff. So a project's members are its real team.
- **A project's staff members** work on it by their staff role: Admins, Managers and Support work,
  and Finance follows (reads and comments). Support and Finance who aren't members don't see the
  project. Being a member counts only while someone is on the staff, and taking someone off the
  staff ends their memberships in the same transaction (`endProjectMemberships`, called by
  `setStaffRole`), so coming back doesn't give them their projects again. Deactivating an account
  is a pause instead: it keeps their staff role, their company memberships and their project
  memberships, none of which count while they're deactivated, and reactivating them gives all of
  them back (a staff role that needs it asks the reactivating Admin to confirm first).
- **Everyone at a company with access** gets the company's level, within what their company role
  allows: Admins and Clients take the level, a **Watcher** only reads and follows tasks. Someone at
  two companies with access gets the higher level.
- **A deactivated company's** people lose its access, like they lose its requests; it counts again
  once the company is reactivated.
- **The lead** edits the description, the milestones and the labels (`project:edit`) while they
  work on the project, and nothing else: the name, the lead and who's in it are for the staff who
  manage projects. Leading a project changes nothing about its tasks: the lead isn't subscribed to
  them or put first anywhere.
- **Staff Admins** also have `projects:delete`, so `project:delete` in every project (see
  [Deleting an earlier version](#editing-texts), [Deleting a task](#deleting-a-task) and
  [Deleting a project](#deleting-a-project)).
- **An archived project** is only read: `project:view`, `project:manage` and `project:delete` are
  all that's left, so the staff who manage projects can restore it, and staff Admins can still
  delete what it holds, or the project. Who's in it doesn't change either (its staff
  members, its companies, its lead), on purpose: people and companies that are deactivated lose
  their access anyway. A change that's possible once it's restored is refused with
  `errors.projects.archived`.
- **Signed in as a user,** a staff member sees the projects that user sees, and changes nothing:
  every change is refused (`signed_in_as`), the user's own work included
  ([decision 0028](decisions/0028-request-work-while-signed-in-as-a-user.md) covers requests only).
- A project someone may not see is "not found" to them, like a request.
- Nothing is stored as a grant: `getProjectAccess` and `visibleProjects`
  (`src/server/projects/access.ts`) work it out from the project's rows and the reader's staff role,
  memberships and the companies' active state whenever a project is read, and
  `lockProjectForChange` again inside every change's transaction, so a role change, a removal or a
  deactivation counts at once.
- The services check all of this themselves (`src/server/projects/`), and every operation has a row
  in `src/server/authorization-matrix.int.test.ts`.

## Who's in a project

Staff Admins and Managers (`project:manage`) decide who's in a project, on its settings. Each change
locks the project's row before it reads who's in it, so changes to who's in it take turns (see
[Lock order](security-measures.md#lock-order)).

### Staff members

`addProjectMember` adds someone active on the staff (anyone else is refused with
`errors.projects.notStaff`), and `removeProjectMember` takes them off. Someone removed no longer sees
the project, unless they manage projects or a company of theirs has access.

### Companies

`giveCompanyAccess` gives an active company access with a level (a deactivated company is refused,
and one that has access already gets `errors.projects.hasAccess`), `changeCompanyLevel` changes it
(`errors.projects.noAccess` when the access was taken away meanwhile), and `removeCompanyAccess`
takes it away.

### The lead

`setProjectLead` chooses the lead, or leaves the project without one. The lead must work on the
project when they're chosen (`mayLeadProject`): one of its staff members whose role works (Admin,
Manager or Support), or an Admin or Client at an active company with Work access; anyone else is
refused with `errors.projects.leadDoesNotWork`. `listLeadChoices` gives the people who may be
chosen.

The lead counts only while that holds, so nothing has to change when it stops: `project.lead_id`
stays, but someone who no longer works on the project (removed, their company's access taken away
or lowered to Follow, their role changed) doesn't edit it. The list of projects names no lead then,
and the project's page shows them only to the staff who manage it, marked as not counting, so they
can choose another. A deactivated lead shows to nobody.

## What people see

- Everyone who reads a project sees its key, name, description, lead, staff members and the
  companies with access and their levels, by name only: never an email address.
- An ID goes only to readers who may open the page it's for, for the link: a person's with
  `users:view`, a company's with `company:view` (every staff role). A staff member's role is shown
  only with `users:view` too: nothing about who someone is but their name reaches a company's
  people.
- Deactivated companies are listed only for the staff; staff members who are deactivated or no
  longer on the staff aren't listed.
- The list of projects (`listProjects`) shows the ones a reader may see (`visibleProjects`), those
  worked on or the archived ones, by name or by when they were created (`PROJECTS_TABLE`), with a
  search in the name and the key, each with its lead while they count and how many active companies
  have access.

## Milestones and labels

A project's **milestones** are the points its tasks work towards, and its **labels** sort its tasks
(`src/server/projects/milestones.ts` and `labels.ts`). Whoever may edit the project (`project:edit`:
the staff who manage projects, and its lead while they work on it) keeps them, and everyone who
reads the project reads them: nothing about them is the staff's alone. Neither is ever deleted, so
the tasks that have one and the history that names it keep it (the foreign keys restrict). Why they
are the project's own and never the requests' tags is in
[decision 0092](decisions/0092-milestones-and-labels.md). They change on the project's
[Settings tab](#pages).

- **A milestone** has a name (`MILESTONE_NAME_MAX_LENGTH`, 60, characters, one line, without a web
  address, not unique), a line about it that may be empty (`MILESTONE_DESCRIPTION_MAX_LENGTH`,
  200, characters, plain text), and a due date that may be empty, by a task's due date's rules
  (`taskDueSchema`). `addProjectMilestone` adds one, open; `changeProjectMilestone` changes the
  three, open or closed; `closeProjectMilestone` and `reopenProjectMilestone` close and reopen it,
  and closing one leaves its tasks in it. A project has at most `MAX_PROJECT_MILESTONES` (50) open:
  adding or reopening one past that is refused with `errors.projects.milestones.tooMany`. Since none
  is ever deleted, it also has at most `MAX_PROJECT_MILESTONES_IN_ALL` (200) in all, closed ones
  included: adding one past that is refused with `errors.projects.milestones.tooManyInAll`, which
  closing one doesn't change (reopening one adds no row, so only the open ones' limit holds it).
  `listProjectMilestones` lists the open ones first, then the closed ones, each by due date (those
  without one last), then by name.
- **A label** has a name (`LABEL_NAME_MAX_LENGTH`, 40, characters, one line, without a web
  address) and a tone, one of a tag's (`LABEL_TONES`, grey unless picked). Its key is made from its
  name when it's added (`labelKeyFromName`, as a tag's: `Needs review` becomes `needs_review`, with
  `_2` and on when a label of the project has the key already, archived ones too), is unique in the
  project and never changes. A name is the project's once, in any capitals, archived labels
  included (`errors.projects.labels.nameTaken`). `addProjectLabel` adds one, `changeProjectLabel`
  changes its name and tone, `archiveProjectLabel` archives it (it's no longer put on tasks; the
  tasks that have it keep it) and `restoreProjectLabel` restores it. A project has at most
  `MAX_PROJECT_LABELS` (50) in use: adding or restoring one past that is refused with
  `errors.projects.labels.tooMany`. Since none is ever deleted, it also has at most
  `MAX_PROJECT_LABELS_IN_ALL` (100) in all, archived ones included: adding one past that is refused
  with `errors.projects.labels.tooManyInAll`, which archiving one doesn't change.
  `listProjectLabels` lists those in use first, then the archived ones, each by name.
- **Each change** is refused while signed in as someone and in an archived project, counts against
  the person's limit (`projectContentChangesPerUser`: 60 changes to milestones and labels an hour,
  taken once the change passed its checks and before its transaction), locks the project's row
  (`lockProjectForChange` with `throughCompanies`, for a lead at a company), counts the limits
  under that lock, and leaves an event in the audit log ([The audit log](#the-audit-log)).
  A change that changes nothing (the same values, closing a closed milestone, archiving an archived
  label) returns `changed: false` and leaves none.
- A task holds at most one milestone of its project and at most `MAX_LABELS_PER_TASK` (10) of its
  labels (`task.milestone_id`, `task_label`), which whoever works on the project changes
  ([A task's milestone and labels](#a-tasks-milestone-and-labels)).

## Tasks

A project's tasks are the work done in it, numbered per project. Tasks are their own model, never
requests ([decision 0088](decisions/0088-projects-and-tasks-beside-requests.md)): nothing about them
reaches a request list, a report, logged time, a webhook or the API.

### Numbers and addresses

- Each project numbers its own tasks from 1, so "WEB-1" and "APP-1" both exist. Creating a task
  takes the project's next number (`takeTaskNumber`, which counts `project.last_number` up) while
  the project's row is locked, so two tasks created at once get the next two numbers and a number
  is never given twice, also once a task is gone. The unique index on `(project_id, number)` backs
  it up.
- A task's address is `/tasks/<key>-<number>` (`taskPath`), shown as "WEB-12"
  (`formatTaskNumber`). `parseTaskReference` reads the key in any case, and the page sends
  "/tasks/web-12" on to "/tasks/WEB-12".

### What a task holds

- A **title** (`TASK_TITLE_MAX_LENGTH`) and a **description** in Markdown, which may be empty. Every
  text is stored with its format marker (`WRITTEN_TEXT_FORMAT`), like a project's description and a
  request's texts, and without links to the staff's pages (`withoutStaffPageLinks`): everyone who
  reads the project reads its tasks.
- A **status** (`TASK_STATUSES`): To do, In progress, In review, Done or Cancelled. Any status may
  follow any other; Done and Cancelled are closed (`CLOSED_TASK_STATUSES`).
- A **priority** (`TASK_PRIORITIES`): Low, Normal (the default) or High.
- A **due date**, a calendar day from 2000 to 2099, or none. A task is **overdue** when its due date
  is before today in the reader's time zone and it isn't closed (`isOverdue`).
- An **estimate** ([Time and estimates](#time-and-estimates)): none, or from 1 minute to
  `TASK_ESTIMATE_MAX_HOURS` (999) hours.
- Who created it and when, and when it was last active.

### History and comments

- A task's **history** holds its comments, every change of its status, priority, due date and
  title, everyone assigned to it or removed from it, every subtask added or removed (on the
  parent, `subtasks`) or parent taken or left (on the subtask, `parent`), every change of its
  milestone (`milestone`) and every label put on it or taken off (`labels`), each with who made it
  and when (`task_entry`; a subtask's entry names the other task in `other_task_id`). Creating a
  task adds no entry: the task says who created it, and when. Its page loads the history newest
  first, 50 entries at a time (`TASK_HISTORY_CHUNK`; **Show earlier activity** adds a chunk, up to
  1,000 entries).
- A comment and a change move the task's **last activity**; an edit doesn't.
- A change is made from what the page showed (the status, or the details the Edit details dialog
  started from), and refused when someone changed the task meanwhile (`errors.tasks.changed`).
- Comments are allowed in every status, a closed task's too.

### Editing texts

- Whoever works on the project edits the description, and a comment's author edits their comment
  while they may still comment (`mayEditTaskDescription`, `mayEditTaskComment`). Neither can be
  edited while the task is Done or Cancelled (`errors.tasks.closedNoEdit`): someone reopens it
  first.
- Each edit keeps the text it replaced as a `task_text_version` and notes when the text was edited.
  Everyone sees "Edited"; the earlier versions only the staff who read the project
  (`maySeeTaskVersions`), the one thing on a task that's for the staff alone. Every version is
  kept, but a page loads at most the 20 newest of a text (`SHOWN_TASK_TEXT_VERSIONS` in
  `src/server/tasks/detail.ts`) and says how many older ones there are besides, so someone who
  edits their comment again and again can't make the page read or render all of it.
- The editor sends how many times the text had been edited when they started, so an edit that
  crossed another is refused (`errors.tasks.textChanged`) rather than overwriting it.
- **Deleting an earlier version** ([decision 0099](decisions/0099-permanent-deletion.md)): staff
  Admins (`project:delete`) see **Delete** beside each version, for one that held something that
  shouldn't be kept, such as a password. Its text is emptied and `deleted_at` is set, and the
  dialog says "This version was deleted."; the row stays, with who changed the text and when, since
  how many versions a text has is what the check above counts. It works at any status and in an
  archived project, never while signed in as someone, with the second step from the last 15
  minutes and at most 60 deletions an hour per person. It doesn't touch the text as it is now, and
  an older version than the 20 shown can't be deleted from the page. It's `deleteTaskTextVersion`
  in `src/server/tasks/delete-version.ts`, task work through `changeTask` like every task change,
  with an audit event (`text_version_deleted`, in the Companies and staff group, with the task's
  reference only).

### Deleting a task

Staff Admins (`project:delete`) see **Delete task…** on a task's page
([decision 0100](decisions/0100-deleting-a-project-waits-14-days.md)). The task is deleted at once,
after its number is typed, whatever its status and also in an archived project: its description and
comments with their earlier versions and files, its people, checklist, links, history and the time
logged on it go with it. There is no bin to take it back from, and nobody is emailed. It works with
the second step from the last 15 minutes, never while signed in as someone, and at most 60
deletions an hour per person (`assertMayDeleteForGood`).

- Its **subtasks stay**, as tasks of their own without a parent. Another task's history or link
  that named it only says "another task", and a request linked to it is unlinked.
- Its number is never given to another task: the project's next number only counts up.
- Its files are noted (`deleted_file`) in the same transaction and deleted by the `attachment-files`
  job.
- It's `deleteTask` in `src/server/tasks/delete.ts`, task work through `changeTask` like every task
  change, but it takes the project's row `FOR NO KEY UPDATE` (`projectLock: 'no key update'`)
  instead of `FOR SHARE`, so it's the only change to any of the project's tasks while it runs (see
  [Lock order](security-measures.md#lock-order)). Its audit event is `task_deleted`, with the task's
  reference only.

### Files on a task

A task's description and comments take files, as a request's texts do
([Attachments](requests.md#attachments)). Why they share a request's machinery is in
[decision 0089](decisions/0089-task-files-share-the-attachments-table.md).

- **A file belongs to a text:** a row of `request_attachment` with the task (`task_id`) and, for a
  comment's, the comment (`task_entry_id`), never a request too (a check). So the upload, its
  limits and daily total, the previews, the viewer, `/attachments/<id>` and the jobs that draw
  previews and purge what's unsent or removed are a request's, unchanged.
- **Attaching**, while "People can attach files" is on in Settings and a storage is chosen
  (`attachmentsOn`): the new task form, the comment form and the editors of a description and a
  comment have **Attach files** (`AttachmentPicker`), and take files dropped on the form or pasted
  into it, at most `MAX_ATTACHMENTS_PER_TEXT` (10) per text. The form waits, still focusable, while
  one uploads. Uploading is for whoever may write requests somewhere or comment in a project now
  (`mayAttachToTasks`, so Finance on a project uploads too); the text's service checks its own
  permission when it claims the file (`claimAttachments`, in the transaction that stores the text,
  after the task's row). While signed in as someone, a task's text takes no files: its services
  refuse every change.
- **An edit that only adds files** saves without "Edited" and without a version; adding a file
  leaves no history entry. A comment with files moves the last activity as any comment does.
- **Reading:** whoever reads the project reads every file on its tasks (`mayReadTaskFile`, worked
  out when the file is asked for: `getTaskAccessById`); nothing on a task is for the staff alone.
  For anyone else a file is "not found", as one that doesn't exist, and so is every task's file
  while projects are off.
- **Removing:** whoever works on the project removes any file on its tasks, and a comment's author
  their own comment's files while they may comment, in any status (`mayRemoveTaskFile`,
  `removeTaskAttachment`, through `changeTask`). The row stays as the mark of who removed it and
  when, and the file is deleted once the removal is saved; nobody is told, and the history gets no
  entry. An archived project's files, and every file while signed in as someone, are only read.
- **On the task's page,** each text shows its files under it as tiles (`TaskAttachmentList`, the
  shared `AttachmentList`): the preview or an icon, the name and size, Download, and Remove (which
  asks first, then moves focus to the card's heading) for whoever may remove them; a removed one's
  place says who removed it. The **Files** card under the Details (`TaskFiles`) lists every file
  that isn't removed (`getTask`'s `files`): the description's first, then each comment's, newest
  first, each text's oldest first, with a link to the text it was sent with ("Description", "Your
  comment, Dec 3, 2026", "Comment by Pat, Dec 3, 2026"). The link brings the text into view and
  focuses it (`TextSourceLink`), and opens the page with the earlier chunks of history it needs
  when the comment is further back than the page shows (`taskPathAt`, `?earlier=`). The viewer
  (`AttachmentViewer`) steps through every file on the task, also those on comments the page
  doesn't show.

### Who may do what with tasks

| Permission          | With tasks                                                                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `project:view`      | Read them: the Tasks table, each task, its history and who's on it                                                                                                                         |
| `project:subscribe` | Also subscribe and unsubscribe themselves, and be subscribed by others                                                                                                                     |
| `project:comment`   | Also comment, mention people, attach files, edit their own comments and remove their files                                                                                                 |
| `project:work`      | Also create tasks, change their status (on the board too), title, priority, due date and estimate, edit descriptions, be assigned, assign them and change subscribers, and remove any file |

`project:work` also breaks tasks down into [subtasks](#subtasks), keeps their
[checklists](#checklists), puts them in the project's milestones and its labels on them
([A task's milestone and labels](#a-tasks-milestone-and-labels)) and logs [time](#time-and-estimates).
The rules are in `src/lib/tasks/rules.ts`, and the services (`src/server/tasks/`) check them
themselves. An archived project's tasks are only read, and while signed in as someone, so is every
task. A person's ID goes only to readers with `users:view`, for the link to their page.

### The Tasks table

`listTasks` lists a project's tasks (`PROJECT_TASKS_TABLE`): by last activity (the default), when
they were created, priority or due date (the soonest first, tasks without one last), each sort
ending with the task's ID. Its filters:

- the **status**: Open (the default), Done, Cancelled or All, or any one status, which a lane of
  [the board](#the-board) links to (`?status=in_review`) and the table's caption names;
- the **priority**: one priority;
- the **due date**: Overdue, due this week (today and the next seven days, open tasks only) or no
  due date, worked out in the reader's time zone;
- the **assignee** (`assignee-filter.ts`): Me, for whoever works on the project; Not assigned; or one
  of the people the project's tasks are assigned to who still work on it
  (`listTaskAssigneeChoices`), named in the address by their key in the project (`personKey`), never
  a user ID. An assignment counts only while its person still works on the project, as the
  Assigned to column shows them. The menu never lists everyone who may be assigned, so a Watcher
  or a company that follows the project learns of nobody its tasks don't show, and a key the menu
  doesn't offer is no filter;
- the **milestone** (`milestoneCondition` in `milestone.ts`): one of the project's milestones, open
  or closed, by its ID, or `none` (`NO_MILESTONE_FILTER`) for the tasks in none; anything else, a
  milestone of another project too, is no filter;
- the **labels** (`labelsCondition` in `labels.ts`): the project's labels a task must all have, by
  their keys, archived ones too. At most `MAX_LABEL_FILTER` (5) keys count, the rest are ignored,
  and a key the project has no label with narrows nothing, as a request's tag filter does.

The filters are one condition (`taskListCondition` in `list.ts`), which the board shares. Each row
comes with the task's milestone (its name, due date and whether it's closed) and its labels by name
(each with its tone), for every reader, read through the projects module (`milestonesOfTasks`,
`labelsOnTasks`); My tasks has them too. The page offers the filters as menus beside the Assignee
menu (`task-filters.tsx`): **Milestone** (All, No milestone, then the project's milestones, closed
ones marked) once the project has milestones, and **Labels** (tick up to five, archived ones marked)
once it has labels, read through `listProjectMilestones` and `listProjectLabels`; the address holds
`?milestone=` and `?labels=design,urgent` (`parseLabelFilter`, `labelFilterParam`), only of what
the project has, and the board and the List | Board toggle keep them. A row shows the task's
milestone and its labels under its title (`task-milestone-labels.tsx`), and a board card its labels.

Its **search** finds a task by its number ("12", "#12" or "WEB-12", each matching the numbers that
start with it), by a title that contains the text, or by every word in one text: the title, the
description or one comment (`src/server/tasks/search.ts`, on the same `searchVector` expression as
the request search, [decision 0080](decisions/0080-search-what-is-written.md)). Only current texts
are searched, never the versions an edit kept. Comments are looked for among each task's own entries
(`taskCommentsMatch`, an `exists`), so Postgres chooses by how many tasks the other conditions leave:
for many, it reads their index once; for a few (a project's), only their comments, never every
project's comments that have the words. Where the search found a task outside its number and title
shows under it, with an excerpt built as text.

Each row shows who the task is assigned to, as avatars in an **Assigned to** column from 768px, with
their names for screen readers, and under the title on a phone: only the people who still work on
the project (`loadAssigneesOfTasks`). The due date has a column of its own from 1536px, and sits
under the title below that, so the title keeps its room at 1280px; there it may wrap, so the table
fits beside the sidebar at 1024px. A subtask names its parent beside its number ("Subtask of
WEB-1"), a link of its own; My tasks does too.

### The board

A project's **board** (`listTaskBoard` in `src/server/tasks/board.ts`) shows its tasks in a lane
per status, built on the shared `CardBoard` as the requests' board is
([decision 0037](decisions/0037-a-board-of-requests.md), "The board" in
[Design](design.md#the-board)): four columns, To do, In progress, In review and Closed, whose halves
are Done above Cancelled (`TASK_GROUPED_LANES` in `src/lib/tasks/board.ts`).

- It's narrowed as the Tasks table is (the search, the priority, the due date, the assignee, the
  milestone and the labels), and a **List | Board** toggle on both keeps the search, the filters,
  the sort and the size while dropping the status and the page.
- An open lane shows its first cards in the table's sort, as many as the cards per lane (25, 50
  or 100); Done and Cancelled show their latest five by last activity (`CLOSED_TASK_LANE_LIMIT`).
  Each lane is picked and counted in one windowed query, and the cards load as the table's rows. A
  lane with more tasks than it shows links to the Tasks table at its status (**See all**).
- A card shows the task's number (and a subtask's parent beside it, as the table does), its title
  (the link to it), its priority and due date, where a search found it, and its assignees' avatars,
  with their names for screen readers.
- Whoever works on the project (`project:work`) moves a card to any other lane with its **Move**
  menu or, from tablet width, by dragging it: at once, without a question first, as a task's
  status select saves when a status is picked (`taskStatusMoves` gives a card its lanes). The move
  (`moveTaskAction`) goes through `changeTaskStatus` from the lane the card was in, so a move from
  a board that's out of date is refused and the board shows the task as it is now. A move is a
  status change like any other: one entry in the task's history.
- Someone who only reads the project, an archived project and anyone signed in as someone get no
  Move menu or grip; a card they drop stays where it is, and the board says why.

### Changing a task

Every change goes through `changeTask` (`src/server/tasks/change.ts`): checked as the page loaded
the task (`taskToChange`), rate-limited per person, then made in one transaction that checks the
actor's rights again on locked rows with `lockProjectForChange`, taking the project's row
`FOR SHARE` and then the task's row `FOR NO KEY UPDATE`. A change that adds people to the task (an
assignee, a subscriber, a mention) names them in `alsoLock`, so their `user` rows are locked
`FOR SHARE` with the actor's and checked again as they are by then: a deactivation, a deletion or a
change of their role takes turns with it. So does one that writes a row pointing at someone it
doesn't add: the assignees it removes (their history entry names them) and the people an edited
text mentioned already. A change that writes to other tasks of the project too (a subtask and its
parent) names them in `alsoLockTasks`, so their rows are locked with the task's, in ID order in one
statement, and two changes to one pair take turns. Changes to different tasks of a project don't
wait for each other, and each still waits for a change to who's in the project or its archiving
(see "Lock order" in [Security measures](security-measures.md#lock-order)).

### People on a task

The people on a task are the rows of `task_participant`, each with a role: `assignee` or
`subscriber` (`TASK_PARTICIPANT_ROLES`); every query on it names the role. Someone can be both.

- **Assignees** do the task's work. Whoever works on the project (`project:work`, `mayAssign`)
  assigns anyone who works on it now (`assignableIn`): one of its staff members whose staff
  role works, or an Admin or Client at an active company with Work access, themselves too, by name
  (`listAssignable`). Each person assigned or removed is an `assignees` entry in the history, naming them (`task_entry.person_id`, shown by
  name), and moves the task's last activity.
- **Subscribers** follow the task, and only the people in the project do (`project:subscribe`): its
  staff members and everyone at its active companies, a Watcher too (`subscribableIn`, on the
  projects module's `inProjectSql`). Each of them subscribes and unsubscribes themselves while it
  isn't archived (`maySubscribeToTask`), and whoever works on it subscribes and unsubscribes the
  others (`maySubscribeOthers`, in a dialog that lists the people in the project,
  `listTaskSubscribable`). Staff Admins and Managers who only see it because they manage every
  project follow its tasks once they've joined it, so nobody learns of staff the project doesn't
  show them. Subscribing leaves no entry in the history and doesn't move the last activity.
- **Subscribed automatically:** whoever creates a task, comments on it, is assigned to it or is
  mentioned in it (`subscribeAutomatically`); leading the project subscribes nobody. Any of them can unsubscribe; unassigning someone leaves their
  subscription, and unsubscribing leaves their assignment.
- **Each change is per person,** made while the task is locked: someone assigned or subscribed
  already isn't added again, someone who isn't isn't removed, and what a colleague did meanwhile
  about anyone else stays. So nothing is refused because the task changed, and two people who
  assign the same colleague at once both get what they asked for. A change adds and removes at
  most 50 people (`MAX_TASK_PEOPLE_CHANGES`), and counts against the task changes' rate limit.
- **People are named by their key in the project** (`personKey` in `src/server/tasks/`, an HMAC of
  the project and the person with a secret of its own), never by a user ID, which someone at a
  company never gets. A key says nothing about who someone is and means nothing outside its
  project: a key from a request, from another project or from anywhere else names nobody. The
  dialogs send the keys that were ticked when they opened too, so only what their user changed is
  saved.
- **Who sees whom:** nothing about who's on a task is the staff's alone, so every reader sees its
  assignees and subscribers, by name only; a person's ID goes only to readers with `users:view`,
  for the link to their page. A row counts only while its person still works on the project (an
  assignee) or is in it (a subscriber), worked out whenever it's read (`loadAssignees`,
  `loadSubscribers`, on `worksOnProjectSql` and `inProjectSql` from the projects module): someone
  who left it is never shown, whether or not their row was removed yet.

### Mentions

A task's description and comments mention people the way a request's texts do
([decision 0023](decisions/0023-mentions-as-markers-to-rows.md)), with code of their own
(`src/server/tasks/mentions.ts`) that never goes through the requests':

- **Who may be mentioned:** the people in the project (`subscribableIn`), with a name to
  show, never the writer (`listTaskMentionable`, for the list at "@": `project:comment` in a comment
  or an edit, `project:work` in a new task's description). At most 20 people per text
  (`MAX_MENTIONS_PER_TEXT`).
- **While a text is written** a mention holds the person's key in the project (`personKey`),
  never a user ID. A key from a request or another project names nobody, so its marker stays as it
  was written and shows as its link's text.
- **Once it's stored** the marker holds the ID of its `task_mention` row and no name
  (`storeTaskMentions`, in the text's transaction, with the people locked with the writer). Who is
  mentioned, and their name by now, is read whenever the text is shown, so a mention follows a
  renamed account and shows a deleted one as "Someone". A mention subscribes the person.
- **Shown** by name to every reader, linked to the person's page only with `users:view`. The
  person's key (`data-mention-key`) goes only to a reader who may write in the task now, so a
  mention they copy stays one.
- **An edit** gives the text's mentions back to its editor as ones that are being written
  (`editableTaskText`), and stores them afresh with the new text; the version it keeps names them as
  plain "@Name". The people the text mentioned already (`peopleMentionedIn`) may still be mentioned
  by it, also the editor themselves and someone who has left the project, whom a new text couldn't
  mention, and none of them is subscribed again. A mention row stays when its person loses their
  access: it's part of the text.
- A mention tells the person it names ([Emails about tasks](#emails-about-tasks)).

### Emails about tasks

The people on a task hear by email of what happens to it, and are reminded of its due date
([decision 0091](decisions/0091-emails-about-tasks.md)). It's the machinery of
[emails about requests](requests.md#emails) with code of its own that never imports the requests'.

**Who is told** is decided in one place, `tellPeopleOnTask` (`src/server/tasks/tell-people.ts`),
which every change calls in its transaction:

- **A comment and a new status** go to everyone on the task (its assignees who still work on the
  project and its subscribers still in it) except whoever made the change. Someone a comment
  mentions is told of the mention instead of the comment.
- **Being assigned or subscribed by someone else,** and **being mentioned** in a new task's
  description or newly in an edited text, are told to that person only.
- **A title, priority, due date, subtask or checklist change tells nobody.**

Each piece of news is a `task-update` queued job (`src/server/queue/task-updates.ts`, a payload of
IDs only), queued in the change's transaction and batched per person and task, so one email carries
what a tick finds.

**Sending** (`readTaskUpdate` in `src/server/tasks/read-task-update.ts`, the job in
`src/server/jobs/queued/task-updates.ts`, the template `src/emails/task-update.tsx`) reads
everything again:

- Nothing goes to someone deactivated, who turned the emails off, who is no longer on the task, or
  who no longer reads its project; nothing is sent about a task of an archived project or while
  projects are off.
- News that isn't true any more is left out: a reminder for a closed task or a moved due date, an
  assignment taken back. A comment whose mention was edited out is told as a comment.
- People show by name only. A comment is shown with `EmailMarkdown`, its files named, never attached
  or linked. The subject is the task's number and title, and the mail threads by task
  (`taskThreadId` in `src/lib/email-ids.ts`) and is sent as automatic. There's no reply address:
  replying by email isn't for tasks, and the email says so.

**The switch** is **Emails about tasks** on the account's Preferences (`user.task_emails`, on by
default; `src/server/people/task-emails.ts`), shown only to people who see projects. It covers
updates and reminders.

**The link** in the email signs its recipient in as a request's does, and opens the task at the
comment the email is about (`createTaskLink` in `src/server/auth/request-links.ts`; see
[Links in emails about tasks](authentication.md#links-in-emails-about-tasks)). Whether the person
may be signed in, and what the link may open, is the tasks' decision (`taskSignInTarget` in
`src/server/tasks/sign-in-target.ts`): only while they read the project now, and it tells nothing of
a task they can't read, not even its number. The earlier part of the history that the comment needs
(`?earlier=`) is worked out when the link is followed.

**Reminders** (`src/lib/tasks/reminders.ts`, `src/server/tasks/reminders.ts`, the hourly
`task-reminders` job at minute 15, see [Background jobs](jobs.md)): the people on an open task
(assignees and subscribers as they count now) who read its project are reminded the day before the
due date (`due_soon`) and once on a day after it passed (`overdue`), from 8:00 in their own time
zone. The job reads the open tasks due within two days of today (UTC), soonest first, 200 at a
time, until it's through them or its deadline comes, skips the reminders noted already before
reading anyone's access, and does nothing while projects are off. Each reminder is noted in
`task_reminder` (unique per task, person, kind and due date) in the transaction that queues its
email, so a run tried again reminds nobody twice and a moved due date reminds again. It's noted
also while the person's emails about tasks are off, so turning them on never sends old reminders.
Its summary is the tasks checked and the emails queued.

### When people lose their place

Whoever loses their place on a task is taken off it in the transaction that took it away
(`tidyTaskPeople` in `src/server/tasks/tidy-people.ts`): an assignee who no longer works on the
project, and a subscriber who is no longer in it (a staff Admin or Manager taken off it too). It
runs after the change itself, so it goes by
what they may do by then:

- **Changes to who's in a project** (`removeProjectMember`, `changeCompanyLevel`,
  `removeCompanyAccess`) call it through the service context's `afterProjectPeopleChange`
  (`src/server/context.ts`), which the running app (`src/server/app-context.ts`) and the integration
  tests fill in: the tasks import the projects module, so it can't import them. At Follow, a
  company's people stop being assignees and stay subscribers. Choosing another lead moves nobody.
- **The people services** call it themselves: a staff role changed or ended (`setStaffRole`), a
  membership changed or removed (`changeMembership`), a company deactivated (`setCompanyActive`)
  and an account deactivated. A deleted account's rows go with it.

It deletes only `task_participant` rows, locked in ID order, and leaves no history entry and no
audit event of its own: the change that took the access away records its own. Who's on a task is
only ever read as far as they still count, so this is tidiness, never the check: a row left behind
when someone is added to a task at the moment they lose their access never counts, and goes the
next time their place is tidied. Mentions stay.

### My tasks

**My tasks** (`/tasks`, `listMyTasks` in `src/server/tasks/my-tasks.ts`) lists the tasks assigned
to the reader across the projects they see, with each task's project (`MY_TASKS_TABLE`):

- An assignment counts only while the reader works on its project now, so one in a project they lost
  access to or only follow is left out, whether or not its row was tidied away yet. So is every task
  of an archived project. Which projects count comes from the projects module: My tasks joins the
  projects someone works on now (`projectsWorkedOnBy` in `src/server/projects/worked-on.ts`, a
  subquery with each project's key and name) and never reads a project's rows itself.
- It's narrowed, sorted, paged and searched like a project's Tasks table: the status (Open by
  default), the due date, and the **Project** (`listMyTaskProjects`: the projects where the reader
  has an assignment that counts). Its search also finds a number with its key ("WEB-12" or "web 12")
  in any project the reader sees (`taskNumberInSearch`, `seesProjectWithKey`); a key that names none
  of them is searched as words.
- **My tasks** in the menu, after Projects, and a tile on the dashboard with the number of open
  tasks assigned to the reader (`countMyOpenTasks`), are for whoever works on a project that's
  visible to them and not archived (`showsMyTasks`, through `worksOnAnyProject`): someone at a
  company that only follows, a Watcher, or a staff member who isn't one of a project's staff
  members doesn't get them. The page itself opens for everyone while projects are on, empty for
  them. The item stays in the menu whatever the count, but the tile is left out while it counts 0
  (decision 0101).
- While projects are off it's the 404 page, and there's no item or tile.

### Subtasks

A task is broken down into **subtasks**: tasks of the same project, with numbers of their own, put
under it (`src/server/tasks/subtasks.ts`). Whoever works on the project (`mayChangeSubtasks`):

- creates a subtask by its title alone (the defaults of a new task otherwise) or with every detail
  from the new-task form (`createTask` with `parent`);
- puts an existing task of the project under it by its number ("12", "#12" or "WEB-12",
  `addSubtask`);
- takes a subtask off it (`removeSubtask`): it stays a task of the project, of its own.

The rules (`subtaskRefusal` in `src/lib/tasks/rules.ts`) are checked while both tasks are locked:
only a task of the same project, never the task itself, one level deep (a subtask takes no subtasks,
and a task with subtasks can't become one), at most `MAX_SUBTASKS` (50) per task, and a task that's
a subtask of another already is refused with its parent named, so nothing moves without saying so.
Each is allowed in every status of either task, and nothing follows from a status: a parent closes
with open subtasks, and a subtask closes on its own.

The parent's history says which subtask was added or removed (`subtasks`), and a task put under a
parent or taken off one says so in its own (`parent`); a new subtask gets no entry of its own, as
creating leaves none. Each entry moves its task's last activity, and names the other task by its
number and its title as it is now, a link to its page; `getTask` gives only a task of the same
project there, so a wrong row could never show another project's task.

### Checklists

Each task has one **checklist**, its items in order (`src/server/tasks/checklist.ts`). Whoever works
on the project (`mayChangeChecklist`) adds an item at the end (one line, at most
`TASK_CHECKLIST_ITEM_MAX_LENGTH`, 200, characters, and at most `MAX_CHECKLIST_ITEMS`, 50, items),
ticks and unticks it, edits what it says, moves it up or down and removes it, in every status of the
task. Each change waits for the task's lock (`changeTask`):

- Ticking sends the state wanted, so pressing twice changes nothing the second time; a ticked item
  keeps who ticked it and when (`checked_by`, `checked_at`).
- Editing sends the text its dialog opened with (`keptFields`: the page behind it may refresh after
  a refusal, and the dialog keeps its text), and is refused when someone changed the item meanwhile
  (`errors.tasks.checklist.changed`, which says to close the dialog); another Save is refused too
  until the dialog is closed and opened again.
- Moving swaps the item's place with its neighbour's, through 0, which no item keeps, so the unique
  place per task always holds; removing deletes the row, after asking.

A checklist is a working list, not a record: its changes leave no history entry and don't move the
task's last activity. Every reader of the task sees it, with who ticked each item, by name.

### Links between tasks

Two tasks of one project are **linked** (`src/server/tasks/links.ts`), in one of two ways: **Related**,
or one **Blocks** the other, which then reads **Blocked by**. Whoever works on the project
(`mayLinkTasks`) links another task by its number ("12", "#12" or "WEB-12", read in one place with
subtasks, `typed-number.ts`) with `linkTask`, and removes a link with `unlinkTask`.

- A pair is one row of `task_link`, the lower ID first, with the kind as seen from that task
  (`related`, `blocks` or `blocked_by`; `otherSideOfLink` turns it round).
- The rules (`taskLinkRefusal` in `src/lib/tasks/rules.ts`) are checked while both tasks are locked
  (`alsoLockTasks`): only a task of the same project, never the task itself, and at most
  `MAX_TASK_LINKS` (20) links per task. A pair linked already the same way changes nothing; linked
  another way, it's refused until that link is removed, so changing the kind is removing the link
  and adding it again.
- A parent and its subtask may be linked too. Nothing follows from a link: a blocked task can still
  be started and closed.
- Both tasks get a `link` entry in their history (added or removed, with the kind as seen from each,
  `task_entry.link_kind`, and the other task in `other_task_id`), and each entry moves its task's last
  activity. As with subtasks, `getTask` names only a task of the same project there.

A task's page reads its links with `loadLinkedTasks`: what blocks it first, then what it blocks, then
what's related, each by its number and its title, with its status, due date and assignees.

### A task's milestone and labels

Whoever works on the project (`project:work`, `mayChangeMilestoneAndLabels`) puts a task in one of
its project's [milestones](#milestones-and-labels), moves it to another or takes it out
(`setTaskMilestone` in `src/server/tasks/milestone.ts`), and puts the project's labels on it and
takes them off (`changeTaskLabels` in `labels.ts`). Both are task work (`changeTask`), refused
while signed in as someone and in an archived project.

- **The milestone** is sent with the one the dialog opened with, or for Remove the one the page
  showed (`from`), and refused when the task's milestone changed meanwhile
  (`errors.tasks.milestones.changed`, worded for the dialog, which stays open; Remove, from a menu,
  says `errors.tasks.changed` instead). Only an open milestone of the
  task's own project takes it: another project's, an ID no milestone has or anything else gets one
  answer (`errors.tasks.milestones.unknown`), and a closed one is refused
  (`errors.tasks.milestones.closed`), though a task in a milestone that closes stays in it, and
  choosing the milestone it's in changes nothing. Each change is a `milestone` entry naming the
  milestone it left (`from_milestone_id`) and the one it went to (`milestone_id`), and moves the
  task's last activity.
- **Labels** are sent as the keys to put on and to take off, so only what the dialog's user changed
  is saved, as with the people on a task: a label on the task already isn't added again, one that's
  off isn't taken off, and a key in both lists is added. A label to add must be one of the
  project's (`errors.tasks.labels.unknown`, one answer for another project's, an unknown key or
  anything else) and not archived (`errors.tasks.labels.archived`); a task keeps an archived label
  until it's taken off. A task holds at most `MAX_LABELS_PER_TASK` (10), counted under its lock
  (`errors.tasks.labels.full`). Each label put on or taken off is a `labels` entry, and the task's
  last activity moves.
- **Under the locks:** the milestone or labels a change names are read while `changeTask` holds the
  project's row `FOR SHARE`, and closing a milestone or archiving a label takes that row
  `FOR NO KEY UPDATE`, so the two take turns: a milestone closed first refuses the task, and one
  the task went in first keeps it.
- **Reading:** everyone who reads the task sees its milestone (`getTask`'s `milestone`: its name,
  due date and whether it's closed) and its labels by name, archived ones too, and the history
  names the milestones and labels as they are now (`milestone`, `fromMilestone`, `label`). Only
  ones of the task's own project are ever shown, whatever a row says. A reader who may change them
  now also gets what to choose from (`choices`): the project's open milestones (and the closed one
  the task is in), and its labels in use (and the archived ones the task has).
- The tasks module reads milestones and labels only through the projects module
  (`findProjectMilestone`, `milestonesByIds`, `milestonesToChoose`, `findProjectLabels`,
  `labelsByIds`, `labelsToChoose`); it owns `task.milestone_id`, `task_label` and the entries.
- **On the page** (`src/app/(app)/tasks/[reference]/`): the Details card shows a **Milestone** row
  (its name, when it's due and "Closed" when it is) and a **Labels** row (badges) only once the
  task has them, each with a "⋯" menu for whoever got `choices` (`MilestoneMenu`: Change
  milestone…, Remove from milestone; `LabelsMenu`: Change labels…, in `milestone-labels.tsx`).
  Adding the first starts in the header's Add menu (**Milestone…**, **Labels…**, offered only while
  the task has none and there is something to choose), like the checklist and the links. Both open
  the one milestone dialog that `MilestoneDialogHost` holds around the header and the cards, a
  select of `choices.milestones` that keeps the milestone it opened with (sent as `from`) and its
  choices while it's open, like Edit details: when a colleague changed the milestone meanwhile, the
  save is refused and the page refreshes behind the dialog, which stays open with its refusal even
  when the refresh takes away the entry or the row that opened it (focus then goes to the card's
  heading when it closes, or the main content for the Add menu's button), and saving again is
  refused again until it's opened anew. Remove from milestone (`removeTaskMilestoneAction`) sends
  the milestone the row shows as `from` and none to go to. Change labels… is a searchable
  multi-select of `choices.labels` that sends
  the labels ticked and those the task had when it opened (`was_label`), so what a colleague did
  meanwhile stays. The activity says each `milestone` entry (put in, moved from A to B, removed
  from) and each `labels` entry (added or removed, the label as a badge).

### Time and estimates

People log the time they worked on a task ([decision 0093](decisions/0093-time-on-tasks.md)):
who, the day, how long and one line of what was done. A task may also have an **estimate**, and its
page shows the time logged against it. Tasks are their own model, so this is not the time logged on
requests ([hours](hours.md), decision 0066): nothing is rounded or counted, and no reserved hours,
hours report, balance, webhook, API or email ever holds it. It doesn't depend on the
`hours.enabled` setting ("Log time on requests"); it comes with projects.

- **Who logs:** whoever works on the project (`project:work`, `mayLogTaskTime`) logs their own time
  and corrects or removes their own entries. The project's lead (while they work on it) and the
  staff Admins and Managers who are its members (`project:work` with `project:edit`,
  `mayLogTaskTimeForOthers`) also log for anyone who works on the project now, and correct or
  remove anyone's entry (`mayChangeTaskTime`). A Watcher, Finance and a Follow-level company only
  read. Time is read-only in an archived project and while signed in as someone. Nothing about it is
  staff-only: everyone who reads the project sees its time.
- **The worker** is chosen by their key in the project (`personKey`), from the people who work on it
  now (`assignableIn`), never a user ID. A correction changes the day, the time and what was done,
  never who worked it. Someone who left the project keeps the time they worked; the lead or a
  manager can still correct or remove it.
- **An entry** holds a day from 2000-01-01 up to today in the actor's own time zone, from 1 minute to
  24 hours, and one line of what was done, as typed. A task holds at most `MAX_TASK_TIME_ENTRIES`
  (500) entries that aren't removed (the page offers no Log time once a task is full). A correction
  that keeps the entry's day isn't checked against today again, since it may be today in the zone
  of whoever logged it. Time is logged in any status of the task.
- **History:** every change (`TASK_TIME_CHANGES`: logged, changed or removed) leaves a `time` entry
  in the task's history (`to_value` is the change) and the entry as it is then in
  `task_time_version`. A correction or removal sends the version it started from and is refused
  when the entry changed meanwhile (`errors.tasks.time.changed`). The Change dialog keeps sending
  the version it opened with (`keptFields`), so its refusal says to close it instead
  (`errors.tasks.time.changedInDialog`). A correction that changes nothing leaves no entry. A
  removed entry keeps its row (`removed_at`) and adds up to nothing. Logging time doesn't move the
  task's last activity, and nobody is emailed.
- **Locking:** `changeTask`, as for every task change; the worker goes in `alsoLock` whenever the
  change writes a row naming someone other than the actor, and the `task_time` row is locked
  `FOR UPDATE` after the task's ("Lock order" in [security measures](security-measures.md)).
- **The estimate** (`task.estimate_minutes`) is set in Edit details by whoever may change the task
  (`mayChangeTask`). A change leaves an `estimate` entry (the minutes from and to) and moves the
  last activity like the other details.
- **Where it shows:** only on the task's page: Time… in the Add menu, a Time section in the
  description card with the total against the estimate and, for each entry, a menu with Change…
  and Remove…; the Estimate in Edit details; a Time row in the details card; and lines in the
  activity. My tasks, the Tasks table and the board show none, and a task's time doesn't add up its
  subtasks'. The project overview doesn't add time up either ([The overview](#the-overview)).

### Requests and tasks

A request and a task are **linked** ([decision 0090](decisions/0090-requests-linked-to-tasks.md)), so
the staff can see from a request what's being done about it, and from a task whom it's for. A link is
a row of `task_request_link` (the task, the request, who linked them and when), owned by the tasks
module. Neither module imports the other: `src/server/request-tasks/` is the only code that imports
both public APIs, checks each side through its own module, and is what the pages call.

- **Who links:** staff who work on requests (`requests:manage` on the request, so never on a
  deactivated company's) and on the task's project (`project:work`), never while signed in as
  someone. They link from either page by the other's number, and remove a link. A number the actor
  can't use gets one answer whether it exists or not (`errors.links.unknown`,
  `errors.tasks.requests.unknownTask`). A task holds at most `MAX_REQUESTS_PER_TASK` (20) requests
  and a request `MAX_TASKS_PER_REQUEST` (20) tasks, counted while both rows are locked: the change
  runs through `changeTask` and locks the request's row after the task's ("Lock order" in
  [security measures](security-measures.md)), and checks there again that the actor works on
  requests and the company is active. A request's limit counts its links in every project, so its
  page says it's full without a number (`requestHasAllTasks`) and offers no link that would be
  refused; the staff who may link can learn from it that a request has links they don't see, never
  which.
- **Turning a request into a task:** from the request's page, a project the staff member works on,
  then the new-task form filled in from the request (`requestForNewTask`): its title, and its
  description as literal Markdown with mentions as names, written as text, so the task mentions
  nobody by them (`requestAsNewText`), and without links to the staff's pages, as every task text
  is. They read and edit it before creating, since everyone in the project reads the task; for an
  internal request, the form adds that only the staff read the request. `createTaskFromRequest` creates the task and the link in one
  transaction. The request stays as it was: its status, its people and its files.
- **Who sees a link:** only someone who reads both sides, decided each time it's read. A task's page
  shows the requests its reader may read (`readableRequests`, the requests module's own scope: a
  company's people only their company's requests, the company's name only to the staff), and a
  request's page the tasks in projects its reader sees (`projectsSeenBy`), none while projects are
  off. Nothing else gets a link: no list, report, logged time, webhook, API or email.
- **No history:** linking leaves no entry on either side. A request's entry would reach its
  webhooks and emails, and a task's entry naming a request would have to be hidden per reader; the
  row keeps who linked them and when.

## The overview

A project's **Overview** tab (`/projects/<key>`) opens with its numbers
([decision 0094](decisions/0094-a-projects-overview-worked-out-when-its-read.md)): where its tasks
stand, what is overdue, how far its milestones are and who has the open work. They're read through
`readProjectOverview` (`src/server/tasks/overview.ts`), which works them out each time the page is
read from one access check and a handful of grouped queries on the pool, all by the project's ID.
Nothing is stored, so there is nothing to keep in step.

- **Who sees it:** everyone who reads the project (`project:view`) sees the same overview, a
  company's Watcher too, since nothing on a task is the staff's alone. People show by name with
  their key in the project (`personKey`), never an ID or an address. An archived project shows the
  same, read-only. A project the reader can't see, or any while projects are off, is "not found".
- **Counting:** a subtask counts as a task of its own everywhere on the overview. Estimates and
  logged time are left out (the task's own pages have them), and so are a trend graph and progress
  in the list of projects.
- **Links:** the counts per status, the overdue ones and the workload's link to the Tasks list
  ([The Tasks table](#the-tasks-table)) filtered to exactly what they count, and follow that filter's
  own rule, so each matches the list it opens. A 0 isn't linked, and neither is someone without a
  name to show, whom the Assignee filter can't name. A milestone's name opens its tasks in every
  status, the cancelled ones too.
- **Layout:** the numbers come first. The left column holds Tasks, Milestones, Workload and About,
  the right one Overdue, People and Companies. Below 1280px they stack, the left column first.
- **Tasks:** how many tasks are in each of the five statuses, each above 0 a link to the Tasks list
  at that status. A project without tasks says "No tasks yet." and offers **New task** to whoever
  may create one.
- **Overdue**, once the project has an open task: the five open tasks overdue longest (the
  earliest due date first, then by number, `OVERDUE_SHOWN`), **See all N overdue tasks** when there
  are more, and "Nothing is overdue." when none is. "Today" is the reader's, in their time zone, by
  the Tasks table's own rule (`dueCondition`), so the number is the one the list shows.
- **Milestones:** each open milestone with its due date (**Past due** once the date has passed
  while it's open), a progress bar and "6 of 10 done", counted as a task counts its subtasks: done,
  of all but the cancelled ones; one whose tasks are all cancelled says so.
  Closed milestones are folded away: the ten closed most recently (`CLOSED_MILESTONES_SHOWN`), then
  "and N more". A project without milestones points whoever may edit it to Settings and shows
  everyone else no card. The milestones come through the projects module's `milestonesForOverview`.
- **Workload**, once the project has an open task: each person's open tasks by status and how many
  are overdue, sorted by Open tasks (the default), Overdue or Name and paged
  (`PROJECT_WORKLOAD_TABLE`), with a graph of lying stacked bars above the table
  ([Reports and graphs](reports.md#the-graphs)) and a **Not assigned** row under it. A task with
  several people counts for each of them. Only people an open task is assigned to who still work on
  the project are listed, as the Assignee filter has them, so it names nobody the tasks don't show
  already; a task whose only assignees have left counts as not assigned.

## Archiving

`archiveProject` and `restoreProject` (`project:manage`). An archived project is read by everyone
who may see it, and nothing changes in it but restoring it, who's in it and its tasks included (see
[Who may do what](#who-may-do-what)). It moves from the list of projects to the archived ones, and
keeps when and by whom it was archived (`archived_at`, `archived_by`).

## Deleting a project

Staff Admins (`project:delete`) delete a project for good in two steps, with a wait between them
([decision 0100](decisions/0100-deleting-a-project-waits-14-days.md)):

1. **Plan it.** The project must be archived first. On its Settings tab, **Delete project…** asks for
   its key, and for the second step from the last 15 minutes. It's `planProjectDeletion`
   (`src/server/projects/deletion.ts`): it stores a `planned_deletion` row due `DELETION_WAIT_DAYS`
   (14) days later, records `project_deletion_planned`, and queues the `deletion-planned` email to
   every other active staff Admin, which says who planned it, when it's due and how to cancel it.
   Nobody else is emailed. The project's pages show a notice with the due date to the staff who
   manage projects (`projects:manage`) and to nobody else.
2. **Wait.** While it's planned, restoring the project is refused (`errors.deletion.restorePlanned`),
   and any staff Admin can cancel it (`cancelProjectDeletion`, **Cancel the deletion** in the notice on the project's pages), with no second
   step: it gives nothing away, and stopping a mistake should be quick. Cancelling records
   `project_deletion_cancelled` and leaves the project archived.
3. **Deletion.** The hourly `planned-deletions` job (see [Jobs](jobs.md)) starts every project
   that's due, archived and planned still: it sets `deletion_started_at`, from when the project is
   "not found" for everyone, and can't be cancelled any more, since it's deleted in batches. It
   deletes the tasks 25 at a time, each batch in a transaction of its own, with everything they hold
   (as in [Deleting a task](#deleting-a-task), time included), then the project's labels, its
   milestones and the project itself with who was in it and the plan, and records
   `project_deleted` with its key. A run that stops halfway is finished by the next one. It does
   nothing while projects are off: if they're turned on again after the 14 days, a project that's
   due goes at the next run.

The project's **key stays taken**: it's noted in `retired_project_key` (the key only) in the
transaction that deletes the project, so no new project gets it and it's never the request prefix
either (`projectHasKey` counts it, for `createProject` and `setRequestPrefix`). The audit events
name the project by its key only, never by its name. A new table that points at a task or a project
has to go with it (or be emptied): the integration tests look through every table.

## Copies of a company's data

Every copy of a company's data ([A copy of a company's data](company-copy.md),
[decision 0103](decisions/0103-the-staffs-copy.md)) holds the projects the company has access to,
archived ones too, with their tasks, files and logged time, never earlier versions of texts, and
nothing while projects are off. Deleting a task, an earlier version of a task's text or a project
throws away the copies that could hold it, in the deletion's transaction (`forgetProjectCopies`,
see [Deleting for good](company-copy.md#deleting-for-good)); for a project, when the deletion starts.

## The audit log

Every change to a project leaves an event in the audit log, in the change's transaction, in the
Projects group: `project_created`, `project_changed` (its name, or that its description changed,
without the text), `project_lead_changed`, `project_archived`, `project_restored`,
`project_deletion_planned`, `project_deletion_cancelled`, `project_deleted`,
`project_member_added`, `project_member_removed`, `project_company_added`,
`project_company_changed` and `project_company_removed`; for its milestones
`project_milestone_added`, `project_milestone_changed` (its name and due date from and to, and that
its description changed, without the text), `project_milestone_closed` and
`project_milestone_reopened`, and for its labels `project_label_added`, `project_label_changed`
(its name and tone from and to), `project_label_archived` and `project_label_restored`, each with
the project's key and the milestone's ID or the label's key. Turning projects on or off is
`projects_settings_changed`. Deleting an earlier version of a task's text is
`text_version_deleted`, with the task's reference, in the Companies and staff group, where the
requests' deletions are too, and so is `task_deleted`.

## Pages

- **Projects** in the menu and a tile on the dashboard, while projects are on, for the staff who
  manage projects (so they can create the first one) and for everyone who sees a project that's
  worked on (`showsProjects` in `src/server/projects/navigation.ts`). A project that's archived
  alone doesn't keep the section, though its page still opens.
- **My tasks** in the menu, right after Projects, and its tile on the dashboard after the Projects
  tile, with the number of open tasks assigned to the reader, for whoever works on a project
  ([My tasks](#my-tasks)), the tile only while there are any. The menu marks Projects, not My tasks, on a task's page.
- `/tasks`: **My tasks**, the tasks assigned to the reader: the status links, the search with Sort
  beside it, the Project and Due date menus and the pages, each task with its project's name under
  its title (a link to the project's Tasks tab), and from 1536px in a Project column. Empty, it
  says so and offers the reader's projects.
- `/projects`: the list, worked on or archived, with **New project** for the staff who manage
  projects. While projects are off, it's the 404 page, like every project page.
- `/projects/new`: the name, the key (suggested from the name) and the description, for the staff
  who manage projects.
- `/projects/<key>`: the project's header and tabs, then its **Overview**: its numbers first
  ([The overview](#the-overview)), its description (About) under them, and beside them the overdue
  tasks, then its lead, staff members and companies with their levels (People and Companies), people
  linked to their page only for the staff. Whoever may edit the description (`project:edit`,
  while the project isn't archived and nobody is signed in as them) gets a pencil beside it, named
  "Edit description", which swaps it for the Markdown editor in place, with Save description and
  Cancel; it saves as the Description row on Settings does (`describeProject`), and focus goes back
  to the pencil.
- `/projects/<key>/tasks`: its **Tasks** tab, for everyone who reads the project: a **List | Board**
  toggle, then the table of its tasks ("The Tasks table" above) with **New task** for whoever may
  create one, and an empty state that offers it.
- `/projects/<key>/board`: the **Board**, under the same Tasks tab, for everyone who reads the
  project ([The board](#the-board)): the toggle, the search with Sort beside it, the Priority, Due
  date and Assignee menus with the cards per lane, then the lanes.
- `/projects/<key>/tasks/new`: the title, the description with its files, the priority (Normal
  unless picked) and the due date, for whoever may create a task; creating one opens its page with a
  toast. With
  `?parent=WEB-1` (**Add with details**) it creates a subtask of that task, which it names, and
  Cancel goes back to it; a parent the reader can't add one to is left out. With `?request=AD-142`
  (**Turn into a task** on a request's page) it starts with the request's title and description,
  says so, links the new task to it, and Cancel goes back to the request; a request the reader may
  not link is left out, without saying why. In an
  archived project, or while signed in as someone, it says why no task can be created instead.
- `/tasks/<KEY-n>`: a task's page, for everyone who reads its project (anyone else gets the 404
  page), at the number in capitals (`/tasks/web-12` goes to `/tasks/WEB-12`). Its title and number,
  with **Edit details** (title, priority, due date) for whoever may work on it; its description,
  with who created it and **Edit** where it may be edited; its **Activity**, newest first, with
  **Show earlier activity** and a comment form for whoever may comment, where "@" lists the people
  to mention; and beside them its **Details**: the status (a select that saves when a status is
  picked, for whoever may work on it), **Assigned to** (one person per line, or "Not assigned yet"),
  **Subscribers** (the first four as avatars and how many more, a button that opens every name),
  the priority, the due date, the project and who created it. Whoever works on the project has a
  **Change** button by Assigned to and by Subscribers, each opening a dialog with a checkbox per
  person (themselves first); everyone in the project has **Subscribe** or
  **Unsubscribe** under the subscribers. Its activity says who assigned or removed whom in one
  sentence each. Each text shows its files, and a **Files** card under the Details lists them all
  ([Files on a task](#files-on-a-task)). The description's card also holds, under the description
  and its files, the task's **Checklist**, **Subtasks** and **Linked tasks** as sections, each
  only once it has something: a heading that folds it, with how many are done (subtasks cancelled
  left out) or, for the linked tasks, how many there are, open at first unless nothing in it is
  left to do (the linked tasks always open); each item's box (it saves as soon as it's pressed)
  with who ticked it and when, each subtask and linked task by its number and title with its due
  date, status and who it's assigned to, the linked tasks under small headings Blocked by, Blocks
  and Related; and for whoever works on the project, one "⋯" menu per line (Edit, Move up, Move
  down and Remove for an item, Remove from this task for a subtask, Remove link for a linked task)
  and a quiet **Add item** or **Add subtask** that opens the form at the end of the list, with
  **Cancel** (a subtask's has **Add with details** too), or **Link task**, which opens the dialog
  that links one (how, and the number). A task without them shows none: whoever works on the
  project adds to it with the **Add** menu in the page's header (**Checklist item** and
  **Subtask** open that section's form with the cursor in its field, **Existing task as a
  subtask…** a dialog that takes its number, **Linked task…** the dialog that links one), whose
  entries go as a list fills up. A subtask takes no subtasks, so its menu has no subtask
  entries: its Details start with its **Parent task**, and its Back link goes there. Under the
  details, its **Requests**, the linked requests its reader may read (number, title, status and,
  for the staff, the company), with **Link a request** and Remove for the staff who may, shown to
  everyone else only once it has something. In an archived project, or while signed in as
  someone, a notice says why and nothing can be changed.
- `/projects/<key>/settings`: its **Settings** tab, for whoever may edit or manage it
  (`project:edit`, `project:manage`; everyone else gets the 404 page). Its cards, for the staff who
  manage the project:
  - **Details:** the name, the key, the description and the lead, each a row with its value and an
    Edit dialog ([decision 0083](decisions/0083-settings-as-rows.md)). A lead who doesn't manage the
    project sees only the description row.
  - **Staff members:** each with a button that takes them off it, **Add member**, and **Add myself**
    for a staff Admin or Manager who isn't a member yet.
  - **Companies:** each with its level, a select that saves when a level is picked, and a button that
    takes the access away, and **Give access**.
  - **Milestones** and **Labels**, for whoever opens the tab: each a list, with, for whoever may
    edit the project now (`project:edit`, so its lead too), **Add milestone** and **Add label**, an
    Edit dialog per row (a milestone's description is one line), **Close** (asking first) and
    **Reopen** for a milestone, **Archive** and **Restore** for a label.
  - **Archive:** archiving or restoring it, each asking first.

  While the project is archived, nobody edits it, so the cards only list who's in it and its
  milestones and labels, and no row has a button.

## In the code

- `src/lib/projects/`: the levels (`values.ts`), the key's rules and suggestion (`keys.ts`) and what
  a label's tone and key may be (`labels.ts`: a tag's tones, and a key made from its name as a tag's
  is), free of zod and server code.
- `src/lib/tasks/`: a task's statuses, priorities, kinds of entry (a `milestone` entry names the
  milestones it left and went to; a `labels` entry its label, `TASK_LABEL_CHANGES`), the roles of
  the people on it and the table's filters (`values.ts`), its number, addresses and a number with its key in a search
  (`number.ts`) and who may do what with it, assigning and subscribing too (`rules.ts`), free of zod
  and server code; the board's lanes, its Closed column, its address and why a drop is refused
  (`board.ts`); the anchors of its page (`anchors.ts`).
- `src/lib/authz/projects.ts`: `getProjectPermissions`, `mayLeadProject`, `mayBeProjectMember` and
  the roles that work (`WORKING_STAFF_ROLES`, `WORKING_COMPANY_ROLES`).
- `src/db/schema/projects.ts`: `project`, `project_member` and `project_company` (migration
  `drizzle/0057_projects.sql`); `src/db/schema/tasks.ts`: `task`, `task_entry` and
  `task_text_version`, with `project.last_number` (migration `drizzle/0058_tasks.sql`), and
  `task_participant`, `task_mention` and `task_entry.person_id` (migration
  `drizzle/0059_task_people.sql`), `task.parent_id`, `task_entry.other_task_id` and
  `task_checklist_item` (migration `drizzle/0060_task_subtasks.sql`); a task's files are rows of
  `request_attachment` (`src/db/schema/requests.ts`) with `task_id` and `task_entry_id` (migration
  `drizzle/0062_task_files.sql`); and `task_link`, `task_entry.link_kind` and, in
  `src/db/schema/request-tasks.ts` so neither side's schema imports the other, `task_request_link`
  (migration `drizzle/0063_task_links.sql`); a project's `project_milestone` and `project_label`
  rows, `task.milestone_id`, `task_label` and `task_entry`'s `milestone_id`, `from_milestone_id`
  and `label_id`, which point only at milestones and labels that are never deleted on their own (migration
  `drizzle/0066_task_milestones.sql`).
- `src/server/projects/` (its `index.ts` is the public API): who reads a project, the change's lock
  and the conditions that find who works on it or is in it in a query over people
  (`worksOnProjectSql`, `inProjectSql`; `access.ts`), creating, renaming, describing, the lead
  and archiving (`projects.ts`), planning, cancelling and carrying out its deletion (`deletion.ts`,
  `deletion-notice.ts`), who's in it (`people.ts`), its milestones (`milestones.ts`) and
  labels (`labels.ts`), with what its tasks read of them, reading it for the pages (`read.ts`),
  the setting (`setting.ts`), the navigation (`navigation.ts`), and the projects someone works on
  for My tasks (`worked-on.ts`). Tasks number themselves only through its `takeTaskNumber`.
- `src/server/tasks/` (its `index.ts` is the public API): reading a task (`access.ts`, `detail.ts`),
  how every change is made (`change.ts`), creating (`create.ts`), status and details (`status.ts`),
  comments (`comments.ts`), edits (`edits.ts`), the Tasks table (`list.ts`), its search
  (`search.ts`) and its Assignee filter (`assignee-filter.ts`), the board (`board.ts`); who's on a
  task (`participants.ts`), assigning (`assignees.ts`), subscribing
  (`subscribers.ts`), the people's keys (`person-key.ts`, made as a request's mention keys are with
  `src/server/person-keys.ts`), deleting a task and a project's tasks (`delete.ts`), mentions
  (`mentions.ts`), taking people off tasks once they lost
  their place (`tidy-people.ts`), My tasks (`my-tasks.ts`), subtasks (`subtasks.ts`), checklists
  (`checklist.ts`), a task's milestone (`milestone.ts`) and labels (`labels.ts`), with their filters
  of the Tasks table and the board, the overview's numbers (`overview.ts`), a task's files
  (`attachments.ts`: who may upload and read one, removing one, and the files `getTask` gives),
  links between tasks (`links.ts`) and its side of requests linked to tasks (`request-links.ts`,
  which takes a request already checked by the requests module). Storing, claiming and serving files is `src/server/attachments/`'s, and
  `src/server/attachment-access.ts` asks the tasks who reads a task's file. It reaches projects only
  through `src/server/projects/`, and never imports requests. Nothing else writes
  `task_participant`, `task_mention`, `task_link`, `task_label`, `task.milestone_id` or
  `task_request_link`. Emails and reminders: `tell-people.ts`, `read-task-update.ts`,
  `sign-in-target.ts` and `reminders.ts`.
- `src/server/request-tasks/` (its `index.ts` is the public API): requests linked to tasks, the only
  code that imports both `src/server/requests/` and `src/server/tasks/`: linking and unlinking from
  either page (`links.ts`), turning a request into a task (`turn.ts`) and what each page shows of the
  other side (`read.ts`). The requests module's side is `src/server/requests/outside-links.ts`.
- `src/server/context.ts`: `afterProjectPeopleChange`, how the projects module has the tasks tidied
  after a change to who's in a project; `src/server/app-context.ts` hands it `tidyTaskPeople`.
- `src/app/(app)/projects/[key]/tasks/`: the Tasks table and the new task form;
  `src/app/(app)/tasks/`: My tasks; `src/app/(app)/tasks/[reference]/`: a task's page, with the
  dialogs that change who's on it (`change-task-people.tsx`), the Add menu and the sections it
  opens (`task-sections.tsx`, on `CollapsibleSection`), its Checklist (`checklist-section.tsx`,
  `checklist-controls.tsx`, `checklist-actions.ts`) and its Subtasks (`subtasks-section.tsx`,
  `add-subtask.tsx`, `subtask-actions.ts`) and its Linked tasks (`linked-tasks-section.tsx`), their
  lines' "⋯" menus a `RowMenu` each, its Requests card (`task-requests-card.tsx`), the dialogs that
  link a task or a request (`link-dialogs.tsx`, `link-actions.ts`); a request's Tasks card
  is `src/app/(app)/requests/[number]/request-tasks.tsx` (`task-controls.tsx`, `task-actions.ts`);
  `src/app/(app)/_tasks/`: what they
  share (the rows of both tables, `task-table.tsx`; the status, priority and due badges, the search
  excerpt, people and texts; the people to mention at "@", `mention-actions.ts`; the filters of the
  table and the board, `task-filters.tsx`, and the toggle between them, `task-view-toggle.tsx`; the
  line a task's page and the overview share, `task-line.tsx`); the overview's cards are in
  `src/app/(app)/projects/[key]/` (`overview-tasks-card.tsx`, `overdue-card.tsx`,
  `milestones-card.tsx`, `workload-card.tsx`), on `ProgressBar` and `StatLinks`
  (`src/components/ui/`);
  `src/app/(app)/projects/[key]/board/`: the board's page, with its cards drawn on the server
  (`_tasks/task-board-view.tsx`), the layer over `CardBoard` (`_tasks/task-board.tsx`) and the move
  (`_tasks/board-actions.ts`). The task page
  shares the request page's `SaveOnPickSelect`, `DetailRow` and `ShowEarlierLink`
  (`src/components/ui/`) and its attachment pieces (`src/app/(app)/_attachments/`), with a task's
  own files under each text (`task-attachment-list.tsx`) and its Files card (`task-files.tsx`).
- `src/lib/validation.ts`: `projectNameSchema`, `projectKeySchema`, `projectDescriptionSchema`,
  `projectLevelSchema`, `milestoneNameSchema`, `milestoneDescriptionSchema`, `labelNameSchema`,
  `labelToneSchema` and the `task…Schema`s; `src/lib/tables/tables.ts`: `PROJECTS_TABLE`,
  `PROJECT_TASKS_TABLE`, `PROJECT_WORKLOAD_TABLE` and `MY_TASKS_TABLE`.
- `src/server/people/staff.ts`: the prefix refusing a project's key (`setRequestPrefix`), and taking
  someone off the staff ending their memberships (`setStaffRole`). It, `members.ts`,
  `companies.ts` and `user-admin/admin-actions.ts` take people off tasks once they lost their place
  (`tidyTaskPeople`).
