---
title: 'Roles and permissions'
description: 'What each staff role and each company role may do, and the rules around giving roles, two-step verification, internal requests and signing in as a user.'
sidebar:
  order: 2
---

This page is for everyone. It lists what each of the four staff roles and the three company roles may do, then the rules for projects and the rules around roles: where they apply, who must use two-step verification, who may give which role, and what signing in as a user allows. [Concepts and glossary](/concepts/) explains the words.

## How roles work

- **Staff roles** (Admin, Manager, Finance and Support) belong to the person's account and apply in every company, whether or not they're a member of it. A deactivated company doesn't change them.
- **Company roles** (Admin, Client and Watcher) are one per company. They apply only in that company, and only while it's active. A person can have a different role in each company. See [Companies and their people](/concepts/#companies-and-their-people).
- A person who is on the staff and a member of a company has both. Their staff role works in every company, their company role adds what it gives in that one.

The role labels and the short descriptions the app shows when you choose a role:

| Role    | Kind    | Description                                                |
| ------- | ------- | ---------------------------------------------------------- |
| Admin   | Staff   | Manages staff, companies and settings.                     |
| Manager | Staff   | Manages companies and their people.                        |
| Finance | Staff   | Views all companies.                                       |
| Support | Staff   | Works on requests.                                         |
| Admin   | Company | Raises requests and manages who in the company has access. |
| Client  | Company | Raises requests, comments on them and approves work.       |
| Watcher | Company | Follows requests without taking part.                      |

## Staff roles

"Yes" means the role may do it in every company. Admin here is the staff Admin, who is not the same as a company's Admin.

### The staff and settings

| Ability                                                                                                        | Admin | Manager | Finance | Support |
| -------------------------------------------------------------------------------------------------------------- | ----- | ------- | ------- | ------- |
| Open Settings: the name users see, languages, appearance, mail server, incoming mail, attachments and webhooks | Yes   | No      | No      | No      |
| See the staff, invite people to the staff, make staff invite links, change staff roles, remove from staff      | Yes   | No      | No      | No      |
| Add, change, move, archive and restore request types                                                           | Yes   | No      | No      | No      |
| Add, change, archive and restore tags                                                                          | Yes   | No      | No      | No      |
| Add, change, move, archive and restore fields                                                                  | Yes   | No      | No      | No      |
| Choose the type of requests raised by email, and add, change and remove shared replies                         | Yes   | No      | No      | No      |
| Turn ratings of done requests on or off                                                                        | Yes   | No      | No      | No      |
| Turn logging time and reserved hours on or off, choose how time is rounded and when reserved hours are low     | Yes   | No      | No      | No      |
| Add, change, test and remove webhooks                                                                          | Yes   | No      | No      | No      |
| Add, change and remove the staff's own apps                                                                    | Yes   | No      | No      | No      |
| See which version runs, at the bottom of the sidebar and in the health check                                   | Yes   | No      | No      | No      |

### Companies

| Ability                                                                            | Admin | Manager | Finance | Support |
| ---------------------------------------------------------------------------------- | ----- | ------- | ------- | ------- |
| See every company, with its members, invitations and invite links                  | Yes   | Yes     | Yes     | Yes     |
| Register a company                                                                 | Yes   | Yes     | No      | No      |
| Change a company's name and details                                                | Yes   | Yes     | No      | No      |
| Deactivate and reactivate a company                                                | Yes   | Yes     | No      | No      |
| Delete a deactivated company for good, or cancel that                              | Yes   | No      | No      | No      |
| Make and download a copy of a company's data, the company's or the staff's         | Yes   | No      | No      | No      |
| Add, change and remove a company's own apps, and disconnect people from them       | Yes   | No      | No      | No      |
| Invite people to a company, make its invite links, change roles, remove members    | Yes   | Yes     | No      | No      |
| Add an existing user to a company directly                                         | Yes   | Yes     | No      | No      |
| Join a company with an invite link, or accept the invitation a link sends          | Yes   | Yes     | No      | No      |
| See a company's reserved hours, its bundles and all its time, on its **Hours** tab | Yes   | Yes     | Yes     | Yes     |
| Add, change and remove a company's bundles of reserved hours                       | Yes   | Yes     | Yes     | No      |

