---
title: 'Statuses'
description: 'Each status of a request, how staff, Admins, Clients and Watchers read it, who may set it, and how the lists and the board group requests by status, and the five statuses of a project task.'
sidebar:
  order: 3
---

This page is for everyone who works with requests, at a company or on the staff. It lists the seven statuses and what each means, who may set which one, what a reply does to the status, how solutions work, how statuses pause SLA deadlines, and how the lists and the board use statuses. The five statuses of a task in a [project](/projects/projects/) are at the end, under [Task statuses](#task-statuses). [Concepts and glossary](/concepts/#statuses) has the short version.

## The seven statuses

A request is always in one of these, in the order a request usually moves through them. The first column is the staff's wording. Two statuses are worded for whoever reads them: the staff see what the request waits for, Admins and Clients see what they need to do, and Watchers see that their company has to act.

| Status                  | Kind   | Admins and Clients see    | Watchers see                        | What it means                                                                |
| ----------------------- | ------ | ------------------------- | ----------------------------------- | ---------------------------------------------------------------------------- |
| Open                    | Active | Open                      | Open                                | Raised, or reopened, and not picked up yet.                                  |
| To do                   | Active | To do                     | To do                               | The staff have planned it.                                                   |
| In progress             | Active | In progress               | In progress                         | Someone is working on it.                                                    |
| Waiting for the company | Active | Waiting for your reply    | Waiting for your company            | The staff need something from the company first.                             |
| Waiting for approval    | Active | Waiting for your approval | Waiting for your company’s approval | The staff sent a solution, and the company decides if it solves the request. |
| Done                    | Closed | Done                      | Done                                | Finished.                                                                    |
| Cancelled               | Closed | Cancelled                 | Cancelled                           | No longer needed.                                                            |

- **Who reads which words.** The staff words go to everyone who works on requests as staff, and to staff who aren't members of the request's company (Finance, for example). Someone at the company who can reply (an Admin or a Client) reads the second column, and a Watcher the third. A person who is a Client of one company and a Watcher of another reads each request in the words of their role there.
- **Active and closed.** Done and Cancelled are the closed statuses. Waiting for approval is active, like the others.
- **Reopened.** A request that was done or cancelled and is worked on again shows **Reopened** next to its status, until it's closed again.
- **History.** Every change of status is an entry in the request's conversation: "Marked this request as done.", "Cancelled this request.", "Reopened this request.", "Proposed a solution.", "Approved the solution.", "Didn’t approve the solution.", or "Changed the status from In progress to Waiting for the company."

## Who may set which status

| Move to                 | Staff who work on requests (Admin, Manager, Support) | Company Admins and Clients                                 | Watchers |
| ----------------------- | ---------------------------------------------------- | ---------------------------------------------------------- | -------- |
| Open                    | Yes                                                  | Only to reopen a done or cancelled request                 | No       |
| To do                   | Yes                                                  | No                                                         | No       |
| In progress             | Yes                                                  | No                                                         | No       |
| Waiting for the company | Yes, on a company's request                          | No                                                         | No       |
| Waiting for approval    | Only by sending a reply as the solution              | No                                                         | No       |
| Done                    | Yes                                                  | Yes, from an active status except Waiting for approval     | No       |
| Cancelled               | Yes                                                  | Yes, from any active status, Waiting for approval included | No       |

- The staff set a status with the **Status** select on the request, or by moving its card on the board. Company Admins and Clients have three buttons instead: **Mark as done**, **Cancel request** (it asks first) and **Reopen**. [Following a request](/using/following-a-request/#mark-as-done-cancel-and-reopen) describes them.
- While a solution waits, Admins and Clients don't mark the request as done. They approve or deny the solution, which sets Done or In progress (see [Solutions](#solutions)).
- Finance reads requests and sets no status, unless they're also an Admin or Client of the company: then they act as the company. Watchers only read.
- Nobody changes anything on a deactivated company's requests. They can be read, and only by the staff.
- A change to the status the request already has is never made. If a colleague changed the status first, the change is refused with "This request’s status changed in the meantime. Check it and try again." and the page shows the request as it is.

## What a reply does

- A reply from the company to a request that is **Waiting for your reply** moves it to In progress by itself.
- Every other reply leaves the status alone, including a reply to a closed request: a reply never reopens one. A plain reply doesn't answer a solution either.
- The staff can choose the status with the reply. **Send and wait for the company** sends the reply and sets Waiting for the company, on a company's request that's still worked on and isn't waiting for the company already. An internal request has no company to wait for: one that already waits keeps that status until the staff move it on. **Send as solution** sends it and sets Waiting for approval (see below). **Send reply** changes nothing.

## Solutions

When the staff think a request is solved, they send their reply as the solution, and the company decides whether it is. [Approving solutions](/using/solutions/) is the guide for Admins and Clients, and [Sending a solution](/staff/sending-a-solution/) the one for the staff.

- **Waiting for approval comes only with a solution.** The status select never offers it. Only a reply sent with **Send as solution** sets it, so the company always has the solution's text to read. The staff send one only on a company's request that's still worked on and doesn't wait for approval already.
- **The company answers.** Admins and Clients see **Approve** and **Deny** above the reply form. Approving sets **Done**. Denying sets **In progress**, and the optional reason they give is saved as their reply. Watchers and the staff can't answer, and the staff don't approve their own solution.
- **From the email.** The email that announces a solution has **Approve** and **Deny** buttons. Each works once, only for that person and that solution, for 14 days, without signing in. [From the email](/using/solutions/#from-the-email) lists the pages a click can end on.
- **Other ways out.** The company can **Cancel request** while a solution waits. The staff can move the request to any other status, for example back to In progress, which takes the solution back.
- **Internal requests have none.** Nobody at a company could approve it.

## Reopening

- **Company Admins and Clients** press **Reopen** on a done or cancelled request. It becomes Open, shows **Reopened**, and the people on the request are told.
- **The staff** reopen a request by giving it any status that isn't closed. It shows **Reopened** as well.
- A reply to a closed request never reopens it, and the texts of a closed request can't be edited.

## Merging

When the staff merge a request into another one that repeats it (see [Merge a duplicate](/staff/handling-a-request/#merge-a-duplicate)), the duplicate becomes **Cancelled**, and everyone who reads it is told which request the conversation goes on in. Only a request that's still worked on can be merged, so a done or cancelled one is reopened first. Pressing **Reopen**, or any other change of the duplicate's status, ends the merge. A merged duplicate counts as cancelled in the deadlines and in [Reports](/staff/reports/), like any request cancelled while it was worked on.

## Statuses and deadlines

When the request's company has an SLA with times for its type, the request has a deadline for each time its type has there, **Response** and **Resolution**; one the staff raised themselves has only the resolution, and an internal request has none (see [Deadlines](/using/following-a-request/#deadlines)). The status decides whether their clock runs:

| Status                                        | The deadlines                                                                                                                                           |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open, To do, In progress                      | Run.                                                                                                                                                    |
| Waiting for the company, Waiting for approval | Are paused: the request's **Dates and deadlines** card shows **Paused** with the time left or over, and the clock runs again once the request moves on. |
| Done                                          | The first close decides the resolution: met in time, missed if late.                                                                                    |
| Cancelled                                     | The first close ends the resolution without an outcome ("No longer applies"), unless it had passed already: then it's missed.                           |

- **The response** is decided by the staff's first reply, whatever button sends it, not by a status. An internal note isn't a reply. Closing a request before that reply ends the response without an outcome, or misses it if it had passed.
- **Reopening** brings no deadline back: the first close decided it for good.
- **A deactivated company.** While a company is deactivated, its requests' deadlines are paused too, whatever their status.
- **Overdue** means a running deadline has passed. A paused deadline doesn't count, even once it's over its time: the staff's **Deadline** filter and the dashboard's **Overdue** tile leave it out.

## Filters on the lists

The lists of requests, across companies and on a company's page, start on **Active**. The filter's label is "Filter requests by status".

| Filter  | Shows                                                                |
| ------- | -------------------------------------------------------------------- |
| Active  | Every request that isn't closed: all five active statuses.           |
| Waiting | Requests waiting for the company, and requests waiting for approval. |
| Closed  | Done and Cancelled.                                                  |
| All     | Every status.                                                        |

A lane's "See all" link on the board opens the list showing only that status, under "Only requests with this status:", with **Show every status** to leave it. Across companies, **Active** and **Waiting** leave out the requests of deactivated companies. **Closed** and **All** keep them. [Finding your way](/using/finding-your-way/) shows the lists, and [Lists and board](/staff/lists-and-board/) the staff's.

## The board

The board shows the same requests as the list, in a lane per status, with the list's search, filters and sort, but without the status filter: every status has its lane. Across companies, as on the list, the lanes of active statuses leave out the requests of deactivated companies, and Done and Cancelled keep them. It has five columns:

| Column      | Lanes                                               |
| ----------- | --------------------------------------------------- |
| Open        | Open                                                |
| To do       | To do                                               |
| In progress | In progress                                         |
| Waiting     | Waiting for the company, above Waiting for approval |
| Closed      | Done, above Cancelled                               |

- Each lane is titled in the words of the reader's strongest role among the companies on the board, so someone who is a Client of one company and a Watcher of another reads "Waiting for your reply". A card whose company addresses its reader differently says its status in its own words.
- A lane of an active status shows 25, 50 or 100 cards, chosen with **Cards per lane**. **Done** and **Cancelled** show their latest five. A lane with more ends in "See all" and the number, which opens the list.
- A card's **Move** menu lists the lanes it may go to, following the rules above. Moving a card to Done or Cancelled asks first, since everyone on the request is told. From tablet width, cards can also be dragged. Waiting for approval's lane never takes a card, because that status comes only with a solution, and a solution is approved on the request, not by moving it. Watchers, Finance and anyone in a deactivated company only read, and see no **Move**.
- A company's own board, on its page, shows only its requests.

## Internal requests

An internal request, one that the staff raise for their own work, has the same statuses and the same words for the staff, except the two that wait for a company: it never gets **Waiting for the company** or Waiting for approval, since it has no company to answer. One that already waits for the company keeps that status until the staff move it on. See [Roles and permissions](/reference/roles-and-permissions/#internal-requests) for who reads and works on them.

## Task statuses

A task in a project is not a request, so it has statuses of its own, five of them, the same for everyone who reads the task:

| Status      | Kind   | What it means                           |
| ----------- | ------ | --------------------------------------- |
| To do       | Open   | Planned, and not started.               |
| In progress | Open   | Someone is working on it.               |
| In review   | Open   | The work is done and waits for a check. |
| Done        | Closed | Finished.                               |
| Cancelled   | Closed | No longer needed.                       |

- Any status may follow any other: a task that's done can be opened again, and nothing has to go through a step in between. Whoever works on the project changes it, from the task's page or by moving its card on the board. Nothing changes a task's status by itself, and SLAs don't apply to tasks.
- **Done** and **Cancelled** are the closed statuses. A closed task isn't overdue, even when its due date has passed, and people can still comment on it. Its description and comments can't be edited until it's reopened.
- The [board](/projects/lists-and-board/#the-board) of a project has four lanes: To do, In progress, In review and a **Closed** lane, which holds Done above Cancelled. The closed lane shows the latest five of each.
- A change of status is in the task's activity, and the people on the task are emailed about it, apart from whoever made the change.

## Related

- [Following a request](/using/following-a-request/#statuses)
- [Approving solutions](/using/solutions/)
- [Handling a request](/staff/handling-a-request/)
- [Sending a solution](/staff/sending-a-solution/)
- [Lists and board](/staff/lists-and-board/)
- [Roles and permissions](/reference/roles-and-permissions/)
- [Tasks](/projects/tasks/)
