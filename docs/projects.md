# Projects

Back to the [documentation](README.md).

The staff run projects beside requests. A project has a name, a **key** of its own ("WEB") that its
tasks are numbered with ("WEB-1"), a description in Markdown, a **lead**, its **staff members** and
the **companies** given access, each with a **level**: Follow or Work. Projects are being built in a
series of changes: this page covers projects and who's in them, and grows a section with each part
that follows (tasks, the people on them, the board, attachments, emails and the rest). Why projects
and tasks sit beside requests instead of inside them is in
[decision 0088](decisions/0088-projects-and-tasks-beside-requests.md).

## Words

- **Project:** the staff's own piece of work with a key, which staff Admins and Managers create. It's
  never deleted: archived, it's only read until it's restored. Its description is stored like a
  request's text: cleaned with `cleanMultilineText`, with its format marker (`description_format`,
  `WRITTEN_TEXT_FORMAT` for every new one: Markdown).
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
  an archived one's either (`project_key_idx`; `errors.projects.keyTaken`), so a task's number
  always names the same task.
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

Five permissions in a project (`PROJECT_PERMISSIONS` in `src/lib/authz/projects.ts`), worked out by
`getProjectPermissions` from the reader and the project:

| Permission        | What it allows                                                                  | Who has it                                                                                              |
| ----------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `project:view`    | See the project and who's in it                                                 | Staff Admins and Managers; its staff members; everyone at an active company with access                 |
| `project:comment` | Comment on its tasks                                                            | Its staff members; Admins and Clients at a company with access                                          |
| `project:work`    | Work on its tasks: create them, assign them, be assigned and change them        | Its staff members who are Admins, Managers or Support; Admins and Clients at a company with Work access |
| `project:edit`    | Edit what the project holds: its description                                    | Staff Admins and Managers; its lead, while they work on it                                              |
| `project:manage`  | Manage the project: its name, its lead, who's in it, archiving and restoring it | Staff Admins and Managers (`projects:manage`)                                                           |

- **Staff Admins and Managers** have the one global permission, `projects:manage`
  (`src/lib/authz/permissions.ts`): they create projects, see and manage every one without being in
  it, and work on its tasks once they add themselves to its staff members, like the rest of the
  staff. So a project's members are its real team.
- **A project's staff members** work on it by their staff role: Admins, Managers and Support work,
  and Finance follows (reads and comments). Support and Finance who aren't members don't see the
  project. Being a member counts only while someone is on the staff, and taking someone off the
  staff ends their memberships in the same transaction (`endProjectMemberships`, called by
  `setStaffRole`), so coming back doesn't give them their projects again. Deactivating an account
  is a pause instead: it keeps their staff role, their company memberships and their project
  memberships, none of which count while they're deactivated, and reactivating them gives all of
  them back (a staff role that needs it asks the reactivating Admin to confirm first).
- **Everyone at a company with access** gets the company's level, within what their company role
  allows: Admins and Clients take the level, a **Watcher** only reads. Someone at two companies with
  access gets the higher level.
- **A deactivated company's** people lose its access, like they lose its requests; it counts again
  once the company is reactivated.
- **The lead** edits the description (`project:edit`) while they work on the project, and nothing
  else: the name, the lead and who's in it are for the staff who manage projects.
- **An archived project** is only read: `project:view` and `project:manage` are all that's left, so
  the staff who manage projects can restore it. Who's in it doesn't change either (its staff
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

## Archiving

`archiveProject` and `restoreProject` (`project:manage`). An archived project is read by everyone
who may see it, and nothing changes in it but restoring it, who's in it included (see
[Who may do what](#who-may-do-what)). It moves from the list of projects to the archived ones, and
keeps when and by whom it was archived (`archived_at`, `archived_by`).

## The audit log

Every change to a project leaves an event in the audit log, in the change's transaction, in the
Projects group: `project_created`, `project_changed` (its name, or that its description changed,
without the text), `project_lead_changed`, `project_archived`, `project_restored`,
`project_member_added`, `project_member_removed`, `project_company_added`,
`project_company_changed` and `project_company_removed`. Turning projects on or off is
`projects_settings_changed`.

## Pages

- **Projects** in the menu and a tile on the dashboard, while projects are on, for the staff who
  manage projects (so they can create the first one) and for everyone who sees a project that's
  worked on (`showsProjects` in `src/server/projects/navigation.ts`). A project that's archived
  alone doesn't keep the section, though its page still opens.
- `/projects`: the list, worked on or archived, with **New project** for the staff who manage
  projects. While projects are off, it's the 404 page, like every project page.
- `/projects/new`: the name, the key (suggested from the name) and the description, for the staff
  who manage projects.
- `/projects/<key>`: the project's header and tabs, then its **Overview**: its description beside
  its lead, staff members and companies with their levels, people linked to their page only for
  the staff.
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
  - **Archive:** archiving or restoring it, each asking first.

  While the project is archived, the cards only list who's in it, and no row has a button.

## In the code

- `src/lib/projects/`: the levels (`values.ts`) and the key's rules and suggestion (`keys.ts`), free
  of zod and server code.
- `src/lib/authz/projects.ts`: `getProjectPermissions`, `mayLeadProject`, `mayBeProjectMember` and
  the roles that work (`WORKING_STAFF_ROLES`, `WORKING_COMPANY_ROLES`).
- `src/db/schema/projects.ts`: `project`, `project_member` and `project_company` (migration
  `drizzle/0057_projects.sql`).
- `src/server/projects/` (its `index.ts` is the public API): who reads a project and the change's
  lock (`access.ts`), creating, renaming, describing, the lead and archiving (`projects.ts`), who's in
  it (`people.ts`), reading it for the pages (`read.ts`), the setting (`setting.ts`) and the
  navigation (`navigation.ts`).
- `src/lib/validation.ts`: `projectNameSchema`, `projectKeySchema`, `projectDescriptionSchema` and
  `projectLevelSchema`; `src/lib/tables/tables.ts`: `PROJECTS_TABLE`.
- `src/server/people/staff.ts`: the prefix refusing a project's key (`setRequestPrefix`), and taking
  someone off the staff ending their memberships (`setStaffRole`).