### Users

| Ability                                                                                   | Admin | Manager | Finance | Support |
| ----------------------------------------------------------------------------------------- | ----- | ------- | ------- | ------- |
| See every user and a user's page                                                          | Yes   | Yes     | Yes     | Yes     |
| Add a user, who gets a welcome email                                                      | Yes   | Yes     | No      | No      |
| Reset a user's two-step verification, sign them out everywhere, deactivate and reactivate | Yes   | No      | No      | No      |
| Delete a user permanently                                                                 | Yes   | No      | No      | No      |
| See a user's signed-in devices and the names of their connected accounts                  | Yes   | No      | No      | No      |
| Sign in as a user (see [Signing in as a user](#signing-in-as-a-user))                     | Yes   | Yes     | No      | Yes     |

### Requests

These apply to every company's requests, and to internal requests except where [Internal requests](#internal-requests) says otherwise.

| Ability                                                                                                              | Admin | Manager | Finance | Support |
| -------------------------------------------------------------------------------------------------------------------- | ----- | ------- | ------- | ------- |
| Read requests, with their priority and internal notes                                                                | Yes   | Yes     | Yes     | Yes     |
| Subscribe and unsubscribe yourself                                                                                   | Yes   | Yes     | Yes     | Yes     |
| Raise a request, for a company or as an internal request                                                             | Yes   | Yes     | No      | Yes     |
| Raise a request for someone at the company                                                                           | Yes   | Yes     | No      | Yes     |
| Reply, mention people and attach files                                                                               | Yes   | Yes     | No      | Yes     |
| Edit the description, and your own replies, until the request is closed                                              | Yes   | Yes     | No      | Yes     |
| Set any status except Waiting for approval, send a reply that waits for the company, or send a reply as the solution | Yes   | Yes     | No      | Yes     |
| Mark a request as done, cancel it and reopen it                                                                      | Yes   | Yes     | No      | Yes     |
| Change a request's title, type and priority                                                                          | Yes   | Yes     | No      | Yes     |
| See a request's tags, and filter by them                                                                             | Yes   | Yes     | Yes     | Yes     |
| Put tags on a request and take them off                                                                              | Yes   | Yes     | No      | Yes     |
| See a request's fields, the staff's own too                                                                          | Yes   | Yes     | Yes     | Yes     |
| Change a request's fields, open or closed                                                                            | Yes   | Yes     | No      | Yes     |
| See related requests                                                                                                 | Yes   | Yes     | Yes     | Yes     |
| Link requests and remove links, merge a duplicate into another request                                               | Yes   | Yes     | No      | Yes     |
| Be assigned to a request, and assign others                                                                          | Yes   | Yes     | No      | Yes     |
| Write internal notes                                                                                                 | Yes   | Yes     | No      | Yes     |
| Change who is subscribed to a request                                                                                | Yes   | Yes     | No      | Yes     |
| Remove a file from a request                                                                                         | Yes   | Yes     | No      | Yes     |
| Use your own saved replies and the shared ones, and add, change and remove your own                                  | Yes   | Yes     | No      | Yes     |
| Read a request's rating                                                                                              | Yes   | Yes     | Yes     | Yes     |
| See the time logged on a request                                                                                     | Yes   | Yes     | Yes     | Yes     |
| See how logged time was changed                                                                                      | Yes   | Yes     | Yes     | Yes     |
| Log your own time on a request                                                                                       | Yes   | Yes     | No      | Yes     |
| Correct or remove your own logged time                                                                               | Yes   | Yes     | No      | Yes     |
| Log time for a colleague                                                                                             | Yes   | Yes     | No      | No      |
| Correct or remove a colleague's logged time                                                                          | Yes   | Yes     | No      | No      |
| Approve or deny a solution                                                                                           | No    | No      | No      | No      |
| Delete a request for good                                                                                            | Yes   | No      | No      | No      |
| Delete an earlier version of a text for good                                                                         | Yes   | No      | No      | No      |

The staff never approve their own solution: that's the company's. Finance reads everything about requests and changes nothing. A Finance member who is also a Client of a company takes part in that company's requests as the company, with a Client's abilities. See [Statuses](/reference/statuses/) for what each role may do to a request's status.

### Reports

| Ability                                                                     | Admin | Manager | Finance | Support |
| --------------------------------------------------------------------------- | ----- | ------- | ------- | ------- |
| See the SLA reports of every company, under **Reports**                     | Yes   | Yes     | Yes     | Yes     |
| See the hours report of every company, on the **Hours** tab of **Reports**  | Yes   | Yes     | Yes     | Yes     |
| Download the time and the bundles as CSV files                              | Yes   | Yes     | Yes     | No      |
| See the requests report, on the **Requests** tab, with its **Ratings** card | Yes   | Yes     | Yes     | Yes     |

A company's own report is on its **SLA** tab, for everyone at the company once it has an SLA. The hours report is there only while logging time is on, and only for the staff.

### Logs

| Ability                                                          | Admin | Manager | Finance | Support |
| ---------------------------------------------------------------- | ----- | ------- | ------- | ------- |
| See the audit log, with the IP address and browser of each event | Yes   | Yes     | No      | No      |
| See recorded errors and look up an error reference               | Yes   | No      | No      | No      |
| See the background jobs and the queued jobs that failed          | Yes   | Yes     | No      | No      |
| Run, pause and resume jobs, retry or discard failed jobs         | Yes   | No      | No      | No      |

## Company roles

These apply in the company where the person has the role, while it's active. Nothing here covers what only the staff see: [What companies never see](/concepts/#what-companies-never-see) lists it.

| Ability                                                                                       | Admin | Client | Watcher |
| --------------------------------------------------------------------------------------------- | ----- | ------ | ------- |
| See the company's requests and their conversations                                            | Yes   | Yes    | Yes     |
| Subscribe and unsubscribe yourself                                                            | Yes   | Yes    | Yes     |
| Raise a request                                                                               | Yes   | Yes    | No      |
| Reply, mention colleagues, and attach files                                                   | Yes   | Yes    | No      |
| Edit a request's description, and your own replies, until the request is closed               | Yes   | Yes    | No      |
| Mark a request as done, cancel it and reopen it                                               | Yes   | Yes    | No      |
| Approve or deny a solution                                                                    | Yes   | Yes    | No      |
| Rate a done request, and change the rating, once the staff turned ratings on                  | Yes   | Yes    | No      |
| Raise a request by writing to the support address, once the staff set up incoming mail        | Yes   | Yes    | No      |
| Change the company's fields on a request, until the request is closed                         | Yes   | Yes    | No      |
| Change who of your company is subscribed to a request                                         | Yes   | No     | No      |
| See the time on a request, once hours are reserved for the company                            | Yes   | Yes    | Yes     |
| See the company's **Hours** tab, with what's left of its reserved hours                       | Yes   | No     | No      |
| See the company's Members page, invite people, make invite links, change roles, remove people | Yes   | No     | No      |
| Step down to a lower role, or leave the company (another Admin must remain)                   | Yes   | No     | No      |
| Make and download a copy of the company's data                                                | Yes   | No     | No      |
| Add, change and remove the company's own apps, and disconnect people from them                | Yes   | No     | No      |
| Connect one of the company's apps to your own account                                         | Yes   | Yes    | Yes     |
| Change the company's name or details, or deactivate it                                        | No    | No     | No      |
| See a request's priority or its internal notes                                                | No    | No     | No      |

Admins of a company manage its people, as [Your company](/using/your-company/) describes. The company's name and web address are for the staff. A Client or Watcher who wants a different role, or to leave, asks an Admin.

## Projects

[Projects](/projects/projects/) have their own rules, on top of the roles above. Nobody gets a place in a project through a role alone: it comes from being one of the project's staff members, or from the company's access and its level, worked out every time a project is read. A project someone may not see is "not found" to them.

**Staff**

| Ability                                                                | Admin | Manager | Finance | Support |
| ---------------------------------------------------------------------- | ----- | ------- | ------- | ------- |
| Turn projects on or off in **Settings**                                | Yes   | No      | No      | No      |
| Create projects, and see and manage every project without being in it  | Yes   | Yes     | No      | No      |
| Set up a project: its name, lead, staff members, companies, archiving  | Yes   | Yes     | No      | No      |
| Edit a project's description, milestones and labels                    | Yes   | Yes     | No      | No      |
| Delete tasks, projects and earlier versions for good, or cancel that   | Yes   | No      | No      | No      |
| See a project they are a staff member of                               | Yes   | Yes     | Yes     | Yes     |
| Create, change, assign and comment on tasks, and log time, as a member | Yes   | Yes     | No      | Yes     |
| Read and comment on its tasks, and follow them, as a member            | Yes   | Yes     | Yes     | Yes     |

Staff Admins and Managers work on a project's tasks once they add themselves to its staff members, like the rest of the staff; Finance follows. Support and Finance who aren't members don't see the project. Taking someone off the staff ends their places in projects, and coming back doesn't give them back.

**The lead** edits the project's description, milestones and labels, as long as they still work on the project. Nothing else: the name, the lead and who's in it are for the staff Admins and Managers. The lead also logs time for others and corrects anyone's time on its tasks, as the staff Admins and Managers among its staff members do, and gets no place on its tasks otherwise.

**Companies** get the level the staff gave them in each project. Everyone at the company who isn't a Watcher takes it:

| Ability                                                     | Follow | Work | Watcher (any level) |
| ----------------------------------------------------------- | ------ | ---- | ------------------- |
| See the project, its tasks and who's in it                  | Yes    | Yes  | Yes                 |
| Subscribe to its tasks                                      | Yes    | Yes  | Yes                 |
| Comment on its tasks                                        | Yes    | Yes  | No                  |
| Create tasks, change and assign them, be assigned, log time | No     | Yes  | No                  |

Someone at two companies with access gets the higher level. A deactivated company's people lose its access, and get it back when the company is active again.

An archived project is only read, apart from restoring it and, for staff Admins, deleting it or its tasks. While you're signed in as a user, every project is read-only, the user's own work included: [Signing in as a user](#signing-in-as-a-user) allows request work only.

## Who must use two-step verification

Two-step verification (MFA) is required for:

- staff Admins and Managers;
- the Admin of an active company.

Being the Admin of a deactivated company doesn't count: the rule follows the company only while it's active.

What counts as a strong second step for them:

- a passkey;
- an authenticator app;
- no password, and only GitHub accounts connected, each with two-factor authentication on (while GitHub sign-in is set up).

Email codes and trusted devices don't count for these roles. Everywhere, email codes stop working once an authenticator app is set up. For Finance, Support, Clients and Watchers two-step verification is optional but recommended, and email codes count for them.

Until a required account meets this, every page except the account pages sends the person to the **Security** tab, which says "Your role requires MFA". When someone becomes a role that requires it, their sessions that didn't use a strong second step end. [Account security](/using/account-security/#who-must-use-two-step-verification) has the steps.

## Giving roles

- **Company roles** are given by the people who manage the company's members: its Admins, and staff Admins and Managers. See [Changing a role](/using/your-company/#changing-a-role) and [Invite links](/using/your-company/#invite-links).
- **Staff roles** are given only by staff Admins, through staff invitations, staff invite links and the staff list in Settings. See [Staff](/settings/staff/).
- **Nobody raises their own role**, in the staff or in a company. A person may step down, never back up. Even a staff Admin who manages a company's members can't give themselves a higher role in it.
- **There is always an Admin.** The staff keep at least one staff Admin, and a company at least one Admin: "A company needs at least one admin. Make someone else an admin first."
- **Lasting access needs a recent confirmation.** Giving someone a staff role (also by invitation or invite link), raising a staff role, or giving the company Admin role needs the giver to have confirmed with their second step in the last 15 minutes: "Giving this role needs you to confirm it’s you first (at most once every 15 minutes)." Reactivating an account that kept a staff role or a company Admin role counts the same. Stepping down, removing someone, and the Client and Watcher roles need nothing. Everyone who can give these roles must use two-step verification, so they always have a second step to confirm with.
- **Finance and Support can't use invite links.** They can't join with one, or accept the invitation a link sends them, so a shared link is never a way into a company for them. An invitation someone sends them by email still works, and staff Admins and Managers can add them to a company directly.
- **A new staff Admin is announced.** When someone becomes a staff Admin, by a role change, an invitation, an invite link or a reactivation, every other staff Admin gets an email: "Morgan Manager is now a staff Admin on Adiutor".

[Invitations](/staff/invitations/), [Users](/staff/users/) and [Companies](/staff/companies/) describe the screens. [Deleting for good](/staff/deleting-for-good/) and [A copy of your company's data](/using/company-copy/) describe those two.

## Internal requests

An internal request belongs to no company. Only the staff read it, and only their staff role counts: no membership, invitation or invite link reaches one, and to anyone at a company it doesn't exist.

| Ability                                     | Admin | Manager | Finance | Support |
| ------------------------------------------- | ----- | ------- | ------- | ------- |
| Read an internal request                    | Yes   | Yes     | Yes     | Yes     |
| Raise one and work on it                    | Yes   | Yes     | No      | Yes     |
| Send it a solution, or wait for the company | No    | No      | No      | No      |

An internal request never waits for approval or for the company, because there's no company to answer it. See [Internal requests](/staff/internal-requests/).

## Signing in as a user

A staff member can see Adiutor as one of its users, to check what isn't working for them. Who may sign in as whom:

| Staff role | May sign in as                                    |
| ---------- | ------------------------------------------------- |
| Admin      | Anyone except staff Admins.                       |
| Manager    | Company users: anyone who isn't on the staff.     |
| Support    | Company users who aren't an Admin in any company. |
| Finance    | Nobody.                                           |

Nobody signs in as themselves, as a deactivated account, or as a user who turned **Sign-ins by staff** off (it's on by default, see [Account security](/using/account-security/#sign-ins-by-staff)). The staff member needs a strong second step on their own account and a confirmation with it from the last 15 minutes, whatever their role.

The limits while it lasts:

- It lasts 30 minutes from the start and isn't extended. It ends sooner when the staff member goes back to their own account or their own session ends, or when either person's rights change so that it's no longer allowed: a demotion, a deactivation, or the user turning it off.
- The staff member can do the user's request work with the user's rights: raise, reply, change status, rate a done request, edit the user's texts, subscribe and unsubscribe. When the user they signed in as is on the staff, they can also write notes, change details, tags and fields, link and merge requests, and assign.
- Everything else is refused: sign-in methods, account details, roles, members, invitations, companies and settings. Request types, tags and fields are settings, so managing them is refused too. The user's account pages are read-only, and show only the personal details the staff member sees on the user's page.
- A banner shows on every page. The user gets a security email and sees when it started and when it ended in their **Recent activity**.
- Request work done this way records the staff member. Only the user and the staff who see the audit log (Admins and Managers) are told: the user reads "Sam Support did this while signed in as you", and those staff "Sam Support did this while signed in as Casey Client". Everyone else reads it as the user's own work.

[Signing in as a user](/staff/signing-in-as-a-user/) has the steps.

## Related

- [Concepts and glossary](/concepts/)
- [Statuses](/reference/statuses/)
- [Your company](/using/your-company/)
- [Account security](/using/account-security/)
- [Users](/staff/users/) and [Companies](/staff/companies/)
- [Staff](/settings/staff/)
