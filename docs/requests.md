# Requests

Back to the [documentation](README.md).

A request is what a company raises with the staff: a problem, a question or something new. Both
sides work it through in one conversation until it's done or no longer needed. This page says how
requests behave and where the code is; why they're built this way is in
[decision 0019](decisions/0019-requests-one-series-plain-text-and-a-history.md), for their
text in [decision 0021](decisions/0021-markdown-for-request-text.md), and for the people on a
request in [decision 0025](decisions/0025-people-on-a-request-one-table-with-roles.md), for
the emails about it in [decision 0031](decisions/0031-emails-about-requests.md), for the
board in [decision 0037](decisions/0037-a-board-of-requests.md), for raising one for someone
in [decision 0047](decisions/0047-staff-raise-a-request-for-someone.md), for internal requests
in [decision 0048](decisions/0048-internal-requests-have-no-company.md), for its attachments
in [decision 0044](decisions/0044-attachments.md), for its custom fields in
[decision 0078](decisions/0078-custom-fields.md), and for the search of what's written in
[decision 0080](decisions/0080-search-what-is-written.md), and for deleting one for good in
[decision 0099](decisions/0099-permanent-deletion.md).

## Words

- **Request:** one thing a company asks. It has a number, a title, a description, a type, a
  priority and a status, and belongs to one company, or to none as an internal request.
- **Internal request:** the staff's own request, without a company, which only the staff read
  (see [Internal requests](#internal-requests)). The screens show "Internal" where a request's
  company would be.
- **Reply:** a message in the request's conversation, from either side ("comment" in the database:
  `request_entry.kind`).
- **The staff's side and the company's side:** whoever works on requests as staff acts as the
  staff, everyone else as the company (`requestSide` in `src/lib/requests/rules.ts`). Each reply
  and change remembers its side, so the conversation still says who wrote what after an account
  is deleted.
- **Raise:** to create a request ("raise a request", never "ticket" or "issue" in the screens).
- **Assignee:** a staff member assigned to a request, one of the people who work on it. A request
  can have several, or none (see [Assigning](#assigning)).
- **Subscriber:** someone who follows a request: anyone on the staff or at its company who can
  read it (see [Subscribing](#subscribing)). The assignees and the subscribers are the people on
  a request, who an email about it will reach.

## Who may do what

Six permissions in the request's company (`src/lib/authz/permissions.ts`):

| Permission               | What it allows                                                                                                                                                                                                                         | Who has it                                         |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `requests:view`          | See the company's requests and their conversations                                                                                                                                                                                     | Everyone in an active company; every staff role    |
| `requests:contribute`    | Raise requests, reply, mark a request done, cancel it and reopen it, approve or deny a solution, edit the description and their own replies, change the company's fields while the request is open, rate a done request (company only) | Company Admin and Client; staff who work on them   |
| `requests:manage`        | Work on requests as the staff: any status, a solution, the title, the type, the priority, who's assigned, internal notes, tags, links, every field                                                                                     | Staff Admin, Manager and Support                   |
| `requests:view-internal` | See what only the staff see: the priority, internal notes, tags, links, the staff's own fields, and logged time beyond what the company sees                                                                                           | Every staff role (Finance reads, but doesn't work) |
| `requests:manage-time`   | Log time on a request for a colleague, besides one's own ([Logged time](hours.md))                                                                                                                                                     | Staff Admin and Manager                            |
| `requests:delete`        | Delete a request for good, and an earlier version of one of its texts ([Deleting a request](#deleting-a-request)); also for internal requests                                                                                          | Staff Admin only                                   |

- Everyone in a company sees all of the company's requests. A **Watcher** only reads.
- **Finance** reads every company's requests, with the priority, the internal notes and the tags,
  and changes nothing. A staff
  member who can't work on requests but is a Client of a company takes part there as the company.
- **Subscribing** takes no more than reading: everyone who sees a request subscribes and
  unsubscribes themselves. Other people's subscriptions are for the staff who work on requests
  (`requests:manage`: anyone's) and for a company's Admins (`members:manage`: their colleagues');
  see [Subscribing](#subscribing).
- A request someone may not see is "not found" to them, like a company they may not see.
- A **deactivated company's** requests can only be read, and only by the staff: its members lose
  access, so its requests are "not found" to them (see
  [Companies and roles](companies-and-roles.md)). For the staff they stay on the company's own
  page and under All, and leave the Active and Waiting lists that cover several companies.
- The staff who work on requests (`requests:manage`) can **raise a request for someone** at the
  company, an Admin or a Client, who is then who raised it (see
  [Raising a request for someone](#raising-a-request-for-someone)).
- **Internal requests** have no company, so only someone's staff role counts for them: the staff
  who work on requests raise them and work on them, Finance reads them, and nobody at a company
  finds one (see [Internal requests](#internal-requests)).
- **Tags** are the staff's: staff Admins manage them (`staff:manage`), the staff who work on
  requests put them on requests (`requests:manage`), and only readers with `requests:view-internal`
  see them (see [Tags](#tags)).
- **Custom fields** are defined by staff Admins (`staff:manage`). The staff who work on requests
  (`requests:manage`) change every field, open or closed; a company's Admins and Clients change
  the company's fields while the request is open (`mayEditField`); a Watcher and Finance change
  none. Only readers with `requests:view-internal` see the staff's own fields (see
  [Custom fields](#custom-fields)).
- **Links between requests** are the staff's too: the staff who work on requests link and unlink
  them (`requests:manage`), and only readers with `requests:view-internal` see them. The same staff
  merge a duplicate into the request it repeats, which everyone who reads it sees (see
  [Related and merged requests](#related-and-merged-requests)).
- **Ratings** are the company's: its Admins and Clients rate a done request (`requests:contribute`
  without `requests:manage`), and every reader sees the rating (see [Ratings](#ratings)).
- **Deleting for good** is for staff Admins alone (`requests:delete`), with their second step from
  the last 15 minutes (see [Deleting a request](#deleting-a-request)).
- While a staff member is **signed in as a user**, they can do that user's request work, which
  records them (see [Signed in as a user](#signed-in-as-a-user)), changing fields too; managing
  request types, tags and fields stays off, and so does deleting.
- The services check all of this themselves (`src/server/requests/`), and every operation has a
  row in `src/server/authorization-matrix.int.test.ts`.

## Statuses

Open → To do → In progress → Waiting for the company → Waiting for approval → Done, and Cancelled
for a request that isn't needed anymore (`REQUEST_STATUSES` in `src/lib/requests/values.ts`). Done
and Cancelled are the closed statuses.

- **The staff** who work on requests set any status on any request, with the status select on the
  request's page, except Waiting for approval (see [Solutions](#solutions)) and, on an internal
  request, Waiting for the company (see [Internal requests](#internal-requests)). It saves when a status
  is picked, never while moving through the list. On the board, moving a card to another lane
  changes its status the same way, for everyone who may (see [The board](#the-board)).
- **Company Admins and Clients** have three buttons instead: **Mark as done**, **Cancel request**
  (from any status but Done; it asks first) and **Reopen** (a done or cancelled request). They
  can't set the other statuses (`mayChangeStatus`). While a solution waits for them, they approve
  or deny it instead of marking the request as done.
- **A reply from the company** to a request that waits for it puts the request back in progress
  (`statusAfterReply`). No other reply changes the status: a reply to a closed request doesn't
  reopen it.
- **Send and wait for the company:** the staff can send a reply that makes the request wait for
  the company, on a company's request that's still worked on and doesn't wait already
  (`mayWaitWithReply`). An internal request has no company to wait for, so it never offers it
  ([decision 0063](decisions/0063-internal-requests-never-wait-for-a-company.md)).
  The page offers it by that rule and the service applies it too (`mayReplyWithStatus`), so it
  never reopens a closed request either. Nobody writes on a deactivated company's requests
  (`mayContribute`).
- **Reopening** from the company's side returns the request to Open. A reopened request shows a
  **Reopened** label, on the list and on its page, until it's done or cancelled again
  (`request.reopened_at`), and the conversation says who reopened it and when. Reopening a merged
  duplicate, or any other change of its status, ends the merge (see
  [Related and merged requests](#related-and-merged-requests)).
- The waiting status is worded for its reader, as one message: "Waiting for the company" (the
  staff), "Waiting for your reply" (those at the company who can reply), "Waiting for your
  company" (a Watcher). `requestAudience` decides which, from the reader's permissions in the
  request's company: the services give it with a request's page and with every row of a list
  (`requestAudienceIn` in `src/server/requests/access.ts`), so someone who is a Client of one
  company and a Watcher of another reads each request the same way in both places.
- When two people change a status at the same moment, the second is told the request changed and
  sees the request as it is, rather than overwriting it (`errors.requests.statusChanged`). The
  status select, the buttons and the board's Move menus send the status they showed (`from`), so
  the change is refused when the request has another status by now, also for the staff, who may
  make any move; the action then refreshes the page (`refreshOnConflict` in
  `src/app/(app)/refresh-on-conflict.ts`, which the details and text edits use too). A change without `from` is
  refused only when the move is no longer allowed.
- The Requests report on Reports counts the changes of status per month: a change from a status
  that's worked on to Done or Cancelled closes a request, one from Done or Cancelled back to a
  status that's worked on reopens it (the rule `isReopening` follows), and a change between Done and Cancelled
  counts for neither, so the requests open at a month's end follow from the counts alone. See
  [Reports](reports.md#the-requests-report).

### Solutions

The staff can say a request is fixed without closing it, for the company to confirm
([decision 0033](decisions/0033-solutions-the-company-approves.md)).

- **Sending one:** the reply form has a third button for the staff who work on requests, **Send
  as solution** (`mayProposeSolution`: a company's request that's still worked on and doesn't wait
  for an approval already). An internal request never gets one, since nobody could answer it. It
  sends the reply and sets **Waiting for approval** (`proposed`) in one
  change and one email (`replyToRequest` with `status: 'proposed'`). The status select never
  offers it, and `changeRequestStatus` refuses it, so a proposal always has its text.
- **Its words:** "Waiting for approval" (the staff), "Waiting for your approval" (Admins and
  Clients), "Waiting for your company's approval" (a Watcher). It shows under the Waiting tab, and
  its badge is the warning tone, like waiting.
- **Answering:** while a solution waits, the company's Admins and Clients (`mayAnswerSolution`,
  never a Watcher or the staff) see a notice above the reply form with **Approve**, which closes
  the request (Done), and **Deny**, which opens a dialog with an optional "What's still wrong?"
  field and puts the request back In progress (`answerSolution`, `statusAfterAnswer`). A reason
  is stored as their reply right before the change. A plain reply leaves the solution waiting:
  only the buttons answer it.
- **From the email:** the email that tells an Admin or Client of the solution has **Approve** and
  **Deny** buttons instead of "Open request". Each opens a link of their own
  (`/answer/<token>/approve` or `/deny`, a public path) that answers without signing in, once,
  only for them and that proposal, for 14 days (`createAnswerLink`, made by the email's job;
  `answerByLink`, with the same rules as the page). A person's click answers straight away
  (`Sec-Fetch-User: ?1`, `isPersonsClick`); any other visit, such as a mail scanner checking the
  link, ends on the link's page (`/answer/<token>`), which asks for a button press first. Safari,
  and every browser on an iPhone or iPad, never says a person clicked, so there the page always
  asks: unlike the sign-in link, it never goes on by itself, since it changes the request
  ([decision 0038](decisions/0038-request-links-continue-by-themselves.md)). The page
  then says what happened, and a link that can't answer any more says why: used, expired,
  overtaken (answered in the app, withdrawn, closed) or its person no longer able to answer.
  Only the email that tells of the proposal has the buttons; a later email while it still waits
  doesn't.
- **In the history:** "Proposed a solution.", "Approved the solution.", "Didn't approve the
  solution." (`statusChangeKind`, which the emails use too).

## Types and priorities

- **Types** are the staff's own (`request_type`, decision
  [0027](decisions/0027-request-types-the-staff-manage.md)). A fresh install has the four that were
  built in: Hotfix, Bug, Support and New feature, named in the language it's set up in. Each type
  has a name and what it's for (one text for every language, like the staff name), the priority a
  new request of it starts with, and a place in the order every list shows.
- **Keys:** a request, its history and the list's `?type=` filter hold a type's key
  (`request.type` points at `request_type.key`). A new type gets its key from its name
  (`requestTypeKeyFromName`: "Printers" becomes `printers`, then `printers_2`); a rename keeps
  it, and no key is reused, since types are never deleted.
- **Managing them** (Settings, Requests tab, Request types; staff Admins, `staff:manage`): add a type, edit its
  name, what it's for and its starting priority, move it up or down, archive or restore it
  (`addRequestType`, `updateRequestType`, `moveRequestType`, `archiveRequestType`,
  `restoreRequestType` in `src/server/requests/types.ts`). Each change but a move is in the audit
  log (`request_type_added`, `_changed`, `_archived`, `_restored`).
- **Archived types** aren't offered when a request is raised or its details are edited
  (`errors.requestTypes.unavailable`), but the requests that have one keep it, the edit dialog still
  shows it for them, and the list's filter and the history still name it. The last type that
  isn't archived can't be (`errors.requestTypes.lastActive`).
- **Names everywhere:** the services give each request's type name, and the names in a type
  change, as they're called now (`listRequests`, `getRequest`); every reader gets the types
  (`listRequestTypes`), the starting priorities only the staff.
- **Priorities:** Low, Normal and High. A request starts with its type's starting priority. Only
  the staff set one, when they raise a request for a company or later; a type's new starting
  priority is for requests raised from then on.
- **Company users never see a priority:** no label, filter, sort or line in the conversation. The
  services leave it out of what they return to anyone without `requests:view-internal`, so no page
  can show it by accident, and a change of priority doesn't count as the request's last activity.
- **The cards beside the conversation:** the Details card (`request-details.tsx`) lists the status,
  then each deadline that's due soon or overdue, the rating, who it's assigned to, the subscribers,
  the type, the priority and tags (the staff), the company, who raised it and the custom fields
  placed in Details, with **Edit fields** under them. A button stands with what it changes and has
  a short visible text: **Change** in the Assigned to, Subscribers and Tags rows, **Edit** at the
  top of the card (screen readers still hear "Edit details", "Change assignees" and so on).
  **Mark as done**, **Cancel request**, **Reopen** and **Merge into another request…** are in its
  footer. The Dates and deadlines card (`request-dates.tsx`) below Details and Fields has Raised,
  First response, the SLA with its Response and Resolution deadlines, and Last activity; on a
  request without an SLA's name or deadlines to show, it's called Dates. The rows of
  these cards are `DetailRow`s (`src/components/ui/detail-row.tsx`): a short value beside its name, a control, a list
  or a longer text below it.
- **Details:** the staff can change a request's title, type and priority (**Edit** in
  Details). Each
  change is a line in the conversation. The description and replies are edited by their own
  rules (see [Editing a text](#editing-a-text)).
- **Only what its editor changed is saved.** The dialog sends the three details and the values it
  opened with (`was_title`, `was_type`, `was_priority`); `updateRequestDetails` takes a detail as
  changed only when the two differ. A detail the editor left alone keeps what a colleague gave it
  meanwhile (someone who fixes a typo in the title doesn't put back the priority their page still
  showed), and isn't checked against the rules either. A detail the editor did change is saved
  while it's still what they saw. If a colleague changed it to something else, nothing is saved:
  the editor is told the details changed (`errors.requests.detailsChanged`) and the page is
  refreshed, so the dialog starts from the request as it is when it's opened again. If the
  colleague made the same change, there's nothing left to do. The priority a newly picked type
  brings counts as the editor's choice.

## Tags

- **The staff's own labels** ([decision 0073](decisions/0073-tags-are-the-staffs.md)): a request
  can have several, to sort and find requests by what they're about. Only readers with
  `requests:view-internal` see them. The services leave them out for everyone else: the list and
  board items (`loadRequestListItems`), `getRequest`, the history (`tags` is in
  `STAFF_ONLY_ENTRY_KINDS`) and the filter (`requestListCondition` applies it only for the staff).
- **Managing them** (Settings, Requests tab, Tags; staff Admins, `staff:manage`): add a tag, edit
  its name and its tone, archive or restore it (`addTag`, `updateTag`, `archiveTag`, `restoreTag`
  in `src/server/requests/tags.ts`), each change an audit event (`tag_added`, `_changed`,
  `_archived`, `_restored`), made in a transaction that locks the tags. Adds also take turns
  through an advisory lock, since before the first tag there's no row to lock: two names that make
  one key ("Billing", "billing!") get `billing` and `billing_2`, and only the name's own unique
  index gives `errors.tags.nameTaken`. Tags are sorted by name, the archived ones last.
- **Names, keys and tones:** a name is unique, ignoring case (`errors.tags.nameTaken`), at most
  `TAG_NAME_MAX_LENGTH` (40) characters, and can be renamed. A new tag gets a key from its name
  (`tagKeyFromName`, `^[a-z0-9_]{1,40}$`) that never changes, for the filter's address and
  webhooks. The tone is one of six (`TAG_TONES`: grey, blue, green, yellow, red, purple), each a
  pair of theme tokens (`tag-blue` on `tag-blue-soft`) kept apart from the status colours; a tag
  always shows its name, so colour never carries meaning alone (`TagBadge`).
- **Archived, never deleted:** an archived tag can't be put on a request
  (`errors.tags.unavailable`), but the requests that have it keep it, it can be taken off, and the
  history and the filter still name it.
- **Putting tags on a request** (**Change** in the **Tags** row of Details; the staff who work on
  requests, `requests:manage`): a dialog with a searchable multi-select (`MultiSelectField`).
  `changeRequestTags` (`src/server/requests/request-tags.ts`) is request work: it goes through
  `requestToChange`, the change limit and `changeRequest`, so it's allowed while signed in as a
  user (with `signedInAsWork`) and records no audit event. The dialog sends what was there when it
  opened, and only the difference is saved, tag by tag, as for assignees: what a colleague did
  meanwhile about any other tag stays. A request holds at most `MAX_TAGS_PER_REQUEST` (10) tags
  (`errors.tags.tooMany`).
- **The history:** every tag added or removed is an entry (`request_entry.kind` `tags`, the tag in
  `tag_id`, `added` or `removed` as the new value): "Added the tag Billing." It's the one record of
  who put a tag on or took it off (`request_tag` keeps only when). It names the tag as it's
  called now, shows only to the staff, emails nobody and doesn't move the request's last activity.
  Webhooks that chose tags hear of each one (see [Webhooks](#webhooks)).
- **In the lists and on the board,** a request's tags show as badges in the row under the title, and
  on a card next to the priority and status, all of them, wrapping; for the staff only.
- **The Tags filter** (staff only, next to Type and Priority): a menu with a checkbox per tag, each a
  link that adds or takes away that tag (`FilterChecksMenu`). A request shows only when it has every
  tag chosen. The address holds the keys, sorted, at most `MAX_TAG_FILTER` (5): `?tags=billing,urgent`
  (`parseTagFilter`, `tagFilterParam`); a key no tag has is dropped, and only as much of the
  parameter as five of the longest keys take is read (`TAG_FILTER_MAX_LENGTH`). The board keeps it.

## Custom fields

- **Facts the staff ask for and keep** on every request ([decision 0078](decisions/0078-custom-fields.md)):
  an order number, a version, a due date, an environment. Each field is filled in either by the
  company (asked when a request is raised) or by the staff only. The same fields hold for every
  request type; fields per type, a filter by field and reports by field come later.
- **Defining them** (Settings, Requests tab, Fields; staff Admins, `staff:manage`): add a field,
  edit it, move it up or down, archive or restore it (`addRequestField`, `updateRequestField`,
  `moveRequestField`, `archiveRequestField`, `restoreRequestField` in
  `src/server/requests/fields.ts`), each change but a move an audit event (`request_field_added`,
  `_changed`, `_archived`, `_restored`), refused while signed in as someone. Adds take turns through
  an advisory lock, as for tags. A field has a name (unique ignoring case, at most
  `FIELD_NAME_MAX_LENGTH`, 40), a hint (at most 200, may be empty), a key made from its name that
  never changes (`fieldKeyFromName`, `^[a-z0-9_]{1,40}$`, for webhooks), a kind (`FIELD_KINDS`:
  short text, long text, number, date, a choice, yes or no), who fills it in (`company` or `staff`),
  whether it's required when raising (company fields only), whether a choice takes several, and
  where it shows (`details`: a row of the Details card; `card`: the Fields card below it). The kind,
  who fills it in and whether it takes several choices are fixed once the field is added: changing
  them would change what stored values mean, or who has already seen them in the history. A choice's
  options have keys of their own, are kept in order, and are archived, never deleted; a choice field
  needs at least one option that isn't archived; one save may rename options in a chain or swap two
  names (the names pass through throwaway ones first, as the places do). At most `MAX_ACTIVE_FIELDS`
  (50) fields are in use at a time, with at most 50 options each (200 kept, archived ones too).
- **Archived, never deleted:** an archived field is offered nowhere and hides from requests, which
  keep their values; restoring it brings them back. The history still names it and its options.
- **Values** (`request_field_value`, one column per kind, and `request_field_choice` for the chosen
  options): short text up to 200 characters, long text up to 2,000 (plain text, its line breaks
  kept, `cleanMultilineText`; a text over twice that is refused before it's cleaned), a number with
  up to 15 digits and 4 decimals (`fieldNumber`, never through a JavaScript number), a day from
  1900-01-01 to 2100-12-31, options of that field that aren't archived (one the request already has
  stays), or yes or no. "Not filled in" removes the value; a select of one choice sends it as
  `NOT_FILLED_CHOICE` (`-`), which only a choice field reads so (for a text it's the text "-"). A
  value that doesn't fit is refused with a message that names the field (`errors.fields.number`,
  `day`, `yesNo`, `tooLong`, `text`). The history and webhooks hold a value in one written form
  (`canonicalFieldValue`, `parseCanonicalFieldValue` in `src/lib/requests/fields.ts`).
- **Raising:** the raise form asks the company's fields below the description, in order
  (`listRaiseFields`), the required ones marked; `raiseRequest` checks them past its rate limit and
  before the transaction (`checkRaisedFieldValues`, "Fill in {field}." for a missing required one,
  except on an internal request and on one raised from a mail, `via: 'email'`, which can't fill them in; one raised through the API fills them in) and
  stores them in it (`storeRaisedFieldValues`), without lines in
  the history: the request starts with them. Raising for someone asks the same fields. The staff's
  own fields aren't on the form.
- **Changing them** (**Edit fields**, on each card that shows a field the
  reader may change): one dialog with every field
  the reader may change, each with its own input (`field-inputs.tsx`). `changeRequestFields`
  (`src/server/requests/request-fields.ts`) is request work: `requestToChange`, the change limit and
  `changeRequest`, so it's allowed while signed in as a user (`signedInAsWork`) and records no audit
  event. Who may change a field comes from `mayEditField`: the staff who work on requests
  (`requests:manage`) change every field; a company's Admins and Clients (`requests:contribute`)
  change its fields while the request is open (`errors.fields.closed` once it's closed); a Watcher
  and Finance change none. The dialog sends each field's value as it opened, and only what its
  editor changed is saved: a field sent as it opened keeps what a colleague gave it meanwhile, and
  one the editor changed that someone changed meanwhile is refused (`errors.fields.changed`), so
  nothing is overwritten unseen.
- **The staff's own fields** reach only readers with `requests:view-internal`: the services leave
  them out for everyone else (`requestFieldValues` for the page, the Edit dialog's fields, the
  raise form's list, `listRequestFields`), and their history entries are `staff_field`, in
  `STAFF_ONLY_ENTRY_KINDS`.
- **The history:** every changed field is an entry with what it was and what it became (`field`,
  `field_id`, the written forms in `from_value` and `to_value`): "Changed Environment from Staging
  to Production.", "Filled in Version: 2.1.", "Cleared Version.", and for a long text only "Changed
  Root cause.". A `field` entry is read by everyone who reads the request and moves its last
  activity, as a change of title does; a `staff_field` entry is the staff's alone and doesn't.
  Changing fields emails nobody. Webhooks that chose fields hear of each one (see
  [Webhooks](#webhooks)).

## Related and merged requests

Why it's built this way is in
[decision 0077](decisions/0077-related-and-merged-requests.md).

- **The staff link requests that belong together,** such as a company's request and the internal
  request that fixes it, or two companies' requests about the same outage. Only readers with
  `requests:view-internal` see links, so a link may join requests of different companies, or an
  internal one: `getRequest` gives `links` only to them, and the history's `link` entries are in
  `STAFF_ONLY_ENTRY_KINDS`.
- **One row per pair** (`request_link`): a link has no direction, and its two requests are stored
  lower ID first (`linkPair`, the check `request_link_in_order`), so a pair is linked once however
  it was linked. Who linked them, and when the link was removed, is in both histories.
- **Linking and unlinking** (the **Related requests** card under Details, **Link a request** and
  **Remove**; the staff who work on requests, `requests:manage`): `linkRequests` and
  `unlinkRequests` in `src/server/requests/links.ts`. The other request is typed by its number, with
  or without the prefix ("AD-12", "12"; `requestReferenceSchema`, `parseRequestReference`). A
  number that names no request the actor works on is `errors.links.unknown`, the request itself
  `errors.links.self`, so it never says whether a request they can't see exists. Both requests need
  `requests:manage` and an active company (`requestToChange` on each). It's request work, through
  `changeTwoRequests` (`src/server/requests/change.ts`), which checks the actor's rights in both
  companies again and locks both requests in ID order, so two changes to one pair take turns
  instead of deadlocking. Linking two that are linked already, or unlinking two that aren't, changes
  nothing. A request is linked to at most `MAX_LINKS_PER_REQUEST` (20) others
  (`errors.links.tooMany`).
- **The card** lists the linked requests by number (a link to the request), title, company (or
  "Internal") and status, lowest number first. Finance sees it without the buttons; a request
  without links shows no card to whoever can't link.
- **The history:** every link made or removed is an entry on both requests (`request_entry.kind`
  `link`, the other request in `related_request_id`, `linked` or `unlinked` as the new value):
  "Linked this request to AD-12: The printer is broken." It names the other request as it is now,
  shows only to the staff, emails nobody and doesn't move either request's last activity. When the
  other request is gone (deleted with its company), `related_request_id` becomes `null` and the
  entry says "a request that's gone". Webhooks that chose related requests hear of each change
  (`links`; see [Webhooks](#webhooks)).
- **Merging a duplicate** (**Merge into another request…** in Details' footer, for the staff who work
  on requests): `mergeRequest` in `src/server/requests/merge.ts`, with the number of the request it
  repeats, typed as for a link (`errors.merge.unknown`). It's refused for the request itself, a
  request of another company (an internal request merges only into an internal one), a duplicate
  that's done or cancelled (so the merge counts as a cancel in Reports; reopen it first) and an
  original that was merged itself (`mergeRefusal` in `src/lib/requests/links.ts`, messages
  `errors.merge.*`); the original may have any status. Through `changeTwoRequests`, in one
  transaction, the duplicate is cancelled (`recordStatusChange`, so SLAs, Reports and webhooks see
  an ordinary cancel) and points to the original (`request.merged_into_id`, the check
  `request_merged_fits`: only while cancelled, never itself), both requests get a `merge` entry
  (`into` on the duplicate, `from` on the original, the other request in `related_request_id`),
  the original's last activity moves, and the duplicate's people who can read the original
  (`loadPeopleOn`, `subscribable`) are subscribed to it, without an entry, also someone who had
  unsubscribed from it (as a reply or a mention subscribes them again). Requests merged into the
  duplicate before point to the original from then on. The duplicate keeps its texts, files and
  history.
- **Everyone sees a merge:** the two belong to the same company, so `merge` entries aren't
  staff-only, and `getRequest` gives every reader `mergedInto` (the original's number and title).
  The duplicate's page shows "This request was merged into AD-12: …" with a link, above the
  description, and its reply form stays. The history says "Merged this request into AD-12: …" and,
  on the original, "Merged AD-13: … into this request."
- **Any change of the duplicate's status ends the merge** (`statusChange` in `change.ts` clears
  `merged_into_id` for every status but Cancelled), in practice reopening it; its history keeps the
  merge, and it can be merged again.
- **Who hears of it:** the duplicate's people get one email, that it was merged and that they
  follow the original now (`merged`, in place of its status change); nobody on the original is
  emailed. Webhooks hear of the duplicate's status change (`status`) and, on both requests, of the
  merge (`links`, `merged_into` and `merged_from`).

### A request's tasks

A request may be linked to tasks of projects ([decision 0090](decisions/0090-requests-linked-to-tasks.md),
"Requests and tasks" in [projects](projects.md#requests-and-tasks)): the **Tasks** card under Related
requests lists the linked tasks in projects its reader sees, each by its number (a link to the task),
title, project and status. The staff who work on requests and on a project get **Link a task** (its
number with the project's key) and Remove, and **Turn into a task**, a menu of their projects that
opens the project's new-task form filled in from the request; the request keeps its status, people
and files. A company's people see the card on their requests only for tasks in projects they see.
A request with as many tasks as it may have (counting those in projects the reader doesn't see)
says so, without a number, instead of offering another. Linking changes nothing on the request: no history entry, email or webhook, and its
last activity stays.

The requests module's side is `src/server/requests/outside-links.ts`: who may link
(`mayLinkRequests`), the request to link by its number (`requestToLink`, `requestPageToLink`) and
its lock (`lockRequestToLink`, the request's row last), what a task's page shows of the requests
linked to it (`readableRequests`), and a request as a new task's text (`requestAsNewText`). The
links themselves are the tasks module's, reached only through `src/server/request-tasks/`.

## Ratings

A company rates a done request from one to five stars, with a comment if it likes, so the staff
learn how their work landed. Why it's built this way is in
[decision 0079](decisions/0079-ratings-of-done-requests.md).

- **Turned on by a staff Admin:** Settings › Requests › Ratings (`ratings.enabled`, off by
  default; `setRatingsEnabled` in `src/server/requests/ratings-setting.ts`, with the audit event
  `ratings_settings_changed`). While it's off, `getRequest` gives no rating (`ratingsOn: false`,
  `rating: null`), emails and webhooks tell of none, and `rateRequest` refuses
  (`errors.ratings.off`); stored ratings and their history entries are kept.
- **Who rates:** an Admin or a Client of the request's company, while it's done (`mayRate` in
  `src/lib/requests/rules.ts`): not a Watcher, not the staff, never on an internal request or a
  cancelled one. Reopening keeps the rating; once it's done again it can be changed.
- **Rating:** `rateRequest` in `src/server/requests/ratings.ts`, as request work
  (`changeRequest`, the rule checked again on the locked row, `errors.ratings.notDone`). One row
  per request in `request_rating`: the stars (1 to 5, `RATING_STARS` in
  `src/lib/requests/ratings.ts`), the comment (plain text, cleaned with `cleanMultilineText`, at
  most `RATING_COMMENT_MAX_LENGTH`, 1000 characters; empty is none), who rated last and when, and
  the staff member signed in as them. A rating that changes nothing (same stars and comment)
  stores nothing. Otherwise it leaves a `rating` entry (`from_value` the stars it replaced, or
  none, `to_value` the stars, on the company's side), for every reader, and moves the last
  activity.
- **On the page:** the Details card's Rating row (`#request-rating`, `RATING_ANCHOR`) shows the
  stars ("4 of 5 stars"), the comment and "By Casey Client, …" to every reader, and to whoever may
  rate **Rate this request** or **Change rating**, a dialog with the stars as radio buttons and the
  comment. The history says "Rated this request 4 stars out of 5.", "Changed the rating from 2 to 4
  stars." or "Changed the comment of the rating (4 stars)."
- **Asked for in the email:** the email that says a request is done asks the people at the
  company who may rate it (`rateable` from `readRequestUpdate`: its news includes the change to
  Done, the request is still done, ratings are on and `mayRate` holds) with a link for each
  number of stars. Each is the reader's own sign-in link (decision 0036), naming the stars
  (`…/request-link/sign-in?token=…&rate=<1 to 5>#request-rating`, `RATE_PARAM`), which it passes
  on like an entry, also through its confirmation page and the sign-in page
  (`requestPathWithEntry`; anything but 1 to 5 is left out). The page then opens the rating
  dialog by itself with those stars chosen, once (`ActionDialog`'s `openOnArrival`), and takes
  `rate` out of the address (`dropParameter`). Nothing is saved from the email: the reader sends
  the rating from the dialog.
- **Who hears of it:** the staff on the request get an email (`rated`, `tellStaffOfRating`, with
  the stars and the comment as they are when it's sent); nobody at the company is emailed. Webhooks
  hear of it only by choosing `ratings`.

## Assigning

- **Who can be assigned:** the staff who work on requests: Admins, Managers and Support
  (`mayBeAssigned` in `src/lib/requests/rules.ts`, which takes their staff permissions in
  companies). Finance reads requests but works on none, and a company's own people take part as
  the company, so neither can be assigned. A request can have several assignees, or none; they're
  the rows of `request_participant` with the role `assignee`.
- **Who assigns:** any staff member who works on requests assigns a request to any of them,
  themselves included, and removes any of them. On a request's page, the Details have an
  **Assigned to** row with every assignee, one per line with their avatar, and two buttons: **Assign to me**
  (while the viewer isn't one of them) and **Change**, a dialog with a checkbox for each
  staff member who can be assigned, the viewer first and the current assignees ticked.
- **Everyone on the request sees who's assigned,** the company too: by name, without the staff
  label the staff's replies have, since only staff are assigned. A name links to the user's page for the staff only (see
  [Cleaning, limits and names](#cleaning-limits-and-names)).
- **Each person is a change of their own** (`changeAssignees` in
  `src/server/requests/assignees.ts`): someone already on the request isn't added again, someone
  already off it isn't removed again, and what a colleague did meanwhile about anyone else stays.
  The dialog sends who's ticked and who was assigned when it opened, and the action adds and
  removes only what its editor changed, so nothing is refused because the request changed.
- **Whoever is added is checked as they are by then:** their user row is locked with the actor's
  (`FOR SHARE`, in one statement, in ID order) and must be an active account whose staff role works
  on requests, or the change is refused (`errors.requests.notAssignable`). Whoever is removed is
  locked with them, since their entry points at them. So a role change, a deactivation or a
  deletion takes turns with being assigned or taken off (see
  [Lock order](security-measures.md#lock-order)).
- **The history:** every person assigned or removed is an entry (`request_entry.kind` `assignee`):
  "Assigned Sam Support to this request.", "Assigned themselves to this request.", "Removed Sam
  Support from this request.", "Removed themselves from this request." Whether they were assigned or
  removed is the entry's new value (`ASSIGNMENT_CHANGES`); who it's about is `subject_user_id`,
  which is cleared when their account is deleted, so the history then says "a staff member" and
  keeps no ID of a deleted account. The company sees these entries, so they count as the request's
  last activity. Assigning never changes the status.
- **Someone who stops working on requests is taken off theirs** (`unassignFrom`): a staff role
  without request work or none (`setStaffRole`), a deactivation (`deactivate`, which both kinds of
  deactivation use) or a deletion (`deleteUser`, before the account goes). Each request gets an
  entry by nobody in particular, shown as the staff. Reactivating the account doesn't put them back.
- **Finding your own:** the staff's request lists have an **Assignee** filter (Me for those who can
  be assigned, Not assigned, or one staff member: `assignee=me`, `none` or a user ID) and an
  **Assigned to** column with an avatar per person (`PeopleAvatars`), each showing the name on
  hover; the avatars sit in a copy of the row's link that the keyboard and screen readers skip,
  so a click opens the request and screen readers read the names as text, and the staff who can be assigned get an **Assigned to you** tile on the
  dashboard with how many active requests are assigned to them (`countAssignedRequests`), while
  that is more than 0.

## Subscribing

Someone subscribed to a request follows it: a request's assignees and subscribers are who the
[emails about it](#emails) reach. Why it's built this way is in
[decision 0025](decisions/0025-people-on-a-request-one-table-with-roles.md).

- **One table for the people on a request:** `request_participant` has a row per person and role
  (`REQUEST_PARTICIPANT_ROLES`: `assignee` or `subscriber`). Someone can be both. An assignee gets
  updates as an assignee, so a request lists them once, as that.
- **Who can be subscribed:** an active account that can read the request: a staff member (Finance
  too, who read requests without working on them) or someone at the request's company (Watchers
  too, who follow without taking part). An internal request has no company, so only the staff
  (`membershipIn` in `participants.ts` joins no membership for it).
- **Who changes it** (`subscriberScope` in `src/lib/requests/rules.ts`): everyone subscribes and
  unsubscribes themselves (`subscribe` and `unsubscribe` in `src/server/requests/subscribers.ts`).
  The staff who work on requests do so for anyone who can be subscribed, and a company's Admins
  for their colleagues (`changeSubscribers`, each person a change of their own, like assigning). A
  company's Admin can't subscribe a staff member, and a staff member they ask to take off is left
  alone without a word, so they learn nothing about which staff members follow a request.
  `listSubscribable` lists who the actor can subscribe, each by name and by their key in the
  request's company (`mentionKey`, the key a mention uses), and `changeSubscribers` takes those
  keys: no user ID reaches a company's browser. It leaves out the people the request is assigned
  to, who follow it as that.
- **On a request's page,** the Details have a **Subscribers** row under Assigned to, kept small:
  the avatars of the subscribers the reader may see, at most four, then a block that says how
  many more there are ("+3"). Each avatar shows its name on hover, and the row is one button that
  opens everyone's names in a small panel (`Popover`), by name only: nothing labels who is on the
  staff. Under it is **Subscribe** or **Unsubscribe**: one button that stays where it is, so the
  keyboard keeps its place when its text changes. Someone the request is assigned to gets no such
  button. Whoever changes other people's subscriptions also gets **Change** in that row, a dialog
  with a checkbox per person, the subscribers ticked: the people at the company in one group and,
  for the staff, the staff in another. Like the assignees' dialog it saves only what its editor
  changed. A deactivated company's request has neither button.
- **Automatically** (`subscribeAutomatically`, in the transaction of the change): whoever raises a
  request (and, for a request raised for someone, both that person and the staff member), replies
  to it or is mentioned in it is subscribed. Someone who unsubscribes stays
  unsubscribed until they reply or are mentioned again. Editing a text subscribes the people it
  mentions newly, not the ones it mentioned already.
- **Who sees the subscribers** (`getRequest`): the staff see everyone, each on their side. Someone
  at the company sees the subscribers from their own company, by name and without an ID, and
  never which staff members follow along; someone on the staff who is also in the company is a
  colleague to them. Every reader is told whether they're subscribed themselves.
- **Not work on the request:** subscribing leaves no entry in the history and doesn't count as the
  request's last activity. It's still a change like the others: refused in a deactivated company,
  and counted against the limit on changes to requests. A staff member signed in as the user may
  change their subscriptions as the user could (see [Signed in as a user](#signed-in-as-a-user)).
- **Losing access ends it** (`unsubscribeFrom`, in the transaction of the change, after it): being
  removed from the company (`changeMembership`), a change of staff role or leaving the staff
  (`setStaffRole`), and a deactivation (`deactivate`) take the person off the requests they can no
  longer read; a staff role that still reads requests keeps them, and so does a company they're
  in. A deleted account takes its rows with it. A company's deactivation ends nothing: nothing
  happens in its requests meanwhile, and its members get their access back with it.
- **Only who can read the request counts** (`loadSubscribers`): a subscriber is someone who can
  read the request by now. A row left behind when someone loses access at the very moment they're
  subscribed is never shown, and whatever tells subscribers something later must take them from
  there too.
- **The requests there were** got their subscribers from migration `0018_request_participants`:
  whoever raised them, replied to them or was mentioned in them, as far as they still read them.

## Emails

The people on a request, its assignees and subscribers, are told by email what happens to it. Why
it's built this way is in [decision 0031](decisions/0031-emails-about-requests.md); how emails are
written and sent is in [Email](email.md), and the jobs that send them in
[Background jobs](jobs.md#queued-jobs).

- **What is told:** a reply, an internal note (to the staff only), a change of status (also the
  one a reply brings, and done, cancelled and reopened), and being put on the request: assigned to it, mentioned in one of its texts,
  subscribed by someone else, or having it raised for them by a staff member (`raised`, with its
  description; see [Raising a request for someone](#raising-a-request-for-someone)). A new
  request is told to whoever it was raised for, the people its description mentions, the staff who
  chose emails about new requests (`new`, with its description) and, as a confirmation, whoever
  raised it at a company themselves (`received`; [decision 0064](decisions/0064-emails-about-new-requests.md)).
  A duplicate merged into another request is told to its people as that (`merged`, in place of its
  status change; see [Related and merged requests](#related-and-merged-requests)).
  A rating is told to the staff on the request only (`rated`; see [Ratings](#ratings)).
  A changed title, type or priority, an
  edited text (unless the edit adds a mention) and being taken off a request email nobody.
- **Emails about new requests:** a staff member whose role works on requests (`mayBeAssigned`)
  turns them on for themselves on the account's Preferences page (`user.new_request_emails`, off
  by default; `setOwnNewRequestEmails`). Every request someone else raises then emails them: a
  company's, one raised for someone, and an internal one (`tellStaffOfNewRequest`). Someone who
  isn't on the request is told only that, and only while they still choose it and their role works
  on requests (`newsReader`); its footer links to the card with their switch (`#emails`).
- **Who is told** (`src/server/requests/tell-people.ts`, the one place that decides it): a reply and
  a status change go to everyone on the request, its assignees and its subscribers
  (`tellPeopleOnRequest`, from `loadPeopleOn`), except whoever did it. Being put on a request goes
  to the one it's about, unless they did it themselves: a staff member a colleague assigned
  (`tellAssigned`), someone a description or a reply mentions, also when an edit adds the mention
  (`tellMentioned`; a new reply that mentions someone is told to them once, as the mention), and
  someone another person subscribed (`tellSubscribed`). An internal note goes to the staff on the
  request (its assignees and its subscribers who read notes) and the staff it mentions, also
  when an edit adds the mention, never to whoever wrote it and never to anyone at the company
  (`tellStaffOnRequest`, `staffWhoReadNotes`;
  [decision 0032](decisions/0032-internal-notes-email-the-staff.md)). A job per person and piece
  of news (`request-update`) is queued in the
  transaction of the change, so the news exists exactly when the change was saved. Its payload
  holds IDs only.
- **One email per person and request per tick:** the jobs of one person about one request share a
  batch key, so a reply and the status change that came with it, a note beside them, or three
  replies in five minutes, are one email, in the order they happened.
- **What the email shows** is read when it's sent (`readRequestUpdate` in
  `src/server/requests/read-request-update.ts`): the request's title, its
  number as a link, its company (or "Internal", `whereInternal`), who did what, and each reply (and a text that mentions the
  reader) in full, formatted as on the page
  (`EmailMarkdown`; see [Text people write](security-measures.md#text-people-write)), with the
  names and sizes of its files under it (as they are by then: a removed one is left out), never
  the files themselves or a link to one: the request's page downloads them. People are
  named as the request's page names them, their own name or their side's, never by an address or
  an ID, and the people a reply mentions by name. The statuses are worded for the reader
  ("Waiting for your reply" for someone at the company who takes part, "Waiting for the company"
  for the staff). The subject is the number and the title ("AD-142: The printer is broken"), the
  same for every email about the request, so mail apps keep them together. Its link opens the
  request at the first news it tells of that has a place on the page (`RequestUpdate.anchor`:
  that entry, or the description for a mention in it), so the page scrolls there. The reader's
  sign-in link (below) names the entry too (`…/request-link/sign-in?token=…&entry=<ID>#entry-<ID>`)
  and passes it on to the request (`?entry=<ID>`, `requestPathWithEntry`), also through its
  confirmation page, so the page shows that entry whatever the reader's activity filter; the
  browser keeps the anchor through the link's redirect. Replies to the email
  aren't read, and it says so, unless incoming mail is set up: then an email its reader may answer
  gets a reply address of its own (`RequestUpdate.replyAs`, `emailReplyAs`; see
  [Incoming mail](email.md#incoming-mail)), opens with the marker line and says what a reply
  becomes: a reply, or an internal note for an email to the staff that shows one (see Replies by
  email, below). An email that
  tells someone at the company of a solution they may
  answer has Approve and Deny buttons of their own (see [Solutions](#solutions)), made when it's
  sent (`RequestUpdate.answerable`). An email that tells someone at the company their request is
  done, while they may rate it and ratings are on, asks for a rating (`RequestUpdate.rateable`;
  see [Ratings](#ratings)).
- **Replies by email** ([decision 0072](decisions/0072-replies-by-email-act-as-their-person.md)):
  a reply from the account's own address is added as that person, through `replyToRequest` or
  `addNote` like one written on the page, with every check of request work, with the files of the
  mail as the person's uploads (see [Attachments](#attachments)), and shows "by email"
  after its time to every reader (`request_entry.via`, `RequestEntryView.via`; a change made through
  the API is `api` and shows "via the API", on a reply, a note, a status change or logged time,
  [decision 0082](decisions/0082-changes-through-the-api.md), `ViaMark`). It never sets a
  status, sends a solution or answers one (it moves a request that waited for the company back to in
  progress, as any reply from them does). A reply that can't be added is told to the person at
  their account's address, with why (the `reply-notice` email). How a mail is read and cut is in
  [Incoming mail](email.md#incoming-mail).
- **Raised by email** ([decision 0075](decisions/0075-requests-raised-by-email-wait-for-a-click.md)):
  a mail to the support address from the address of someone who may raise requests is held, and
  becomes a request only once they press **Raise the request** on the page that the email sent to
  their account's own address links to (`confirmHeldMail`), raised with `raiseRequest` as them, in
  the type a staff Admin chose as Requests raised by email on Settings › Requests
  (`emailRequestType`). A mail whose subject names a request they may reply to (`AD-1234`) is
  held as a reply to it instead, added with `replyToRequest` as them once they press **Add the
  reply**. How it's held and confirmed is in [Raising by email](email.md#raising-by-email).
- **A request that came by email** shows "by email" after its raised time too (`request.via`,
  `RequestDetail.via`, `ViaMark`; "via the API" for one raised through the API): `raiseRequest` takes the same options as a reply (`via`,
  and `onStored`, which runs in the request's transaction once it and its files are stored), and
  `uploadFiles`, which uploads a held mail's files once its own checks pass.
- **Its links sign the reader in:** the request's number and the button are the reader's own link,
  made as the email is sent (`createRequestLink`), which signs them in and opens the request for
  14 days, without the step-up page ([decision 0036](decisions/0036-sign-in-links-in-request-emails.md);
  see [Links in emails about requests](authentication.md#links-in-emails-about-requests)). In
  Safari it goes through its confirmation page, which continues by itself when nobody is signed
  in there ([decision 0038](decisions/0038-request-links-continue-by-themselves.md)). The
  email says so, and not to forward it.
- **Only who is still on the request is told:** when the email is sent, someone whose account is
  deactivated, who can no longer read the request, or who is no longer on it (unsubscribed,
  unassigned) gets nothing, and their jobs are skipped. The one exception is a staff member told of
  a new request (`new`), who needn't be on it, but still has to choose it and work on requests. News that's no longer true is left out
  too: an assignment that was taken back, a mention an edit removed.
- **Turning them off:** Unsubscribe on a request's page stops that request's emails. **Emails
  about requests** on the account's Preferences page (`user.request_emails`, on by default;
  `setOwnRequestEmails`) stops all of them, also for the requests assigned to someone; it's
  checked when an email is sent, so it also stops what's on its way. The footer says why the
  reader gets the email (the request is assigned to them, or they're subscribed) and links to
  both: Unsubscribe for a subscriber, and the account's card (`/account/preferences#emails`).
- **In the reader's language** (`recipientLocale`), like every email.
- **Nothing meant for the staff reaches a company:** replies, status changes and assignments are
  what everyone on a request sees anyway; a change of priority is never queued. An internal note,
  or a mention in one, is queued for the staff only, and `readRequestUpdate` checks again: it
  builds a note item only for a reader with `requests:view-internal`, so a note queued for anyone
  else by mistake is left out, and an email with nothing left isn't sent.

## Webhooks

The staff's own systems and chat channels can hear of a request too, through webhooks that staff
Admins set up (see [Webhooks](webhooks.md)). Which webhooks hear of what is decided in one place,
`tellWebhooks` (`src/server/requests/tell-webhooks.ts`), queued in the change's transaction like
the emails: a request raised, a reply, an internal note, a status change, an assignment or removal,
a change of title, type or priority, a missed deadline, a change of logged time, a tag put on
or taken off, a custom field filled in, changed or cleared, a link to another request made or removed and a merge, a rating given or changed, for the webhooks that chose it and cover the request's type, whoever made the change.

People's own tools can also read requests, their history and the time on them through the API,
with an access token that reads as its owner (see [API](api.md)): it goes through `listRequests`
and `getRequest`, so it shows what the owner's pages show. A token that may change things raises
requests, replies, changes statuses, answers solutions, adds notes and logs time through the same
services as the pages, marked `via: 'api'` ([decision 0082](decisions/0082-changes-through-the-api.md)).
To answer with one entry of logged time, `getRequest` takes a `timeEntry`, which reads that entry
alone, however many the request has. A page of the API's history asks
`getRequest` for a `window` (every entry the reader may see, oldest first, whatever view they
saved on the page).

## Deleting a request

Why it works this way is in [decision 0099](decisions/0099-permanent-deletion.md). A request, or
an earlier version of one of its texts, that must be gone (a password someone typed and edited
out, or a company's request to have its data deleted) is deleted for good: there is no bin to take
it back from. Deleting a company for good deletes its requests the same way, a few at a time and
without an audit event each ([Deleting a company](companies-and-roles.md#deleting-a-company)).

- **Who:** staff Admins only (`requests:delete`, in a company's requests and in internal ones),
  never while signed in as someone, with their second step from the last 15 minutes
  (`assertMayDeleteForGood`), and at most 60 deletions an hour per person (see
  [Rate limits](security-measures.md#rate-limits)).
- **How:** **Delete request…**, a red button in the footer of Details on the request's page, for
  any status and also for a request of a deactivated company. The dialog asks for the request's
  number, with or without the prefix, and says what stays. Afterwards the requests list opens with
  the toast "Request deleted.". It's gone at once. Nobody is emailed, the webhooks aren't told and
  the API has no way to do it.
- **What goes:** the description, the replies, the internal notes, the history and the versions of
  its texts, the people on it, the mentions, the tags, the values of the custom fields, its links
  (the other request's history then says "a request that's gone"), the merges into it (the
  duplicates stay cancelled and point at nothing), the rows of its attachments, the held email it
  was raised from, and the time entries that were removed with every version of the time.
- **What stays:** the time logged on it, without saying what it was for. The entry loses its
  request and its description and keeps its company, or that it was internal
  (`request_time.deleted_from`, `company_id`), so a company's balance, its usage, its months and
  the hours report don't change; lists and CSV files show "A deleted request" (see
  [Logged time](hours.md#when-a-request-is-deleted)). The webhooks' deliveries stay as the record
  of what was sent, without their request, and the ones still waiting are cancelled. An audit
  event (`request_deleted`, `text_version_deleted`, in the Companies group) says who deleted what
  and when, by the request's number or the task's reference only, never by a title. The number
  isn't used again.
- **The API's kept answers** (`api_idempotency`): an answer kept for a call sent again quotes the
  request it raised, or the time it logged. `forgetKeptAnswers` (`kept-answers.ts`) empties those, for
  a deleted version of a text too, and keeps the key, so the same call is told its answer wasn't kept
  and never raises the request again.
- **Files:** each file is noted in `deleted_file` in the transaction that deletes its row. The
  hourly `attachment-files` job deletes the file and its previews at least 10 minutes later, then
  the row (see [Background jobs](jobs.md)).
- **An earlier version of a text:** see [Editing a text](#editing-a-text). Its text is emptied, not
  its row.
- **Copies of the company's data:** the company's copies (see
  [A copy of a company's data](company-copy.md#deleting-for-good)) are deleted in the same
  transaction, for a request and for an earlier version of a text (`forgetCompanyCopies`, after the
  request is locked and before anything is deleted), since a copy can hold what's going. The company
  can make a new one.
- **What can't be taken back:** emails that were sent, mails in the support mailbox, deliveries a
  webhook already took and the operator's backups still hold what was deleted.
- **A task made from it** keeps the title and description it was given, which the dialog says when
  tasks are linked to the request: change them on the task, and delete the earlier version there.
- **Other reports** (raised and solved, SLAs, ratings) count what there is, so a past month can go
  down. Only the hours stay.
- **In the code:** `deleteRequest` takes the typed number (`errors.deletion.wrongNumber`),
  `assertMayDeleteForGood`, and then a transaction that starts with `assertStillManages` (the
  actor's user row), then locks the request and the duplicates merged into it, in ID order,
  `FOR UPDATE` (see [Lock order](security-measures.md#lock-order)). `deleteRequestTextVersion`
  locks the request `FOR NO KEY UPDATE`, as every change to its texts does. `delete.int.test.ts`
  looks through every table for what was written on the request.

## Numbers

- Requests are numbered in **one series** across Adiutor, internal ones too: 1, 2, 3. The number
  comes from the
  `requests.last_number` setting (`incrementSetting` in `src/server/settings/`), raised inside the
  transaction that stores the request, so a failed attempt uses no number and two requests raised
  at the same moment get consecutive ones.
- Numbers are shown with a **prefix** the staff Admins choose on the Requests tab of Settings (`AD` by default:
  `AD-142`; one to five letters or digits, starting with a letter, saved in capitals;
  the `requests.prefix` setting).
- A request's address has its number as people see it, `/requests/AD-142` (`requestPath`,
  [decision 0085](decisions/0085-the-prefix-in-a-requests-address.md)). The number alone,
  `/requests/142`, which was the address before, redirects there and keeps what the link asks of
  the page (`?entry=`, with its anchor, `?rate=`, `?earlier=`). So do the short links `/r/142` and
  `/r/AD-142`, which have nothing to keep. Only the current prefix counts, in any case (`ad-142`
  redirects too): another prefix, an earlier one included, or anything that isn't a request number
  gives the 404 page (`parseRequestReference`, `findRequestAddress`). A redirect goes there whether
  or not the request exists or the reader may see it, so it reveals nothing: the request's page
  decides that.
- Searching by number ignores the prefix: "AD-142", "ad-142", an older prefix and "142" all find
  request 142. A number finds every request whose number starts with the digits typed ("AD-1"
  finds 1, 10 to 19, 100 and up), so it narrows the list as it's typed, like a title does
  (`requestNumberStartInSearch` in `src/lib/requests/number.ts`). The list keeps its own order.
- Page titles carry the number, never the request's title ("Request AD-142 · Adiutor"): titles end
  up in the browser's history.
- A deleted request's number is never used again (see [Deleting a request](#deleting-a-request)).

## Search

The search box on the list and the board (`?q=`) finds a request by its number, by part of its
title, or by the words of what's written on it that the reader may read
([decision 0080](decisions/0080-search-what-is-written.md)):

- **Where it looks:** the title, the description and the replies, for everyone; the internal
  notes too for readers with `requests:view-internal` (the staff). A company reader is never
  matched by the text of an entry only the staff see (`STAFF_ONLY_ENTRY_KINDS`). Replies that came
  by email are replies like any other. Only the current texts count: the versions an edit kept
  (`request_text_version`) aren't searched. Custom field values and tag names aren't searched
  (the filters cover tags).
- **How it matches:** Postgres full-text search with the `simple` configuration (no stemming, the
  same in every language), each word from its start as people type ("draw" finds "drawer"; a
  word of two characters only whole, so "ok" doesn't find "okay" and stays cheap), and
  every word in one text (the title, the description, or one reply or note). Accents are folded:
  "informacion" finds "información". Words of one character, and anything past the first 8
  words or 200 characters, are left out of the text search (`searchWords`); the title still
  matches the whole search as typed, and a number as in [Numbers](#numbers). A number with a
  prefix or "#" ("AD-142") names a request, so it isn't looked for in the texts; bare digits are,
  as they may be an order number someone wrote.
- **The indexes:** GIN expression indexes on the title, the description and the replies and
  notes (`request_title_search_idx`, `request_description_search_idx`,
  `request_entry_body_search_idx`), all on `searchVector` (`src/db/search.ts`), which folds the
  accents with `normalize()` and takes out stored mentions' markers, so an ID in a marker is
  never a word to find. The queries (`src/server/requests/search.ts`) use the same expression,
  and turn the search into a `tsquery` through it (`searchQuery` in `src/server/search.ts`), so a word is looked for as the index keeps it
  and nothing typed is read as an operator. Replies and notes are looked for among each request's
  own entries (`entriesMatch`, an `exists`), so Postgres chooses by how many requests the other
  conditions leave: for many, it reads their index once; for a few (one company's), only their
  entries, never every company's replies that have the words.
- **Where it was found:** when a request matched outside its title and number, the list and the
  board say where, under the title: "In the description:", "In a reply by Ann Smith:", "In your
  reply:" or, for the staff, "In an internal note by Sam:", then an excerpt of about 140
  characters on the list and 80 on a card, with the words found marked (`SearchFound`). The
  description comes first, else the latest reply or note found. The service builds the excerpt
  from the stored text (`excerptAround` and `plainTextOf` in `src/lib/search.ts`), as
  text: a mention shows as "@", a link its text with its address in brackets (the search looks in
  addresses too), and nothing reaches the page as HTML. Its patterns run in linear time on any
  stored text.

## Text

- Descriptions and replies are **Markdown**: CommonMark with GitHub Flavored Markdown's additions
  (tables, strikethrough, lists of things to do, addresses that link themselves, footnotes), and
  a line break stays a line break. Titles are plain text; they may hold an address, but are never
  linked.
- **Every new text is Markdown, and nobody chooses.** Each text is stored with a format marker
  (`description_format`, `body_format`): `markdown` for every text written since Markdown
  (`WRITTEN_TEXT_FORMAT`, which the services write and the columns default to), `plain` for the
  texts stored before it. A text is never read as a format it wasn't written in.
- **A plain text is shown as it was written:** line breaks are kept, and web addresses (`http://`
  and `https://`) become links, but never one with a user name or password before its host
  (`linkTarget`). A link ends before the punctuation of the sentence around it
  (`splitLinks` in `src/lib/requests/text.ts`): full stops, commas, question and exclamation
  marks, the ellipsis, the full-width marks of Chinese and Japanese, closing quotation marks (”,
  ’, », ›), and a closing bracket the address didn't open itself. Brackets are counted, so
  `(see https://adiutor.dev/wiki/Printer_(office))` links up to `(office)`. An address longer
  than 2,048 characters stays text (`LINKED_ADDRESS_MAX_LENGTH`), and the punctuation is taken
  off in one pass from the end, so the time a text takes grows in proportion to its length,
  whatever it holds.
- Every text is shown through one component (`RequestText` in `src/app/(app)/_requests/`), which
  picks the renderer by the marker. The Markdown one is `MarkdownText` in
  `src/components/ui/markdown/`. It runs on the server only: the browser gets the finished
  elements, never the parser or the highlighter (`src/client-imports.test.ts`).
- **Spaces show as written,** as the editor shows them (`keptSpaces` in `kept-spaces.ts`, a step of
  `markdownTree` after `remarkBreaks` and before `remarkRehype`). A page and an email show a text
  with `white-space: normal`, so a browser drops the spaces a line starts with and shows a run as
  one. The step reads each paragraph, heading and table cell as one stream of words, across bold,
  italics, links and the rest, and turns into no-break spaces every space at a line's start (a
  block's first words, or after a line break) and every space after the first of a run, so a long
  run still wraps at its first space; a tab becomes the spaces up to the next multiple of four
  columns (the editor shows a tab so too, `tab-size: 4`). mdast-util-to-hast trims only spaces and
  tabs after a line break, so the no-break spaces stay, also in emails, which render the same tree,
  and for texts saved before; the stored text stays as written, and no element is added. Code right
  after a line break gets an empty text before it, since that trim also took the spaces it starts
  with (code of only spaces showed an empty box). Code keeps its own spaces through its look
  (`whitespace-break-spaces` on code in a sentence, and `pre-wrap` in an email; a block of code is
  unchanged), so copied code stays exact. The spaces between a task's box and its words are part of
  the box (`- [x]  two`, told from a reference by the text as written from the paragraph's start,
  also when the words go on over more lines), so they don't show; a space written as a reference
  (`- [x] &#x20;two`) does.
- **What the writer typed is shown, never run** (see
  [Text people write](security-measures.md#text-people-write)): HTML stays the text it was typed
  as; only whole `http` and `https` addresses become links (`linkTarget`), which open in a new
  tab; and an image is a link to it, named by its description, and is never loaded. Nothing in a
  link's text links elsewhere, since HTML has no link inside a link (a browser would end the outer
  link where the inner one starts): an image there shows its description, an address between
  angle brackets its text, a footnote's reference its number (with its ID, where the note's link
  back lands) and a mention the name, all as part of the link (`insideLinks` in `tree.ts`, read by
  `MarkdownText` and `EmailMarkdown`). In a link shown as its text, they keep their own links.
  An address written out that starts with `www.` (in capitals or not) links by itself, as GitHub
  Flavored Markdown reads it: `www.adiutor.dev` goes to `http://www.adiutor.dev`, though never
  from inside a word (`wwww.adiutor.dev` and `xhttps://adiutor.dev` stay text). A link's own
  address must be whole, so `[the docs](www.adiutor.dev)` is its text, and `www.sam@adiutor.dev`
  is an email address, which never links.
- **No link has a user name or password before its host**
  ([decision 0065](decisions/0065-links-never-carry-a-user-name.md)):
  `https://adiutor.dev@docs.adiutor.dev` names one host and goes to the other, and
  `www.sam:secret@adiutor.dev`, which GitHub Flavored Markdown links, would hand every reader a
  password. Such an address shows as text, and the Link dialog refuses it with its own message.
  Which host an address is on is still read with the user name (`webAddress`), so one on
  Adiutor's host still counts as a page for the staff below.
- **No links to the staff's pages in a text the company reads.** For the staff a name is a link
  to the user's page, which a browser copies as a whole address with the user's ID in it. A link
  to one of Adiutor's own pages for the staff (`/admin` and under it, on Adiutor's host, however
  the path is spelled: in capitals, percent-encoded, with repeated slashes or backslashes
  (`//admin`, which Next.js redirects to `/admin`), or on the host with a trailing dot;
  `isStaffPage` in `src/lib/requests/text.ts`) is kept out of a description or reply four times
  over; an internal note, and every text of an internal request, which only the staff read, keep
  such links each time:
  - **When it's saved** (`withoutStaffPageLinks` in `src/server/staff-links.ts`, applied
    by `raiseRequest`, `replyToRequest`, `answerSolution` for a denial's reason,
    `editRequestDescription` and `editReply` once the text is cleaned and the rate limit taken,
    and before the request is locked). The text is read as the page reads it (`markdownReader`
    in `tree.ts`), so every link the page would show is found, however it's written (character
    references, a definition in a quotation or a list, brackets in code in its text): a link to
    one becomes its text as it was written, an image of one its description, a link definition
    to one is taken out and a reference to it becomes its text. The text is read again until
    nothing changes, since taking a link out can make a new one of what's around it. Code is
    never touched, and an address written out stays as written. Reading costs time, so a text is
    only read when it may hold such a link (`mayHoldStaffLink`): it names Adiutor's host, or it
    has a link or a link definition (`](` or `]:`) and could name the host another way (a `%`,
    `&` or `\`, a character outside printable ASCII, or a host that's an IP address). It's read
    at most 10 times; a text that would cost too much to read (`MAX_EMPHASIS_RUNS`), that's nested
    too deeply for the reader, or that still changes after the last time keeps only the labels of
    such links by a rule that reads no Markdown (`staffLinksAsLabels` in
    `src/lib/requests/staff-link-labels.ts`, below).
  - **Where it's shown or emailed**, also a text saved before this rule: a link to one shows as
    its text, an image of one as its description, and an address written out isn't a link
    (`textLinkTarget`, used by `MarkdownText` with the app's public URL, by `RequestText` for a
    plain text, and by `EmailMarkdown` with the email's `appUrl`). A text shown as it was written
    (stored as plain text, or too costly to format) shows only the label of a link to one, never
    its address (`staffLinksAsLabels` in `RequestText` and `EmailMarkdown`, on the text as it's
    stored, before the people it mentions are named, so no name can change how its links read).
    `RequestText`, `EditedNote` and `EmailMarkdown` are told when the text is a note or an
    internal request's (`staffOnly`, or no `appUrl`).
  - **In the editor's starting text:** a reader who may not open the staff's pages (without
    `users:view`: everyone at a company, also a staff member signed in as one) gets a
    description or reply to edit without them (`editableText` in `getRequest`, through
    `withoutStaffPageLinksToEdit`), so a link saved before this rule never reaches their
    browser. It's read on every view, so it's read as Markdown twice at most: enough for a text
    with such links to keep its code as it is, while a text still changing the second time (links
    made of links) goes through the rule that reads no Markdown. Saving it unchanged stores it
    without the link; the staff, and anyone editing a note, get the text as it's stored.
  - **While it's written** (see [Writing a text](#writing-a-text)).
- **The rule that reads no Markdown** (`staffLinksAsLabels`) turns `[label](address)` into
  `label` when the address is a staff page, with the address in angle brackets or not and with a
  title or not (`![description](address)` becomes the description), and takes out a link
  definition to one (`[label]: address`, label and all). An address written out stays as it is,
  also in angle brackets (an autolink), and so does one hidden in a character reference, as for
  an address written out: the writer saw it. It matches a link's brackets within its paragraph
  and reads escapes, balanced parentheses and titles as Markdown does, but it can't tell code
  from text: a link in code loses its address too, and so does a staff page's address after a
  `](` whose `[` it can't find (a `]` in code in the label takes it). An address is judged by
  its first 256 characters after the spaces before it (`JUDGED_ADDRESS_LENGTH`), without the tabs
  and line breaks a browser drops; a longer one counts as a staff page when
  it's on Adiutor's host, or its host doesn't end within them. Its time grows in proportion to
  the text's length, whatever the text holds: what it needs is worked out beforehand in a few
  passes, the text is read once, no part is read again more than a few times, and no address
  more than its judged part.
- **Headings** in a text start right below the heading of the card they're in: a text's highest
  heading is an `h3` on a request's page (where cards are `h2`), whether it was written with one
  `#` or three, and the ones below it follow in order. So a text can't break the page's outline or
  skip a level at its start (`highestHeading`).
- **Code:** a block that names its language (three backticks and `ts`, say) is highlighted, under
  the language's name. The languages are highlight.js's common ones plus Dockerfile, nginx,
  PowerShell, Apache, HTTP and properties (`CODE_LANGUAGES`); a language is never guessed, and a
  block in any other language is shown without colours. The colours are the `code-*` tokens (see
  [Design and accessibility](design.md#colours-and-font)). A block of code and a table
  scroll sideways when they're wider than the text, can be reached and scrolled with the
  keyboard, and say what they hold.
- **Copying code:** a block of code has a "Copy code" button next to its language (`CopyButton`),
  before the code in the tab order. It copies the code as it was written, without the line break at
  its end, so a pasted command doesn't run by itself. Above the code it puts a note of where the
  code is from, so it can be traced once it sits in a file: the request's address, then who wrote
  the text and on which day (`TextSource`, in the reader's language, with the name the page shows
  next to the text). The note is a comment in the block's language (`withCodeNote` in
  `code-note.ts`: `#`, `//`, `--`, `;`, `'`, `;;`, `/* */` or `<!-- -->`, also for a language
  written by an alias). A line of the note with a backslash, C's `??/` or an encoding declaration
  (`coding:`) in it is left out, so a name can't leave its comment (see
  [Security measures](security-measures.md#text-people-write)). A note must never break what's
  pasted, so the code is copied alone where a comment can't go or could end up shown: JSON, plain
  text, a block without a language or in one we don't highlight, Markdown, a diff, an HTTP message,
  PHP, and a shell or Python session. Lines that have to stay first (a `#!` line, an XML
  declaration, a doctype, a Dockerfile's directives) keep their place, with the note below them. A
  new language in `CODE_LANGUAGES` gets its choice in `COMMENT_SIGNS`. Selecting code by hand copies
  it without a note, and a block has no button while it's written.
- **A text that would cost too much to format is shown as plain text** (`markdownTree`): one
  nested more than 100 levels deep (`MAX_NESTING`; React renders a level per call, and the
  parser's own walk overflows the stack at a few thousand), or with more than 2,500 runs of `*`
  or `_` (`MAX_EMPHASIS_RUNS`; the parser's time grows with their number squared). A link to one
  of the staff's pages in it shows only its label (`staffLinksAsLabels`, see above).

### Writing a text

A description and a reply are written in a **Markdown field** (`MarkdownField` in
`src/components/ui/markdown/`), which gives the form Markdown under the field's name.

- **It starts as a plain text field,** under the formatting toolbar with its buttons switched off,
  so it works at once and without JavaScript. The page then loads the editor by itself
  (`import()`, about 165 kB gzipped, never with the page's own scripts; an end-to-end test checks
  that), and the editor takes the field's place: what was typed so far is read as Markdown, and
  the cursor stays in the field. If the editor can't load, the plain field stays.
- **The editor shows the text as it will be read,** and Markdown turns into formatting by itself:
  typed (`**bold**`, `# `, `- `, `1. `, `> `, `[ ] `, three backticks and a language), and pasted.
  Text that's inserted in one go without being a paste (dictation) stays as it is.
- **The toolbar** does the same for people who don't type Markdown: bold, italic, strikethrough,
  code, a link (its dialog takes only a whole `http` or `https` address), a heading menu, the
  three kinds of list, nesting and lifting a list item, a quotation and a block of code. A button
  that switches something says whether it's on. After a menu or the dialog, the text has the focus
  again.
- **A block of code** is coloured while it's written, under its language's name, as where it's
  read. The languages are a download of their own (about 40 kB gzipped), fetched the first time a
  text has a block of code. While the cursor is in a block, a menu at the end of the toolbar picks its language; a
  block without one is never coloured.
- **A large view:** the toolbar's last button ("Large view", a toggle that says whether it's on)
  opens the editor in a dialog over the page, named by the field's label: up to 60rem wide and
  nearly as tall as the window, the whole screen on a phone (`Modal`'s `large` size). It's the same
  editor, shown there instead of in the field, so the text, the cursor and what can be undone stay
  as they were, both ways. The button again, Escape, the close button or a click outside brings it
  back, and the text has the focus when the view opens and when it closes, as after the toolbar's
  menus. The field keeps its place and height on the page meanwhile, so nothing moves, and what
  the field says about a text that's too long shows in the view too. It's only for writing: the
  form is sent from the page. The dialog is taken away in the same step as the field takes the
  text back; closed by itself it would let go of the text a step too late.
- **The keyboard:** the toolbar is one stop before the text (arrow keys move between its buttons),
  and Tab and Shift+Tab always leave the text, also in a list or a table, so nobody gets stuck in
  it. A list item nests and lifts with Ctrl or Cmd and `]` or `[`.
- **Mentions:** typing "@" opens a list of the people the text can mention; see
  [Mentions](#mentions).
- **The editor follows the server's rules** (`editor-extensions.ts`): HTML is text, only whole
  `http` and `https` addresses are links, and an image is kept as it was written and shown by its
  description. In a link's text, an image and an address between angle brackets are part of the
  link, as for readers (`withoutLinks`). It's still never trusted: the server cleans, limits and
  renders what it sends like any other text.
- **An address written out links where the server links it,** as it's typed, pasted (also over a
  selection, which then links to it) or read from Markdown: one rule for all of them
  (`autolinkTarget` in `src/lib/requests/text.ts`, the editor's `shouldAutoLink`), so
  `www.adiutor.dev` links to `http://www.adiutor.dev` while it's written, as it will once it's sent.
  A link that's set (the Link dialog, `setLink`) still takes only a whole address, and whatever puts
  a link in the text, the editor takes out a link to anything else in the same step
  (`wholeLinksOnly`). Read from Markdown, an address links only where the server lets it start
  (`autolinksAfter`): a `www.` (in capitals or not) at the start of a text or after a space, a
  punctuation mark or a symbol, so never inside a word (`wwww.adiutor.dev`, `1www.adiutor.dev`), and
  an `http://` or `https://` anywhere but after a letter from a to z (`xhttps://adiutor.dev`). The
  editor's Markdown reader (marked) would link both anywhere, and an edit saved from the editor
  would write the link in; the editor gives it this rule as a reader extension of its own
  (`setUpReader`). Every editor shares one marked, and Tiptap adds its reader extensions (task
  lists, ordered lists, tables) to it again for every editor that's made, so the editor hands Tiptap
  a view of marked that adds each extension once, by its name (`editorMarked` in
  `editor-marked.ts`); left to pile up, they made reading a text slower with every editor. Marked's
  own rule for addresses is off (`url`). The editor reads with parsers of its own, so the server's
  reading counts once a text is sent ([decision 0021](decisions/0021-markdown-for-request-text.md)).
- **A typed or pasted address links as it will for readers:** the editor finds it by the server's
  rules (`serverAddresses` in `editor-address-ends.ts`), not Tiptap's linkify, which knew only
  public top-level domains (`www.intranet` and `www.adiutor.test` weren't linked until the text was
  sent, and `www.intranet/@adiutor.dev` was taken for an email address). As a word is finished with
  a space (`typedAddresses`), in pasted text (the link's paste rule) and pasted over a selection
  (`addressPastedOverSelection`, only a whole address), the text is read as the editor will write it
  (`&`, `<` and `>` as references, so `<https://adiutor.dev/docs>` links without its `>`; a mention
  or a line break ends an address), and an address that links is saved as a link to what was typed.
  The character before an address is read as written too (`markWrittenBetween`): where bold,
  italics, strikethrough, code or a link starts or ends right before it, the server sees the mark
  the editor writes there (`*`, `~`, a backtick, `)`), so `**b**www.intranet` links while it's
  typed, as it will once sent (it was read as `bwww.intranet`, inside a word). One that isn't linked
  yet when the text is sent is a link for readers all the same (below, "Every other address without
  a link"). A test types a few hundred generated sentences, also right after formatting or in it,
  saves them, and finds the server linking what the editor showed. A text that's read is never
  linked by these rules (`readMarkdown`): a text that ended in an image looked like a word typed up
  to a space, and the word before the image was linked where readers get its text.
- **An address written out ends where the server ends it** (`serverAddress` in
  `editor-address-ends.ts`), not by marked's rule: the reader copies micromark's literal autolinks
  (the domain, a path up to whitespace, a trail of punctuation left out, a `)` kept only when the
  address opened one) where micromark lets one start (it looks at the character before as written:
  `;` after a reference, and only a space, a tab or a line ending counts as space), and remark's own
  pass for the rest (after a `.` or a `/`, after a no-break space, or inside a `[` that's still open
  in the plain text before it, where the square brackets in an address only remark's pass links
  count, but for escaped ones, and those in micromark's own don't). Remark's pass reads the text
  with its references and escapes read, so an address spelled with them links where it does
  (`https:&#47;&#47;adiutor.dev`, `www\.adiutor.dev`; `spelledAddress`), and looks no further than
  the piece the server reads as one (`addressTextRun`): up to formatting, a link or an image (found
  in the whole run of text), and up to code, an email address or an address micromark reads, linked
  or not (read ahead past the word, `plainTextLength`, at most 128 characters). An email address is
  read whole, as text, as micromark reads it (`emailAddressEnd`), so no address starts inside it
  (`sam@www.adiutor.dev` linked its `www.adiutor.dev`). A `www.` that ends in its dot (`www.]`, or
  `www.` before a space or a no-break space) links `www` to `http://www`, as micromark's does. A `[`
  still open where formatting starts counts inside it (`withBracketsAround`), as micromark reads the
  brackets of the whole run before its marks: in `[see *http://intranet[]()*` no address takes in
  the link to nothing. The brackets of a run are counted once, however often they're asked about
  (`openBracketDepth`). Micromark reads an address before it pairs marks, so a mark inside one is
  none (`readRun`; a backslash at its end is the address's, so the mark after it isn't escaped, as
  in `~see http://intranet\~~`), but in a link's own text, where micromark reads no address, and
  where an address at the end of formatting ends is read with what comes after the formatting
  (`textAfterRun`). `[www.adiutor.dev]` links as on the server, and `www.!www.adiutor.dev` links
  whole. A domain longer than 255 characters isn't taken as an address, and none is looked for
  further than 4,096 characters, so a long text full of address starts costs no more than marked's
  own reading of it. A test reads 2,000 generated sentences (also in link texts, lists, headings,
  tables, emphasis and after references) in the editor and on the server and finds them linking the
  same addresses. A rare difference left: a hard line break written as a backslash right after an
  address only remark's pass reads (`see:www.adiutor.dev/a\`), which takes the backslash.
- **Character references in a text's words are read as the server reads them** (the reader
  extension `characterReference`, `editor-references.ts`): every HTML named reference
  (`&eacute;` is "é", `&copy;` "©") and numbers by micromark's rule (`&#128;` is "�", where HTML
  reads "€"). Tiptap read only `&lt;`, `&gt;`, `&quot;`, `&amp;` and numbers, and wrote the `&`
  of any other reference back as `&amp;`, so a save turned "café" written `caf&eacute;` into the
  text "caf&eacute;". A reference is written back as its character. One in code or in an address
  written out (in its address and its words) stays as written, as on the server, and one just
  before a `www.` counts as its character (`caf&eacute;www.adiutor.dev` doesn't link). A
  mention's name and an image's description read theirs too; the `@` of a mention's marker counts
  only as it's typed (`[&#64;Sam](mention:…)` is no mention, on the server neither), and a name
  with an `&` is written into a marker with a backslash before it (`writtenMentionMarker`).
- **A line that starts like a block stays text when it's written** (`withLineStartsEscaped` in
  `editor-line-starts.ts`, through the editor's paragraph): Tiptap escapes only ``\ ` * _ [ ] ~``,
  so `\# Heading`, `&num; Heading` or a `# ` left after undoing a heading became a heading once the
  text was saved. On the first line of a paragraph and after each line break, the editor puts a
  backslash before a start Markdown reads as a block (`#` to `######`, `-` or `+`, a number with `.`
  or `)`, each followed by a space or the line's end; a line of only `=`, or of `-` with or without
  spaces between them; a table's delimiter row such as `--- | ---`). A line that starts with spaces
  or a tab gets a reference for the first (`&#x20;`, `&#x9;`): Markdown dropped them (or read four
  at a paragraph's start as code), and a reference is a character of the line, so the spaces after
  it stay, nothing after it starts a block, and a paragraph that starts with spaces right after a
  nested list stays out of that list (marked, and the server, read it as the item's). Readers see
  those spaces, as every space (above, "Spaces show as written"). A table's cell keeps them too (a
  no-break space at either end as `&#xa0;` as well, since marked trims a cell as JavaScript trims,
  `withEdgeSpacesAsReferences`, and its tabs as `&#x9;`, which marked turns into spaces in a list
  item; a stored text's no-break space at a cell's end, or a row of only them, is read the same way,
  by the reader's `table` tokenizer, `withCellEdgeSpacesAsReferences`): the editor writes a table
  itself (`writtenTable` in `editor-tables.ts`), where Tiptap made a cell's runs of spaces one and
  trimmed its ends. A tab in a list item's words, at any depth and in a quote in an item, is written
  `&#x9;` too, for the same reason; at the edge of bold, italics or strikethrough, Tiptap first
  moves it out of them, or they'd show their marks. A no-break space that ends a paragraph is
  written `&#xa0;`, which marked's end of a list leaves alone. Right after an address that's written
  as it is, as one that was typed and isn't linked yet (below, "Every other address without a
  link"), no reference is written (`endsInAddress`), as the address would run on into it: the tab or
  the no-break space stays as it is. The other way round, the no-break spaces the reader gives
  marked as references at the end of an item, a heading or a cell are read apart from the words
  before them, or a backslash there would escape the reference and an address would link it. On
  reading, the spaces and tabs each line of a paragraph starts with are taken off the text as
  written, as the server takes them off: the first line's with its words (`wordsAsRead`), the
  others' with the line break before them (the reader's `br`), so code that runs on over a line's
  end keeps them, as on the server (`` `a⏎  b` `` is "a", three spaces and "b"), without the
  indentation of the item, task or quote it's in. marked kept them everywhere, so the editor showed
  and saved spaces readers never saw. A reference stays. A later line indented as code goes on with
  the paragraph (a quote's or an item's lazy line, `> a⏎     b`; marked added it as code's text,
  `indentedLinesOfWords`); a paste keeps the one to three spaces it starts with, which join the line
  it lands in. Nothing else changes: `#tag`, `5-3` or `C#` stay as they are.
- **A line break is written so the server shows it where the editor does** (`editor-line-starts.ts`
  and `editor-one-line.ts`). A line that line breaks leave empty (two in a row, or one at a
  paragraph's start) is written as a backslash, Markdown's other line break (`One  \n\\\nTwo`): an
  empty line would end the paragraph, so the text split in two once saved. Spaces before a line
  break and line breaks at the end of a paragraph's words are left out (`withLineEndsTrimmed`): the
  server shows none, and Tiptap wrote bold that ended in a space before a line break as
  `**three **`, which the server shows as text. A paragraph of only line breaks keeps them as blank
  lines (below). A heading and a table cell are one line in Markdown: Tiptap wrote a cell's
  line break or second paragraph as `<br>`, which the server shows as text, and a heading's line
  break as a new line, so `## a  \n- x` became a heading and a list. The editor keeps them on one
  line (`OneLineBlocks`; one step for each block, over only the part that changes,
  `replaceChanged`, where a step for each line break or paragraph took seconds for thousands of
  them): Shift+Enter or Ctrl+Enter in a heading or a cell, and Enter in a cell, do
  nothing (the list at "@" has these keys first, so Enter still picks someone, and does nothing when
  nobody matches); a block's shortcut that acts in a cell (`- `, `1. `, `> `, `# `, `[ ] `, three
  backticks, `---`; typed, composed on a phone's keyboard or with Enter) is undone in the same step,
  as Backspace undoes it, so the typed text stays text; a line break that comes in another way
  (pasted, dropped, or a line's end in a pasted block of code) becomes a space where it is, and a
  cell's paragraphs, lists or code join into one paragraph, in the same step, the cursor kept in its
  place on the line (`oneLineBlocks`); and `writeMarkdown` writes every heading and cell on one line
  whatever the editor holds (`withBlocksOnOneLine`). Tests build a few hundred documents with line
  breaks in paragraphs, headings, cells, list items and quotes, write them and find the server
  showing the same blocks and line breaks as the editor (`writing.differential.test.tsx`). Left: a
  heading underlined with `===` over several lines, which the server shows with its line breaks, is
  one line in the editor and once it's saved.
- **Blank space is written so readers see what the editor shows** (`editor-blank-lines.ts`,
  through the editor's paragraph). Markdown collapses blank lines, so an empty paragraph (Enter
  pressed twice) or one of only line breaks, spaces or no-break spaces showed nothing once saved
  (Tiptap wrote the first of a run as nothing, and the second as `&nbsp;`, so a save took one away
  each time). Such a paragraph is written as a no-break space for each line it shows, joined by line
  breaks (`blankLines`: `&nbsp;`, or `&nbsp;  \n&nbsp;` for one line break), in quotes and list
  items too, and between two lists, which it keeps apart by itself; in a table's cell, which is one
  line, it's nothing. It's read back as the same paragraph (`withBlankLinesRead`, and for an item's
  first paragraph `withNoWordsRead`): lines of only a no-break space are empty lines, so nothing
  grows on each save. Blank lines between blocks, at the top and in quotes, list items and tasks,
  which readers never see, are no paragraph in the editor (`withUnwrittenBlanksLeftOut`: Tiptap's
  readers made empty paragraphs of them, which a save would now show). A quote holding nothing (`>`
  alone, or with only blank lines) isn't kept: it's left out when it's read, so a save drops it,
  because the server draws it as an empty element without height, which readers never see. A
  no-break space at the end of a list's last item, or a line of one under it, stays in the item, as on
  the server (below, "A list's spaces"). Lines of only
  no-break spaces at the end of words are read as lines of them, as the server reads them: marked
  read no line break before them (`BREAK_BEFORE_SPACES_LINE`), so an item's words gained one at the
  next save. The paragraph writes such a line as references (`withSpaceLinesAsReferences`): Tiptap
  writes a line of only spaces in a quote as `>`, which ended the quote's paragraph there, so a
  quote with a line of a no-break space changed on each save. Blank paragraphs at the start and the
  end of a text are left out when it's read and written (`withoutBlankEdges`), like the spaces
  around it (the editor keeps an empty one after a table or a list that ends the text); a quote or a
  task without words that's all of a text is written, where Tiptap counted the editor as empty. Code
  of only spaces shows its box, so it isn't blank, and is written as code (Tiptap dropped the
  formatting of a text of only spaces), and code keeps the spaces it starts and ends with, in a
  heading too, which Tiptap wrote outside it (`withSpacesAsCodeHeld`). Shared cases are in `tests/ui/blank-lines.ts`,
  and the writing test generates blank paragraphs everywhere and checks that every document is
  written the same once read back.
- **Writing takes time in step with a text's length,** also for long runs of spaces: the spaces
  around a text and at a line's end are taken off by reading from the ends
  (`withoutSurroundingSpace`, `withoutSpaceAtTheEnd`), and Tiptap's writer, which looks for a
  formatted text's or a cell's spaces with regular expressions that try again from every space of a
  run, gets formatted texts cut after their runs of 100 spaces or more (`withSpaceRunsApart` in
  `editor-space-runs.ts`; a link cut so in bold words stays inside the bold, below,
  `withMarksNested`), and a table is written by the editor's own writer
  (`writtenTable`). A paragraph with 40,000 spaces and tabs in it took 8 seconds. Reading is in step
  too: marked's rule for plain text with every line's end a line break looked for spaces and a
  line's end at every space of a run, so 40,000 spaces took 2.4 seconds; the reader's `inlineText`
  uses marked's rule looking there only where a run starts (`TEXT_WITH_LINE_BREAKS`). Tiptap's reader
  of a table looked for one by splitting all the text left into lines at every block, and its reader
  of tasks did the same, so 3,000 paragraphs took 0.6 seconds to read and 20,000 took half a minute:
  a table is read only where the next two lines start one for the server (`startsWithTable`), and
  never looked for inside a line of words (Tiptap's did, and cut `| a | b⏎| - ` after its first
  character): the reader of a paragraph ends the words where one starts among their lines
  (`tableStartIn`), which marked's rule also did at a row of dashes with other cells than the line
  above it, looking through all the rows below it each time. Tasks are told from the
  lists marked reads (`taskOf`, below). marked looks for a heading's underline from every line of an
  item's words, so thousands of them under nested items took five seconds: where one look finds
  none, the lines it looked at are skipped by the next (`noSetextHeading`). The lines of a list and of
  a quotation are each looked at once to find where it ends, at each depth, and the lazy lines of a
  list nested forty deep are read as one line there (below). Left as it is: the tables' own
  step after every change (prosemirror-tables' `fixTables`) compares the blocks before and after it
  in time with their count squared when one change brings or replaces many (a paste of 5,000 blocks
  over 5,000 others costs 60 milliseconds there, 20,000 almost a second, far past what a text may
  hold); and a pasted table whose cells span is made a grid a cell at a time (`asMarkdownGrid`), 0.3
  seconds for 1,000 rows.
- **A heading underlined is read as the server reads it** (the reader's `lheading`,
  `SETEXT_HEADING` in `editor-extensions.ts`): marked's rule took `#tag` and a line shaped like a
  table's delimiter row for a block that ends the words, so `#tag⏎---` was a paragraph and a rule,
  and ended them at a line indented as code and at a numbered list from another number than 1, which
  can't break into a paragraph, but went on past a rule of `*` or `_` and took a line of only a
  no-break space for a blank one. The editor's rule follows CommonMark; a table that starts among
  the lines is checked apart (`tableStartIn` in `editor-tables.ts`, which splits a row as GFM does:
  `\\|` is a backslash and a cell's end). A lazy line of an item or a quote is never an underline
  (below, "Lazy lines"), so `1. a⏎#tag⏎=` keeps its `=`. A heading is written with
  `#`, and a paragraph's line of only `-` or `=` with a backslash (above), so neither changes on
  saving.
- **Lists and quotations are written and read as the server reads them** (`EditorListItem`,
  `EditorTaskItem` and `EditorOrderedList` in `editor-extensions.ts`, `editor-lists.ts`,
  `editor-list-reading.ts`, `editor-lazy-lines.ts`, `editor-quotes.ts`). Tests read and write the
  shared cases in `tests/ui/lists.ts` and `tests/ui/nested-lists.ts`, and the writing test
  (`writing.differential.test.tsx`) generates lists of every kind, numbered from 1, 9, 10, 99, 100,
  999,999,998 and 999,999,999 and nested, lists of things to do one after the other and after bullet
  lists, quotations holding lists and lists after quotations in items.

  - **An item as it's written.** Its words' later lines (after line breaks) are written indented to
    the item's content (`asItemsFirstParagraph`): two spaces, or the number's width (`10. ` → four),
    as Tiptap already wrote a task's; written without, marked ended the item at any `#`, so `#tag`
    left the list once the text was read again. That's for an item whose content starts at most
    twelve columns in (`DEEPEST_INDENTED_CONTENT`: six bullet lists deep, or four numbered ones, the
    marks of quotations around it counted too). Deeper, the lines go without the indentation, as
    CommonMark's lazy lines, which are more of the words at any indentation (`withDeepLinesLazy`,
    `withLaterLinesLazy`), but for a line that starts with `#`, `>`, `<` or a space, or holds a `|`:
    with it, a text in a list nested forty deep became thirty times as long with a save, past what a
    request's text may hold. An ordinary list keeps the indented form, as the stored text is also
    read as it is: webhooks send it, to receivers that don't all know lazy lines, and the field
    shows it before its editor has loaded. A space at an item's start is written as a reference
    (`&#x20;`), which would otherwise move where its content starts, and a marker on an empty first
    line (an item that starts with a list, a quote or code) has no space after it. A paragraph after
    a rule, a heading or code in an item is written on the next line (`withWordsRightUnder`): with
    an empty line between, `- a⏎  ***⏎  b` came back with the list's items apart.
  - **Where a list starts and an item ends.** The reader reads lists with marked's own rule as
    CommonMark does (`readList`, run before any of marked's own readers; `giveReaderRules`): an item
    may start with an empty line (`LIST_START`; marked read `1. ` with nothing after it as a
    paragraph, so such an item lost its list or its code), it ends only at a heading CommonMark
    reads (`headingStartEndingAnItem`), so a text saved before keeps `#tag` in its item too, and at
    a rule with tabs in it (`breakEndingAnItem`). marked decides only which lines are whose
    (`linesOfList`); each item's blocks are read once, after it, from its text as written
    (`readItems`). A list can't start where it breaks into something open above it unless it isn't
    empty and is a bullet list or numbered from 1, written `1` (`mayNotInterrupt`: `- a⏎  2. b` and
    `- a⏎  01. b` are words, on the server too; a no-break space counts as a word, as in
    CommonMark). That's micromark's `interrupt` (`interrupting`, noted at every place from the
    blocks read before it there, `leavesOpen`): right under words, under a definition, or under code
    indented by four spaces, which stays open across empty lines, unless its one line ended a list
    or a quotation (micromark ends code there with the line, so `> # a⏎    b⏎> 3) c` quotes a list
    from 3); and on the first line of a list or a quotation that starts there (`openedInterrupting`,
    used up at the container's first place): `a⏎- 2. m` is an item with the words "2. m", as are
    `> a⏎> - 2. m` and `    code⏎⏎- 2. m`, and `a⏎> 2. m` a quotation of them, where marked read a
    list from 2. A new item of the list starts on a line of its own, where nothing breaks in
    (`- a⏎- 2. m` holds a list from 2), and an empty item doesn't end a paragraph's words
    (`paragraphRule`: `a⏎1. ` is the words "a" and "1.", where marked made an empty list). An item's
    line is never a table's row of dashes either (`tableRule`: `a⏎- |` is words and a list, where
    marked made a table of them and dropped the mark). A line no block goes on in may start any
    list, so `- a⏎2. b` is a list from 2 after the item on both.
  - **Lazy lines.** A line without an item's indentation or a quotation's `>` goes on in it only as
    more words of the paragraph it ends in (`isLazyLine`), also one in a list or a quotation inside
    it, and never a line that starts a list item (from any number, empty too), a heading, a rule or
    a fence. A list (`listTakesUpTo`) and a quotation (`quotationLines`, the reader's `blockquote`)
    go through their lines once for where they end, and only those lines are read. Each lazy line is
    handed on joined to the line above by a control character no saved text holds
    (`joinedLazyLine`), so it starts nothing at any depth and is read once, and the line ends are
    put back once the blocks are read (`putLazyLinesApart`). marked took every line its own
    paragraph rule let go on, after any block: `> a⏎2. b` and `- a⏎  > b⏎  2. c` put the list in the
    quotation, `> # Title⏎b` and `- > # a⏎b` kept `b`, and an underline or a row of dashes made a
    heading or a table (`- a⏎===`, `> a⏎| x |⏎| - |`); it ended an item at a tag, which is text to
    the server, and at a lazy line under one indented four columns more than the item's content
    (`- a⏎      b⏎c`), which then had every later list read the rest of the text again; and reading
    a quotation's lines again for every block nested in it took minutes for a few thousand lines. A
    block's own lines after lazy ones go on where they were (`> a⏎b⏎> 2. c` is one paragraph,
    `> - a  ⏎b⏎> c` one item). Two kinds of lazy line stay on a line of their own, with a backslash
    before what would start a block there (`asLazyWords`): one after what may be a link's definition
    (`[x]: …`, `definitionsIn`), which would take it for its address, and one above a row of dashes
    of the block's own, which makes it a table's header (`> a⏎| x |⏎> | - |`).
  - **Whether something ends in words** is read from its lines, each once (`wordsAtTheEnd`),
    following the quotations and list items open in it, so a line indented as far as an item is the
    item's (`> - a⏎>⏎>     b⏎c` keeps `c` in `b`). Two lines start a table there only as they do on
    the server (`startsTableWith`, the rule an underlined heading's words go by too): the row of
    dashes has a `|` or a `:` and as many cells as the row above, which isn't indented as code.
    `- a | b⏎  | - |⏎c` is three lines of words.
  - **A list's spaces.** An item's lines are read as written (`itemTextAsWritten`). A no-break space
    is a character, as in CommonMark: marked took a line of one for an empty line, and trimmed it
    off a list's end and read it as a paragraph of its own, so it's hidden from marked
    (`withCharacterSpacesHidden`). A tab counts up to its next stop of four columns where it tells
    what blocks a line is in, and before the fence that ends a block of code, and is kept in words,
    in code and in a table's cells, in items and quotations alike (`withTabsAsSpaces`, and `counted`
    in `wordsAtTheEnd`). A tab left in an item's or a quotation's content, whose stops moved with the
    marks and indentation taken off, counts as four columns in what's inside it, so it never makes a
    line of code the end of its block. A line of only tabs is a blank line, which ends a paragraph
    and a table (marked's rules knew only spaces). marked made every tab
    of an item spaces (four of each on its later lines), so a tab in words or code was saved as
    spaces, and one after a nested item's marker could make code of its words.
  - **An item's blocks.** An item that starts with a heading or a list (`- # a`, an underlined
    heading, `- 1. a`) holds a paragraph without words before it, written with its marker alone
    (`-⏎  # a`), which readers see as the editor does (Tiptap made the heading the item's words and
    dropped the list), and an item's words are read as paragraphs with their formatting
    (`asParagraph`, also a task's; Tiptap read words after a heading, a rule, a quotation or code in
    an item as raw text, which each save escaped again), an image alone too. An item whose words
    start on the line after its marker (`1.⏎   a`) is read without the empty line marked hands over
    first, which Tiptap read as an empty paragraph.
  - **Numbered lists** are read by marked's own list rule (one to nine digits, then `.` or `)`),
    never Tiptap's, which took a number of any length, a letter or a Roman numeral
    (`a. Introduction`) for a list the server shows as text; they're always numbered, as the server
    shows every list (a lettered list pasted from a document is numbered, a pasted `start` kept
    within nine digits), from 0 too; their items are read as a bullet list's are, so a tight item
    keeps its line breaks, and a task's box in one stays its text (marked marks no tasks, and the
    reader marks them in bullet lists only: the editor has no tasks in a numbered list); the typed
    shortcut takes one to nine digits; and Tiptap's own paste of numbered lines is gone (it turned
    them into a list even in a block of code), so they're read as Markdown like any plain text. A
    numbered list that starts at another number than 1 (0 too) is written with a blank line above it
    inside an item (`startsAtOtherNumber`), since it can't start right under the item's words.
  - **Lists one after the other.** A bullet list, a list of things to do or a numbered list right
    after another that shares its marker (bullets and things to do share theirs) is written with the
    other marker, `*` for `-` or `1)` for `1.` (`withListsApart`), or the server read the two as
    one, its numbers running on; a blank paragraph between them is written, and keeps them apart.
    The editor holds a list that mixes tasks and bullets (one list on the server) as one list for
    each run of a kind, each after the first marked `joined` (an attribute set only where Markdown
    is read, a text or Markdown pasted, never shown nor read from HTML, so a list made in the editor
    or pasted as HTML has it off and is written as a list of its own): those are written one under
    the other, as the one tight list they were read from, with its marker.

- **A block of code is read and written as the server reads it** (`editor-code-fences.ts`, through
  the editor's block of code in `editor-code-block.tsx` and the reader's `fences` and `code` in
  `setUpReader`). Shared cases are in `tests/ui/code-blocks.ts`:
  - **Its fences** (`fencedCodeAt`). A fence may be indented by up to three columns (Tiptap's own
    reading dropped such a block, and saving deleted it), and the code loses up to as many columns of
    indentation as its fence has. A block ends only at a fence of the same mark, as long or longer,
    with nothing but spaces and tabs after it: marked also ended it at one followed by other marks of
    a fence (` ```~ `), and not at one followed by a tab. A fence on the last line of a paragraph or
    a table starts an empty block (`FENCE_ON_LAST_LINE`), where marked read more words or another row.
  - **Indented code** loses four columns of indentation, a tab counted up to its stop
    (`indentedCodeAt`): marked took off the spaces before a tab and kept the tab.
  - **Its language** is the info string's first word with its references and escapes read, as the
    server takes it (`codeLanguageOf`): `js {1-3}` is highlighted as `js`, and `c&plus;&plus;` is C++.
    The info string is kept as written in the block's `info` attribute, which isn't shown, and
    written back while it still names the block's language (`writtenInfo`), so nothing after the
    language is lost. A language picked in the toolbar is written with what followed the old one, and
    "No language" drops it. It isn't read from the HTML of a pasted block, but ProseMirror takes the
    attributes of the blocks around a copied part from that HTML as they are, so an info string that
    holds a line break, or that saving would change (it makes other separators of lines line breaks
    and takes out characters that hide text), is never written: nothing in it can end the fence. The
    fence's length is told from the code as saving leaves it too (`asSaved`).
  - **It's written** with a fence one mark longer than the longest run of its marks that starts a
    line of its code, and at least three (`codeFence`), so code holding its own fence (a Markdown
    example) stays one block; with tildes when its info string holds a backtick, which a backtick
    fence can't; and with a space before an info string that starts with the fence's own mark
    (`writtenCodeBlock`).
  - **Left:** the empty lines and spaces at the end of a block that isn't closed, in a list's last
    item, are dropped, and a line indented as code right under a link's definition is read as code,
    where the server shows words.
- **Saving keeps what the editor shows,** also where Markdown has no way of its own to write it
  (`editor-extensions.ts`, `editor-line-starts.ts`, `editor-lists.ts`):
  - **A heading that ends in a `#`** after a space or a tab (`Step #`), or is only `#`, is written
    with a backslash before its last `#` (`## Step \#`, `## \#`; `withHeadingEndAsText`, through the
    editor's heading, `EditorHeading`): the server took it for the heading's closing mark and
    dropped it, and so did the editor once it read the text again. `C#` stays as it is. A heading
    without words is written as its marks (`###`): Tiptap wrote it as nothing, and the next save
    took away the blank lines that left. A heading is written without the spaces around its words
    (`withHeadingWordsTrimmed`; no-break spaces too, which the editor's reader trims), which the
    server doesn't show and the editor dropped once it read the text again.
  - **A task without words** (left empty in the editor, or whose words show nothing: spaces, a line
    break, a no-break space typed alone) is written with a no-break space as its words
    (`- [x] &nbsp;`): with nothing after its box, the server showed the text "[x]". **A list item
    whose first line shows nothing** is written the same way (`- &nbsp;`; `withItemsFirstLine`,
    decided by what's written after the marker, not by the item being empty) in a nested list, where
    an empty item can't start a list, and when the block after its first paragraph wouldn't stay in
    the item after a marker alone: a paragraph or a table, which come after a blank line (an item
    that starts with two empty lines ends there, so the paragraph showed outside the list), and a
    numbered list from another number than 1, which does too. Before a list, a quote, code, a
    heading or a rule the marker stays alone (`1.⏎   - b`, `-⏎  # a`), which both read as the editor
    holds it; inside an item, a list whose first item is written so gets a blank line above it after
    the item's words (`startsWithItemWithoutWords`), as an empty item can't start a list right under
    words, and so does a quotation that starts with such a list or a list from another number
    (`listAtTheStart`), which starts on the quotation's first line. A first paragraph of only line
    breaks keeps its blank lines (`- &nbsp;  \n  &nbsp;`, above). Words that show nothing are read
    back as no words (`withNoWordsRead`, as Tiptap reads a paragraph of only a no-break space), so
    saving again writes the same text. A text of only an empty task is written too.
  - **A box with nothing after it is text,** as on the server. The reader reads every list by
    marked's own rule and decides which items are tasks by the server's (`taskOf` in
    `editor-list-reading.ts`): the item's first words start with a box, then a space or a tab and
    words, or the line's end with words on the next line, which start there. A box on the line after
    the marker is a task's only right after the marker alone and where the item's content starts
    (`-⏎  [x] a`; `- ⏎  [x] a` and `-⏎   [x] a` are text). Tiptap read lists of tasks by indentation
    alone (`parseIndentedBlocks`), so a box in code (`    - [ ] a`, `-     [x] a`) or after a
    no-break space was a task, a task one space in was nested, a line without indentation left the
    task, `- [ ] a⏎  ---` was a task where the server shows a heading, and two lists of tasks with
    different markers were one. A list with a task is handed to the editor's list of tasks
    (`EditorTaskList`), which holds its other items as bullet lists between its tasks: `- [x] ` is a
    bullet list's item whose words are "[x]", written `- \[x\]`, where the editor showed a box that
    a save made real, and `- [x] ⏎- a` stays one list. Among tasks, such an item is a bullet list of
    its own between them (the editor can't mix kinds of item), marked `joined` and written one under
    the other, so the server still shows one list and the tasks keep their boxes.
  - **A rule in a list item** (bullet, numbered or task, also nested) is written `***`: Tiptap wrote
    `---` right under the words before it, which made them a heading and lost the rule.
  - **A table is kept as the grid Markdown writes** (`asMarkdownGrid` in `editor-tables.ts`, run by
    `oneLineBlocks` for each table a change reached past one cell's words): a cell that spans
    columns or rows (pasted from a document or a page) is split into one cell for each place it
    covers, its words in the first and the others empty with its look; a span of 0 or less counts
    as 1, as in a browser, and short rows are filled out; the first row is the header and every
    other row holds plain cells. A Markdown table has none of these: Tiptap wrote a cell over two
    columns with an extra empty column, the rows under one over two rows with their cells moved one
    column to the left, a header cell outside the first row as a plain cell, and a table without
    header cells with an empty header row above it. The table is read once and changed with a step
    for each cell added or changed, from the last to the first, so the cursor keeps its place and a
    long table costs no more than its cells.
  - **No item of a numbered list is written with ten digits** (`writtenItemNumber`): from
    999,999,999 on, each item is written with that number, its later blocks indented to fit. The
    server reads a number of ten digits as words of the item above, and only the first item's
    number says where a list starts, so the numbers readers see run on as in the editor.

  Tests read and write the shared cases in `tests/ui/kept-on-saving.ts` in the editor and on the
  server, compared by what each shows (`tests/ui/shown-shape.ts`), and the writing test generates
  headings that end in a `#`, items and tasks without words, lists from near 999,999,999 and cells
  that span.

- **A link's address is read, checked and written as the server reads and renders it**
  (`editor-link-addresses.ts`), so what the editor checks and keeps is the address the server
  links to, also after it's saved:
  - **Reading.** The address of a link or an image written `[text](address)` is taken as it was
    written (`writtenAddress`, without the spaces, tabs and line breaks around it; a no-break
    space at either end is part of it, as on the server, where marked trimmed it) and its backslash
    escapes and character references read in one go with micromark's own `decodeString`
    (`addressAsRead`): `[x](https://sam&#x40;adiutor.dev/admin/users/1)` is
    the staff's page it stands for, and in a text the company reads it's no link (or image) in the
    editor either. A link defined below the text, whose escapes marked reads itself, has only its
    references read (`withReferencesRead`). An address written out, also between angle brackets,
    keeps them as written, on the server too. A mention's marker counts only as it's stored,
    `[@Name](mention:key)`, as the server matches it (`markerKey`): behind a reference, between
    angle brackets or with a title, it's the text of a link.
  - **Checking.** An address links only when it starts with `http:` or `https:` in small letters
    (the server's sanitizer keeps no other, so `HTTPS://adiutor.dev` is text) and the rule allows
    it both ways the server reads it (`linksBothWays`): as written, as the check when a text is
    saved reads it, and as rendered (`renderedAddress`, micromark's `normalizeUri`), as the page
    reads it. A `\` is `%5C` there, where a browser reads a `/`, so
    `https://evil.com&bsol;@adiutor.dev/admin` is the staff's page; and `/100%`, which the check on
    saving can't read, is taken for one, so the editor shows no link that saving would take away.
    Read that way, a `\` before an `@` leaves a user name before the host, so a link set to
    `http://www.adiutor.dev\@docs.adiutor.dev`, where a browser would stay on `www.adiutor.dev`,
    is no link (no link has a user name, [decision 0065](decisions/0065-links-never-carry-a-user-name.md)).
    An address written out is checked the same two ways. The editor's own link goes to the
    address as rendered too (`WrittenLink`'s `renderHTML`), so `\` in an address's query or a
    line break in it takes a click in the editor where it takes readers (`%5C`, `%0A`), where a
    browser would read a `/` and drop the line break.
  - **Writing.** A link is written back (`markdownAddress`) with `&` as `&amp;`, a backslash
    before `\`, `(`, `)`, `<` and `>`, whitespace as a reference (`&#x20;`, which a table cell and
    marked's trimming keep) and any other control character percent-encoded. Tiptap wrote an
    address as it was: `&#x40;` became an `@`, a `)` or a space ended the link, and a space in a
    table cell split it in two.

  One rare text still reads differently until it's sent: a link defined below the text with a
  backslash inside or just before a reference in its address (`\&amp;`, `&sol\;`), which marked
  hands over without its backslash.

- **A link or an image written with square brackets is found as the server finds it**
  (`readRun` in `editor-bracket-links.ts`, the reader extension `linkInBrackets`, which reads
  every `[` and `![` in place of marked's own link readers), by CommonMark's rules: a `]` closes the
  nearest `[` still open, at any depth (`[a [b [c]]](d)` is a link; marked took one level); a
  backslash, code and an autolink between angle brackets hide the brackets in them, and so does an
  address written out that the server reads where no `[` is open (`https://adiutor.dev/a[b][x]`
  holds the link `[x]`, not `[b][x]`); an address ends at the `)` that balances it, at most 32
  brackets deep, so `[a](https://adiutor.dev/b(c)` is text and its address written out (marked
  linked "a" to `…/b(c`); and a link made inside another link's text wins, so `[a [b](c) d](e)` is
  the text "[a ", the link "b" and the text " d](e)" (marked linked both, and saving lost the inner
  link). An image's description may hold a link. A link's text is read as written (marked took the
  backslash out before a square bracket, so `[a \[b\](c)](d)` held a link). Links defined below
  the text are found by the same rules, kept and compared by their label as the server compares
  them (spaces, tabs and line breaks as one space, none at the ends, letters in any case alike, at
  most 999 characters; a no-break space is a character of its own, which marked took for a space;
  `definitionKey`, through the reader's `def` tokenizer), and so is one at the edge of a
  definition's address or title (marked's rule ended them there, so `[r]:` and a no-break space
  before the address linked, where the server links nothing). An image that refers to a definition
  is saved with the definition's address and title written in (`![a](address "title")`), as the
  editor keeps no definitions: saved as written, it lost its address. A line ending at the end of a
  link's text is a line break, as on the server (`readInLink`), where marked read none at the end
  of what it read, so the second save wrote it otherwise. A footnote's label (`^` and then
  characters with no space, tab, line break or `[`: `[^1]`) is never a link's, so the footnote stays
  text, as the editor writes footnotes (marked linked it to a note that's an address); `[^a b]` is
  an ordinary label, as on the server. A note that marked takes for a definition is still left out
  of the editor, as before, now with the definitions right under it, which the server reads into
  the note. Only a definition the server takes defines a link
  (`definitionResource`): one CommonMark refuses (`[r]: (`, `[r]: a "b" c`), which marked takes,
  starts a paragraph on the server, so it and the definitions right under it define nothing. Counted
  as one, it turned `[[r]](https://adiutor.dev).evil.dev` into the address of another site. Such
  lines are still left out of the editor, as before. The run of text is read once, at its first
  `[`, however many it holds.
  - **Italics, bold and strikethrough are what the server makes of their marks** (`formattingIn` in
    `editor-emphasis.ts`, through the reader's `emStrong` and `del`), not what marked's own rules
    do: the marks of a whole run of text are paired once, as micromark pairs them. Each run of marks
    that may close, by the characters around it, closes the nearest one before it that CommonMark's
    rule of three lets it, by what's left of both, and what's between them that isn't paired is
    text; marks of emphasis and of strikethrough never cross, and those met first win. So `a*b** c`
    stays text (marked made `*b*` italics), `*a **b*c` is italics around `a **b` (marked counted
    `**` as one to close first), and `*a****d**` is an italic "a" and a bold "d". Links, images,
    code, escapes and addresses are read before marks, as in CommonMark (`readRun`), so the marks in
    them are hidden first (`withMarksHidden`): `*[a [b] c*](https://adiutor.dev/x)` is a `*` and a
    link, and the backtick in ``http://intranet/`a`` starts no code. Marked reads `~` and backticks
    in one go with each other, so its text is cut between them (code in ``~~`c` ``). A test pairs a
    few thousand generated texts full of marks and finds the server's formatting in each. A
    paragraph with more than 2,500 runs of marks, more than the server formats, is read by marked's
    own rules, and formatting more than 100 levels deep, which the server shows as plain text too,
    as text: each level calls the reader again, so a thousand would overflow the stack.
  - **An image's description shows what readers see** (`shownText`): its words without
    formatting, code by its code, a link by its text, an image inside by its own description
    (`![a *b* [c](d)](e)` is "a b c"), where marked handed it over as written. A description over
    1,000 characters shows its text as written, its references read, so images inside images cost
    no more than the text's length.
  - **An image in a link's text, in bold, in italics or struck through stays in it,** shown inside
    it and saved inside it (`withMarkOnInline`, through the link, `EditorBold`, `EditorItalic` and
    `EditorStrike`; `withImagesHeld`, through `writeMarkdown`): Tiptap marks only words, and writes
    an image after closing every mark around it, so `[a ![b](c) d](e)` was saved as two links on
    either side of the image, and `**a ![b](c) d**` with the image outside the bold. An image whose
    description holds a link of its own, which would leave the link around it text on the server, is
    saved beside the link, as one in code; so is any in a text that holds the editor's own mark for
    a held image (a character for private use) anywhere, its addresses and names too. In a table's
    cell, a `|` in a held image is escaped (`withPipesEscaped`), as in the cell's words. A held
    image is joined to the words next to it with the same marks (`withTextJoined`): Tiptap nests the
    marks it opens by the next piece of text only, so `*[![b](c) d](e) f*` was saved with the
    italics inside the link, where the server shows their `*`. Emphasis inside emphasis is one mark
    of italics, so the words keep together (`withMarkOnInline`). A mention in bold, in italics or
    struck through is read and saved inside it the same way: bold words that ended in one were saved
    with a `**` readers saw. A mention in a link's text is saved beside the link, as a mention is
    written as a link too.
  - **Formatting that overlaps is saved nested** (`withMarksNested` in `editor-mark-nesting.ts`,
    through `writeMarkdown`). In the editor "one two" can be bold and "two three" in italics; in
    Markdown one can only stand inside the other, and Tiptap wrote the rest as HTML tags, which
    readers saw (`**one *two*** <em>three</em>`). Now a mark that ends closes the ones opened inside
    it, and those that go on open again after it: `**one *two*** *three*`. Marks that open together
    nest by how many pieces of text they last, the shortest inside: `~~[*em* b](c) d~~` was saved as
    `[~~*em* b](c) d~~`. Code is always innermost, so formatting around it is written outside it
    (Tiptap wrote ``*`b`*`` as `` `*b*` ``), and code next to bold code is a piece of its own, with
    the backticks its own text needs. A line break closes every mark, the last opened first, and the
    words after it open them again (bold struck words were saved as `**~~one**~~` before one). A
    space at the edge of formatting is written outside it, and no mark opens before one. Tiptap
    still writes the text, with the marks in the order they come in (`serializedAsNested`), and its
    HTML tags are off (`EditorBold`, `EditorItalic`).
  - **Where the server would show a mark's characters, the letter next to it is saved as a character
    reference** (`letterReferences`): `**Price:**50` shows its asterisks, because formatting can't
    end after punctuation with a letter or digit right after it, nor start before punctuation with
    one right before it. Saved as `**Price:**&#x35;0`, it shows **Price:** and 50, as the server
    counts a reference as punctuation there. The rule is the one the reader follows (`runSides` in
    `editor-emphasis.ts`), and only a letter that needs it is saved so. A character of an address
    written out never is, as it would change or break the address's link: an address right after
    such formatting is saved as a link (`**See:**[https://adiutor.dev](https://adiutor.dev)`,
    `typedAddressesIn`), and formatting may still show its marks only where words are glued to an
    address that stays text. Characters nobody can see are left out before any of this
    (`withoutHiddenText`), as they are once the text is saved: a reference would keep one, and what
    stands next to a mark would be another character after saving. Tests compare the formatting
    and the link of every character, in the editor, for readers and read back, for every combination
    of bold, italics and strikethrough over three pieces of text and for generated texts with links,
    code, line breaks and mentions (`formatting.differential.test.tsx`).
  - **An address between angle brackets in a link's text is part of that link**
    (`[a <https://adiutor.dev> b](c)`, `withoutLinks`): readers get no link inside a link, so the
    editor reads one link, and saves the address as text in it (`[a https://adiutor.dev b](c)`),
    which readers get the same. In a link that doesn't link, the address keeps its own link, as for
    readers. It used to be split into three links, after the link inside a link readers got.
  - **An address stays text once saved only where it was meant to be text**
    (`editor-text-addresses.ts`): one in a text that was read, where the server shows it as text
    (`[see http://intranet`, `withTextAddressesNoted`), and one whose link was taken off in the
    editor, with **Remove link** or by undoing the link it got as it was typed (`linksTakenOff`).
    Both are noted in the document with a mark that shows nothing (`TextAddress`), so undoing,
    redoing, deleting and undoing that, splitting and joining carry the note along. It holds the
    address, and counts only while that is there unchanged: once it's edited, or something typed
    after it goes on with it, it counts as typed, until that's undone. A space after it doesn't link
    it again. The note isn't saved or copied: an address that stays text is saved so that it's read
    as text again (below). Making the address code, or its paragraph a block of code, takes the note
    off.
  - **Every other address without a link was typed, and readers get its link** (`typedAddressesIn`):
    one that ends the text, or has a full stop after it, isn't linked yet while it's written
    (`typedAddresses` waits for a space), and neither is a sentence put in at once (dictation,
    autofill). It's read by the same rules as with a space after it and saved as it is
    (`See https://adiutor.dev/docs`), or as a link where its word holds a character the writer
    writes otherwise, or goes on in other formatting or code: `https://adiutor.dev/a_b` written out
    would link to an address with a backslash in it. A test types a few hundred generated sentences
    up to their last character, and puts them in at once, and finds readers' links the same as with
    a space after them, and as in the same words written plainly.
  - **How an address is kept as text** (`withAddresses`, through `writeMarkdown`, by
    `addressesKeptAsText` in `editor-address-ends.ts`): Tiptap escapes the square brackets around
    one, which let micromark read it (`[see http://intranet` was saved as `\[see http://intranet`, a
    link), and a backslash it writes inside one of micromark's addresses shows as written
    (`![www.](()` gained a `\`). One micromark would read once the text is written is saved with a
    backslash before the `.` of its `www.` or the `:` of its scheme (`http\://intranet`); one
    remark's pass would link, such as an address whose link was taken off, as the text of a link to
    nothing (`[www.adiutor.dev]()`, after a `!` escaped), which the server shows as text, and so is
    what that pass would find in front of an email address (`[www]()."sam@adiutor.dev`). What the
    server would link only as it's written, not as it was typed (`www.a_b.c`, as `www.a\_b.c`), is
    kept as text the same way. Nothing inside an email address changes, and remark's pass goes on
    after an address it found, so a long word full of address starts costs no more than its length.
    Not in code or a link's text, where the server links no address. An address is weighed as it
    will be written: without the spaces around a heading's words, which aren't written
    (`headingWordsSpan`), and those at the edge of formatting, which Tiptap writes outside it
    (`weighedTexts`), as a no-break space right beside an address can decide whether the server
    links it.

  Shared cases are in `tests/ui/link-reading.ts`. Left: formatting whose marks CommonMark can't open
  or close where Tiptap writes them, next to punctuation (`a*![b](c)*`, `a@adiutor.dev*)*`), which
  the server shows with its marks, and so does the editor once the text is read again; and a line
  ending that is the whole text of a link to nothing, saved as a soft line break once and as a hard
  one after (both show as a line break).

- **Pasting with formatting** (copied from the editor, or from a text where it's read) keeps the
  formatting, by the same rules: a pasted link stays one only for a whole `http` or `https`
  address, and nothing pasted loads. Mentions and images stay what they are, because their
  elements carry what the editor reads them back from: a mention its person's key
  (`data-mention-key`, see [Mentions](#mentions)), an image in the editor the Markdown it was
  written as (`data-markdown`, taken only when it reads as one image). A mention's element is
  never a link, also where it links to the person's page. A browser copies each element with the
  styles it was shown in, and the editor reads a weight as bold, so what an element looks like by
  itself is dropped first (`withoutOwnLooks`): the styles of a mention or an image (a mention
  doesn't come in bold), the weight of a heading or a table's header cell, and a block of code's
  caption and Copy button (its figure carries `data-code-figure`), so it pastes as its code alone.
  Bold someone gave the text stays bold, also as a weight (as Google Docs copies it).
- **Links to the staff's pages:** in the field for a description or reply, a link to one of the
  staff's pages is its text however it comes in: pasted with its formatting (an entry's author,
  a row of the list of users) or as Markdown, typed, or pasted over a selection, and the link
  dialog refuses one and says why. An image of one is its description, as when the text is
  saved. The page's own address is the one checked, as a browser copies a link from it. The
  note's field keeps such links (`MarkdownField`'s `staffOnly`), and so does every field of an
  internal request.
- **What the editor doesn't have:** footnotes (one typed in it is sent as plain text) and a way to
  build a table from scratch (a pasted Markdown table stays a table, with cells to edit).
- **Its size:** a reply's field starts eight lines high and a description's fourteen. It grows
  with its text, and its bottom edge can be dragged to make it taller, as a plain text field's
  can.
- **A text that isn't sent yet stays** while its page is kept alive: the field keeps the Markdown
  and the editor starts from it again. The field is empty after a text was sent, and keeps the
  text after a refused submit. Filling the editor is never a step to undo.

### Editing a text

Why it works this way is in [decision 0024](decisions/0024-edit-replies-and-descriptions.md).

- **Who edits what:** a reply only by the person who wrote it; the description by the staff who
  work on requests and by anyone at the company who takes part (an Admin or Client, not a
  Watcher). The title stays the staff's (**Edit** in Details). Only while the request is open: a done or
  cancelled request's texts stay as they are (`mayEditDescription`, `mayEditReply` in
  `src/lib/requests/rules.ts`).
- **On the page:** a pencil button next to a text its reader may edit ("Edit description", "Edit
  reply") swaps the text for the Markdown field holding it (`EditableText`), with Save and Cancel.
  Both put the text back and focus on the button again; a refused save keeps the field open with
  what was typed. The field starts from the text with its mentions as ones that are being written
  (`editableText` in `src/server/requests/edits.ts`), so they're kept, and stored afresh on save.
- **"Edited":** an edited text says so after its time, with when on hover
  (`request.description_edited_at`, `request_entry.edited_at`). For the staff it's a button that
  opens **Earlier versions**: the texts the edits replaced, newest first, with who changed it and
  when (`request_text_version`, given to readers with `requests:view-internal` only; their
  mentions are plain "@Name" text). Nobody at the company sees them. Every version is kept, but
  a page loads at most the 20 newest of a text (`SHOWN_TEXT_VERSIONS` in
  `src/server/requests/detail-texts.ts`) and says how many older ones there are besides; everyone
  else's page loads only each text's newest, for who made the last edit. So someone who edits
  their own text again and again can't make the page read or render all of it.
- **No edit is lost:** the editor sends how many times the text was edited when they started; an
  edit made meanwhile is refused (`errors.requests.textChanged`) and the page shows the text as it
  is. An unchanged text saves nothing. The page reads each text's count in the same statement as
  the text (`editCountOf` in `src/server/requests/detail-texts.ts`), so an edit saved while the
  page is read never pairs the text from before it with the count from after it. The open editor
  keeps the count it opened with while a refusal refreshes the page behind it: saving again is
  refused again, until the editor is opened again from the text as it is now.
- **Files:** while people can attach files, the editor can add files to the text too (see
  [Attachments](#attachments)), up to the 10 a text may have. The version check comes first, then
  the files are claimed, then the text is saved; an edit that only adds files keeps no version
  and doesn't mark the text edited, and the toast says how many were added.
- **Deleting an earlier version:** staff Admins (`requests:delete`) see **Delete** beside each
  version in Earlier versions, for one that held something that shouldn't be kept, such as a
  password. Its text is emptied and `deleted_at` is set; the dialog then says "This version was
  deleted." The row stays, with who changed the text and when, since how many versions a text has
  is what the check above counts. An audit event (`text_version_deleted`) says who did it, by the
  request's number. It works at any status and at a deactivated company, and it doesn't touch the
  text as it is now: edit that first, then delete the version that held it. Only the 20 newest
  versions are shown, so an older one can't be deleted from the page. See
  [Deleting a request](#deleting-a-request) for the rules that go with it.
- **Not activity:** an edit doesn't move the request's last activity, and it adds nothing to the
  conversation.
- **In the code:** `editRequestDescription` and `editReply`, through `changeRequest` like every
  change: refused for a deactivated company, past the rate limit of request changes, and for a
  closed request (`errors.requests.closedNoEdit`). An edit a staff member makes while signed in
  as the editor says so (see [Signed in as a user](#signed-in-as-a-user)). Deleting a version is
  `deleteRequestTextVersion` in `delete-version.ts` (see [Deleting a request](#deleting-a-request)).

### Internal notes

What the staff write for each other on a request: a cause they suspect, a hand-over, a reminder.
Why it's built this way is in [decision 0026](decisions/0026-internal-notes-as-a-kind-of-entry.md).

- **A note is an entry of its own kind** (`note`), in the conversation with the replies. Only
  readers with `requests:view-internal` get it: `getRequest` leaves out every kind in
  `STAFF_ONLY_ENTRY_KINDS` (`src/lib/requests/values.ts`: a change of priority, a note and a
  change of logged time, see [Logged time](hours.md)) for
  anyone else, from the entries, from the count of earlier ones, and from the mentions and
  versions it loads. So nobody at the company learns that a note exists.
- **Who writes them:** the staff who work on requests (`mayWriteNote`, `requests:manage`), with
  `addNote` (`src/server/requests/notes.ts`), also on a done or cancelled request. Finance reads
  them. A note counts towards the same limit as replies.
- **Nothing changes for the company:** a note doesn't change the status, isn't the staff's first
  response, and doesn't move the request's last activity, which company users see and the lists
  sort by.
- **Mentions:** a note can mention anyone a reply can. Someone at the company it mentions never
  sees it, isn't emailed about it, and isn't subscribed by it.
- **Emails:** a note is emailed in full to the staff on the request and the staff it mentions,
  marked as an internal note, and never to anyone at the company (see [Emails](#emails)).
- **Editing:** like a reply, by its author while the request is open and while they still work on
  requests (`mayEditNote`), through `editReply`, with its earlier versions kept.
- **Links:** a note may link to the staff's pages (a user's, a company's), written, edited, shown
  and emailed, which a reply keeps as its text (see [Text](#text)).
- **On the page:** for the staff who work on requests, the reply form has two tabs, Reply and
  Internal note (`WriteTabs`, on the `Tabs` component), each with its own form and draft. The
  note's form sits on the amber surface (`warning-soft`) and says only the staff see it. In the
  conversation a note reads like a reply, on the amber surface, with an "Internal note" badge and
  a lock.

### Saved replies

Texts the staff keep to put into a reply or an internal note with one choice. Why it's built this
way is in [decision 0074](decisions/0074-saved-replies.md).

- **Two kinds, one table:** a `saved_reply` row with an owner is that staff member's own; one
  without is shared. Own replies are kept on their account's Preferences tab, shared ones on the
  Requests tab of Settings (`staff:manage`). Only the staff who work on requests
  (`mayUseSavedReplies`, `requests:manage`) keep and use them, and nobody while signed in as
  someone: a person's own replies are read by them alone.
- **The Saved replies button** above a request's reply and note fields opens a list of their own
  replies, then the shared ones, searched by title and text. A choice is put in at the cursor
  (`insertMarkdown`), as one step that can be undone, and the text keeps the focus. **Save as a
  reply** keeps the text being written as one of their own, which stays in the field.
- **Placeholders:** `{{requester}}` (whoever raised the request, for one raised for someone that
  person), `{{me}}` (the reader) and `{{number}}` (the request's number), filled in on the server
  by `listSavedRepliesFor` as literal Markdown. The field for a reply's text has an **Insert
  placeholder** menu; a word in braces that isn't a placeholder stays as written, with a warning.
- **Stored like a text, without what points elsewhere:** cleaned like a request's text, with a
  mention turned into its plain text and no attachments. Using one sends nothing of its own, and
  changing or removing one never changes a text it went into.
- **Limits:** 200 replies per person and 500 shared; changes take a rate limit
  (`savedReplyChangesPerUser`). Changes to shared replies are in the audit log, a person's own
  aren't.

### Mentions

A description, a reply or a note can mention people. Why it's built this way is in
[decision 0023](decisions/0023-mentions-as-markers-to-rows.md).

- **A mention is a marker that looks like a link** (`src/lib/requests/mentions.ts`). While a text
  is written it's `[@Sam](mention:KEY)`: the person's name, and a key of 22 characters that
  stands for them. Once the text is stored it's `[@](mention:ID)`, where the ID is the mention's
  row in `request_mention` (the request, the reply or `null` for the description, the person, and
  the side they were on). The stored text holds no name and no user ID.
- **The key** (`mentionKey`) is a keyed hash of the person and the company, made from the
  current auth secret through a secret of its own (`derivedSecret`; see
  [Rotating the auth secret](https://docs.adiutor.dev/self-hosting/secrets-and-incidents/#rotating-the-auth-secret) in the guide). It's the same every time, means nothing in
  another company, and can't be turned back into a person: when a text is sent, the server makes
  the keys of the people who may be mentioned again and compares. So no user ID reaches someone
  at a company.
- **Who may be mentioned** (`listMentionable`, for whoever may write there:
  `requests:contribute`): the staff can mention everyone at the request's company and every staff
  member who reads requests; someone at the company can mention their colleagues, and the staff
  members whose names the request already shows them (who raised it or raised it for someone,
  replied, changed it, is or was assigned; not who only changed the priority or wrote an internal note, which they don't
  see). For a request that isn't
  raised yet, someone at the company gets their colleagues only. Never the writer themselves, a
  deactivated account, or someone without a name to show; someone on the staff who is also in the
  company is listed once. The list gives a key, a name and whether they're staff, by name.
- **Storing** (`storeMentions`, in the transaction of `raiseRequest`, `replyToRequest`,
  `answerSolution`, `addNote`, `editRequestDescription` and `editReply`, right after the text's row): the markers of people the writer may mention there become rows, one per
  person however often the text names them, and the text's markers are pointed at them. The
  change finds them first (`mentionedInText`) and locks them with the writer before the request,
  and only those it locked count, as they're found again then
  ([Lock order](security-measures.md#lock-order)). At most
  20 people per text (`MAX_MENTIONS_PER_TEXT`). Every other marker stays as it was typed (another
  company's key, a key nobody has, a marker typed with a row's ID): nothing is refused.
- **Reading** (`getRequest`): each text comes with the people it mentions, by the ID its markers
  name, as the reader may see them (`requestPerson`: a name, their side, whether it's the reader,
  and an ID for the staff only). A reader who may write in the request (`requests:contribute`,
  and not in a deactivated company) also gets each person's key (`MentionedPerson.key`), so a
  mention they copy into a text stays one ([decision 0035](decisions/0035-mention-keys-on-posted-texts.md));
  nobody gets one for someone without an account or a name to show. A text gets its own mentions
  only, so a marker with another text's row names nobody. Someone whose account is gone stays
  mentioned, by their side.
- **Showing** (`RequestText`, which hands `MarkdownText` its `mentions`): a mention is the
  person's name after an "@", as the page names them (their own name, or their side's), with a
  line around it and in a heavier weight, so it's set apart by more than a colour, also in
  forced-colours mode. A mention of the reader has the line and the name in the colour of
  highlights. For the staff the name links to the user's page; a side's name never does. For a
  reader who got the key, the mention's element carries it (`data-mention-key`). The
  marker reaches the link's element through the allow-list's `mention` scheme, and that element
  shows the person, or, for a marker that isn't one of the text's, the link's text: it never
  links to such an address. A text shown as it was written, because formatting it would cost too
  much, names the people too (`nameStoredMentions`).
- **Writing** (`MarkdownField`'s `mentions`, a function that gives the people; the request forms
  pass one that calls `mentionChoicesAction`, a server action that only reads): typing "@" at the
  start of a line or after a space opens a list of people at the cursor, so an email address
  opens nothing, and neither does an "@" in code. The people are asked for the first time the list
  opens, and again only when the form's company changes. What's typed after the "@" narrows the
  list, without regard for case or accents and with spaces, to at most eight people: names that
  start with it first. Once what's typed has a space and is nobody's name, the list closes by
  itself ("meet @ 5 pm"); one word that's nobody's name says "Nobody by that name". The arrow
  keys move through the list, around at the ends, Enter or a click mentions the person, and
  Escape or a click elsewhere closes it and leaves what was typed as text. Tab leaves the text, as
  always, and the list closes.
- **The list never has the focus** (`editor-mentions.tsx`): it stays in the text, which says it
  has a list (`aria-haspopup`) and points at the option the keys are on
  (`aria-activedescendant`). The list is a Radix popover placed at the cursor, without a dialog's
  role, and a layer of its own: in the editor's large view, Escape closes the list first and the
  view second.
- **In the text being written** a mention is one piece (`WrittenMention` in
  `editor-extensions.ts`): the name after an "@", looking as it will where the text is read,
  deleted as a whole. Its Markdown is the marker with the person's key, so a text the page kept
  still shows its mentions, and a marker of any other shape is the text of its link, as where a
  text is read. A staff member is listed with the staff's name as their label.
- **Pasted** (copied from the editor, or from a text where it's read by someone who may write), a
  mention stays one: the editor reads it back from its element's key (`data-mention-key`) and the
  name after its "@". Without a key of the right shape it's that text, and never a link, also
  where it linked to the person's page. Whether the writer may mention them is checked when the
  text is sent, as for one picked from the list.

### Cleaning, limits and names

- Text is cleaned before it's stored (`cleanMultilineText`): line endings become `\n`, and hidden
  and control characters are dropped rather than refused. A title has at most 150 characters, a
  description or reply 10,000 (`src/lib/input-rules.ts`).
- People appear **by name only**, never by email address: Clients and Watchers can't see who else
  is in their company, beyond the names in its requests and, for whoever may write, in the list
  of who can be mentioned (see [Mentions](#mentions)). Company users see a staff member's own name with a label that carries the
  name users know the staff by. Someone without a name (or with an old one that has nothing to
  see in it, `visibleName`), or whose account is gone, is shown as their side.
- **Avatars show people's pictures:** a person's avatar shows the picture they chose from a connected
  GitHub or Google account, or their initials (`RequestPerson.picture`, loaded for the whole page with
  `loadPictures`; see [decision 0051](decisions/0051-profile-pictures-each-choice-for-its-owner.md)). Everyone
  who reads their name gets it; the picture's address says nothing more about who they are.
- **For the staff, a name links to the user's page.** The services give a person's ID only to
  readers who may open that page (`users:view`, which every staff role has; `RequestPerson.userId`
  from `requestPerson`), so it never reaches a company user's browser. A side's name is never a
  link.

## Attachments

Files attached to a request's texts: its description, its replies and its internal notes. Why
they're built this way is in [decision 0044](decisions/0044-attachments.md); where they're kept is
in [File storage](https://docs.adiutor.dev/self-hosting/file-storage/) in the guide. A task's
texts take files the same way, in the same table, with the project deciding who reads them
([Files on a task](projects.md#files-on-a-task),
[decision 0089](decisions/0089-task-files-share-the-attachments-table.md)): what follows holds for
them too, but for who reads, attaches and removes.

- **A file belongs to a text** (`request_attachment`, with the request and the reply or note, or
  none for the description), so it's read by whoever reads that text: a note's files only by the
  staff who read notes, never by anyone at the company (`getRequest` gives each text its own files,
  filtered like its mentions; `loadAttachment` checks the same for a download).
- **Every file on a request** (`getRequest`'s `files`, `requestFiles` in `detail-files.ts`): the
  files the reader may open, in one list, wherever their text is, also on a reply further back than
  the page shows or in a group the reader hides. The description's come first, then each reply's
  and note's in the order the reader reads the conversation, each text's oldest first. Each names
  the reply or note it was sent with, by the text's author and when it was written (where it was
  sent, not who uploaded it). Removed files are left out, and a note's files are only for readers
  with `requests:view-internal`, filtered by the same query as the texts' files and checked again.
- **Attaching** (`AttachmentPicker` in `src/app/(app)/_attachments/`), while "People can attach
  files" is on in Settings and a storage is chosen (`attachmentsOn`): the forms that raise a
  request, reply and write a note, and a text's editor (see [Editing a text](#editing-a-text)),
  have an "Attach files" button, take files dropped on the form,
  and take files or a screenshot pasted into it (a paste that also holds text, such as a copy from
  a document, stays a paste of the text). The browser checks each file's kind, its size and how
  many (at most `MAX_ATTACHMENTS_PER_TEXT`, 10, per text), uploads it, three at a time (`UPLOADS_AT_ONCE`; the rest say they're waiting), with its progress
  shown (`upload-attachment.ts`, to `POST /api/attachments`), and the form sends its ID as an
  `attachment` field; the file never rides along with the form. While a file uploads, the send
  buttons wait, still focusable, and say why. A text still needs its words: files don't replace
  them.
- **By email:** a reply by email brings the files of its mail, each uploaded as its person through
  `uploadAttachment`, with every check of an upload on the page, and claimed in the reply's
  transaction, uploaded only once the reply's own checks pass (`uploadFiles`, so a refused reply
  uploads nothing); a file it refuses is left out, and the reply added without it, and the uploads
  of a reply that isn't added after all are discarded (`discardUploads`).
  A mail held to raise a request, or to add to one as a reply, keeps its files apart until it's
  confirmed, and uploads them then, the same way ([Raising by email](email.md#raising-by-email)).
  Which parts of a mail are its files is in [Incoming mail](email.md#incoming-mail).
- **Sending** (`claimAttachments`, in the transaction that stores or edits the text, after the
  text's row):
  only the writer's own finished uploads that no text has claimed yet, from the last 24 hours, and
  with the same staff member signed in as them if one was, so a file uploaded while signed in as
  someone isn't theirs alone to send. A file that can't be sent, or more than 10 on the text,
  refuses the whole text, which then stores nothing; one of the writer's own is named ("report.pdf
  is no longer available. Attach it again."), anyone else's isn't.
- **On a request's page,** each text shows its files under it (`AttachmentList` in
  `src/app/(app)/_attachments/`, fed by `RequestAttachmentList`, a tile each,
  `ViewableAttachmentTile`): the file's preview, or an
  icon for its kind, with its name and size. The tile opens the file in the viewer ("Open
  error.png, 240 kB" to screen readers), and its corner has a Download button ("Download
  error.png, 240 kB"), beside Remove for the staff who may remove files.
- **The Files card** (`RequestFiles` in `src/app/(app)/requests/[number]/`, under the Details), so
  a request's files are easy to find: every file on the request the reader may open
  (`getRequest`'s `files`), "Files (7)", as a row each (`ViewableAttachmentRow`, a `FileRow`):
  its preview or icon, its name, its size and where it was sent ("Description", "Your reply, Nov
  3, 2026", "Reply by Pat, Nov 3, 2026", "Internal note by Sam, Nov 4, 2026" for the staff). That
  link goes to the text (`TextSourceLink` in `src/app/(app)/_attachments/`): on the page, it brings it into view and focuses it;
  further back than the page shows or in a group the reader hides, it opens the page at it
  (`?entry=`) and focuses it then (one further back than every chunk the page adds,
  `MAX_EARLIER_CHUNKS`, leaves focus on the link). The row opens the file in the viewer, with a Download button at
  its end, and nothing removes a file from here. It shows five files, then "Show all 7 files"
  (`ShowMoreList`), which expands it in place with focus on the sixth. Removed files aren't
  listed, and a request without files the reader may open has no card.
- **The viewer** ([decision 0058](decisions/0058-files-open-in-a-viewer.md), `AttachmentViewer`
  around the page, built on `FileViewer` and `Modal`): the file's name, where it is among the
  request's files ("3 of 7"), the file itself, its size and Download. Previous and Next, and the ←
  and → keys, step through every file on the request the reader may open (`getRequest`'s `files`,
  also those on replies the page doesn't show), in the page's order (for a file on its own there's
  neither), and each step is said to screen readers ("notes.odt: 3 of 7"). An image shows
  as it is, from `/attachments/<id>` (its preview while it loads; a HEIC photo only where the
  browser shows it), a PDF its first page drawn large (or its preview, for a PDF drawn before
  pages were), a text file or log its first 200 KB as text (`attachment-text.ts`: asked for as a
  part of the file, never through a redirect, UTF-8 or UTF-16, in a region that wraps and scrolls
  and takes focus, with a note when the file goes on), a video plays (the browser asks for it a part at a time, so it starts at once and
  seeks; its frame is the poster, and a video the browser can't play says so), an Office file its
  thumbnail, and anything else its icon with "This file can't be shown here". Escape closes it,
  and focus goes back to where it was opened from (`useFileOpener`, which notes each open button
  by its place): that place's button for the file it showed last, else the button it was opened
  with. It's closed again when someone comes back to the page.
- **Previews** ([decision 0057](decisions/0057-small-previews-of-attached-files.md),
  `src/server/previews/`): a small WebP image, at most 480 pixels, drawn on the server when the
  file is uploaded and kept next to it (`request_attachment.preview`: `drawn`, `none`, or not drawn
  yet). A PNG, JPEG, GIF (its first frame) or WebP image is drawn as it is, a PDF's first page on
  white, and an Office or OpenDocument file from the thumbnail it carries, when it has one (pages
  show from their top, where the title is). A PDF's first page is drawn once at 1,600 pixels, and
  kept large too (`pageKey`), served from `/attachments/<id>/page` with the file's checks; a PDF
  drawn before pages were, or whose page is too heavy to draw that large in time (it's drawn again
  at 480 pixels), has only its preview. A video's preview is a frame the uploader's browser
  drew while it uploaded (`video-frame.ts`), which the picker shows at once and sends before the
  video counts as uploaded (`setVideoFrame`, once per video); its tile has a play mark. Any other
  kind keeps its icon, and so does a file that can't be drawn (a PDF that needs a password, a Word
  file without a thumbnail, a video the browser can't decode or uploaded before previews). An
  upload that finds the server busy drawing two others, or whose preview the storage refuses, still succeeds,
  and the `attachment-previews` job draws its preview within minutes, as it does for files attached
  before previews existed (see [Background jobs](jobs.md#the-jobs)). The tile loads it from
  `/attachments/<id>/preview`, with the file's checks and caching; never the file itself.
- **Downloads** come from `/attachments/<id>`, always as a download under the file's name, never
  kept by the browser (see [Files people attach](security-measures.md#files-people-attach)).
  Someone signed out is sent to sign in and back; a file they may not read is "not found".
- **In emails** about a request, a reply, a note or a text that mentions the reader names its
  files and their sizes under it, as they are when the email is sent; nothing is attached or
  linked (see [Emails](#emails)). Adding files in an edit, and removing one, emails nobody.
- **Removing** (`removeAttachment`, `mayRemoveAttachment` in `rules.ts`): only the staff who work
  on requests, on any of a request's texts, whatever its status, and whether attaching is on or
  not; a Remove button on each file's tile asks first (`RowAction`), and focus then goes to the
  card's heading. The row stays, so the file's place says "Removed by Sam" (with the staff member
  signed in as the remover, for the readers told about that work), and its file and its preview
  are deleted once the removal is saved; a storage that fails leaves it for the `attachment-files` job. Nobody is
  told, the request's last activity doesn't move, and a removed file is "not found" from then on.

## Internal requests

The staff's own requests, which no company sees: renewing a certificate, a hand-over, work on
Adiutor itself ([decision 0048](decisions/0048-internal-requests-have-no-company.md)).

- **No company:** an internal request's `company_id` is null (a check, `request_internal_by_staff`,
  keeps it on the staff's side). Its company never changes, so it stays internal.
- **Who reads it:** only someone's staff role counts (`getInternalRequestPermissions` in
  `src/lib/authz/permissions.ts`, the request permissions the role gives in every company), never
  a membership: no invitation, invite link or added member reaches one. The staff who work on
  requests (Admins, Managers and Support) raise it and work on it; Finance reads it, with its
  internal notes, and changes nothing. For anyone else it's "not found", like a company they
  aren't in, also on the lists, where a company user's requests are those of their companies
  (`visibleRequests`). A staff member who is also in a company reads it as the staff, whatever
  their role there.
- **Like a company's request for the staff:** the same numbers, types, priorities, statuses (but
  the two that wait for the company: Waiting for the company and Waiting for approval, which
  `maySetStatus` refuses for an internal request, decision 0063; one that already waits keeps its
  status until the staff move it), assignees, subscribers, mentions, internal notes,
  history and emails. Who can be mentioned or subscribed is the staff who read requests, named
  by keys made for the internal requests (`mentionKey` without a company), so a key made in a
  company stands for nobody there.
- **No solutions:** Waiting for approval needs someone at a company to answer it, so "Send as
  solution" isn't offered and `replyToRequest` refuses `proposed` on one (`mayProposeSolution`
  and `mayReplyWithStatus` take where the request is, `RequestPlace`).
- **Links to the staff's pages** stay links in every text of one, as in a note: only the staff
  read it (see [Text](#text)).
- **Raising one:** the new-request form offers "Internal" first in its Company select to the
  staff who work on requests, also when there's one company to choose from or none
  (`INTERNAL_CHOICE`, `_internal`, a value no URL name can take). Choosing it hides "Raise it for"
  (an internal request is the staff's own, never raised for someone: `raiseRequest` refuses
  `raisedFor` with it), lists only the staff at "@", says only the staff see it, and lets the
  description link to the staff's pages from then on (the editor follows the choice, and what's
  written already stays as it is). `?company=_internal` opens the form with it chosen, and so
  does an Adiutor without companies yet.
- **Finding them:** on the staff's lists and board, the Company filter offers "Internal"
  (`?company=_internal`, the internal requests only), and a request without a company shows
  "Internal" with a lock where its company would be (`InternalLabel`): in the request's header and
  its Details, and in the list and on a card wherever those name companies (once there's a
  choice: Internal and at least one company). The Active and Waiting lists keep them (they have no
  company to be deactivated), and the dashboard's Assigned to you counts them.
- **In the code:** every query that joins a request with its company is a left join, and every
  reader of a request's company handles none (`RequestAccess.company`, `RequestDetail.company`
  and `RequestListItem.company` are `null` for one). A change checks the actor's staff role again
  in its transaction (`assertStillManages` with `internalRequest`); there's no company to lock or
  read.

## Raising a request for someone

Someone at a company who asks by phone or by email can have a staff member raise the request for
them ([decision 0047](decisions/0047-staff-raise-a-request-for-someone.md)).

- **Who:** the staff who work on requests (`requests:manage`) raise it for an active Admin or
  Client of the company with a name to show: someone who could raise it themselves, on the
  company's side. Not a Watcher, who can't raise a request, and not someone whose own request
  would be the staff's (a staff member who works on requests and is also a member). Anyone else
  who names someone is refused (`forbidden`).
- **Named by their key:** `listRaisableFor` lists the people by name with their key in the company
  (`mentionKey`), and `raiseRequest` takes that key (`raisedFor`), never a user ID. A key that
  stands for nobody it can be raised for is refused (`errors.requests.notRaisableFor`). The
  raising transaction locks the person's account row with the actor's (`assertStillMayChange`'s
  `alsoLock`, which also checks again that the actor still works on requests) and then their
  membership, and checks them again (`assertStillRaisableFor`; see
  [Lock order](security-measures.md#lock-order)), so someone who became a Watcher, left the
  company or was deactivated meanwhile has nothing raised for them.
- **The record:** the person is who raised it (`created_by`), on the company's side
  (`created_by_side`), so it counts as the company's request. A flag and the staff member
  (`created_on_behalf`, `created_on_behalf_by`) say who raised it for them; the flag outlives the
  staff member's account. A staff member signed in as another staff member who raises it for
  someone is recorded as usual (`signedInAsWork`), for the staff member they're signed in as.
- **On the page** (`getRequest`'s `raisedOnBehalf`, `RaisedForNote`): every reader of the request
  reads who raised it for the person, after the time in the description's header and under "Raised
  by" in the Details: "Ann raised this for Pat", "Ann raised this for you" for Pat, "You raised
  this for Pat" for Ann, and the staff's name once Ann's account is gone. As the company's request
  it has a first response. Code copied from the description names the staff member as who wrote
  it, and the company can mention them, as the request shows their name.
- **Signed in as someone:** a mark on raising (see [Signed in as a user](#signed-in-as-a-user))
  is about the staff member who raised it for the person, the one who did the work: they and the
  staff who see the audit log read it, not the person it was raised for.
- **Following it:** both the person and the staff member are subscribed.
- **Told by email** (`tellRaisedFor`): the person gets an email that the staff member raised the
  request for them, with its description as it is when the email is sent, opening the request at
  its description. A mention of them in the description isn't told again; the staff member, who
  raised it, isn't told.
- **Rate limits** count against the staff member (`actingUserId`), who is acting.

## Signed in as a user

A staff member signed in as a user
([decision 0028](decisions/0028-request-work-while-signed-in-as-a-user.md), and
[Signing in as a user](authentication.md#signing-in-as-a-user)) can do the request work that user
may do, with the user's rights: raise, reply, change the status, edit the user's texts, subscribe
and unsubscribe and, signed in as a staff member, write notes, change details and assign. Managing request types is staff
settings, and refused.

- **The record:** the row that names the user as who did it (the request, the entry, the text
  version) also holds a flag and the staff member (`created_signed_in_as` and
  `created_signed_in_as_staff_id` on `request`, `signed_in_as` and `signed_in_as_staff_id` on
  `request_entry` and `request_text_version`), from `signedInAsWork`. The author stays the user.
  The flag outlives the staff member's account; the staff ID doesn't.
- **Who's told:** only the user and the staff who see the audit log (`audit:view`:
  `maySeeSignedInAsWork` in `src/lib/authz/impersonation.ts`). The service gives them a mark
  (`signedInAs` on an entry or a version, `raisedSignedInAs`, `editedSignedInAs` for a text's last
  edit) with the staff member's name, or `null` once the account is gone, and leaves it out for
  everyone else.
- **On the page:** `SignedInAsMark` after the time: "Ann did this while signed in as you" for the
  user, "Ann did this while signed in as Pat" for Admins and Managers, and "A staff member" once
  the account is gone. An edit says "made this edit", after "Edited" and under a version's line.
- **Rate limits** count against the staff member (`actingUserId`), and the change's transaction
  checks again that the sign-in still holds (its row read `FOR SHARE`, code `signed_in_as` with
  `errors.impersonation.ended`).
- **Subscriptions** leave no history, so a change of them made while signed in as the user goes to
  the audit log instead (`request_subscribers_changed`, in the Sign-ins group): by the staff member,
  about the user, with the request and who was subscribed or unsubscribed. Only staff who see the
  audit log read it; the user's own Recent activity leaves it out (`STAFF_ONLY_AUDIT_ACTIONS`).

## Reading the activity

Everyone who reads a request chooses how its conversation reads, with two menus in the
Conversation card's heading (`activity-view.tsx`):

- **Show** has a checkbox for each group the reader is offered, under "Everything", which is where
  it starts: Replies, Internal notes (only the staff are offered it), Status changes, and Other
  changes (who it's assigned to, its title, type and priority, a deadline that was missed (see
  [SLAs](slas.md#missed-deadlines)), and, for the staff, logged time (see [Logged time](hours.md))). Any mix works, and unticking the
  last group shows everything again. For the staff, Replies includes the internal notes: while
  it's ticked, Internal notes is ticked along with it ("Included in Replies", `aria-disabled` but
  focusable) and pressing it changes nothing; unticking Replies leaves the notes alone. Ticking a
  box keeps the menu open, so several can be changed in a row. The button says what's shown
  ("Show: Replies and Status changes", the list joined the reader's way, `formatList`).
- **Order**: oldest first, or newest first. With the newest first the reply form (and, for the
  staff, the note tab) comes before the activity, set apart by a line, and the link to earlier
  entries comes after the oldest one shown.

The choice is saved with the reader's account (`user.activity_order` and
`user.activity_groups`, empty for oldest first and everything), so it holds on every request and
device; it changes nothing about the emails. The rules are pure functions in
`src/lib/requests/activity.ts`: which groups a reader is offered (`offeredActivityGroups`), how a
choice is tidied the one way it's saved (`normalizeActivityGroups`: the notes left out while
Replies is chosen, nothing or everything saved as everything), how it applies to a reader
(`effectiveActivityGroups`), what the menu does with a tick (`withActivityGroup`) and which kinds
of entry it shows (`activityKinds`; every kind of entry has a group, or it doesn't compile).
`setActivityView` saves it (refused while a staff member is signed in as the reader, whose
menus are off then), and `getRequest` reads it with the request's access and applies it in the
query: the groups narrow what the reader may see and never widen it, so a company reader whose
saved choice holds the notes still gets none (`STAFF_ONLY_ENTRY_KINDS` applies first), and the
count of earlier entries counts only the groups shown. An address that points at an entry
(`?entry=<id>`, as a link from an email does, with `#entry-<id>`) shows that entry whatever groups
the reader chose, within what they may see, and however far back it is (see
[Pages](#pages)); the link to earlier entries keeps it. The menus show a choice at once and save
it in a transition of their own (a spinner on the pressed menu's button, which stays focusable);
there's no toast when it works, since the activity changing says it, and a failed save is shown
above the activity and as a toast. When the groups chosen leave nothing to show, the conversation
says so with a "Show everything" button.

## Pages

- **`/requests`**, for everyone signed in: every request they may see. The status links (Active,
  Waiting, Closed, All) open on Active; next to them a search (see [Search](#search)), and menus for
  the company (when there's more than one; for the staff, "Internal" counts as one, see
  [Internal requests](#internal-requests)), the type and, for the staff, the priority
  (`FilterMenu`, a sibling of `SortMenu`). It sorts by last activity or the day it was raised,
  and for the staff by priority and by the next deadline (see [SLAs](slas.md#the-staffs-views)),
  and pages like every table (see
  [Design and accessibility](design.md#tables)). The staff also filter by an overdue deadline and by
  assignee and see who each request is assigned to (see [Assigning](#assigning)). From tablet
  width the status, the priority, the assignees and the last activity have columns of their own;
  a long status ("Waiting for the company"), a long row of avatars and the last activity wrap in
  their columns, as on the board, so the table fits a tablet. On a wide screen they stop
  wrapping, and from 1536px of screen the company has
  a column of its own rather than a place under the title. Under each title, at every width, are
  the labels of its deadlines that are due soon, overdue, missed or paused (see
  [SLAs](slas.md#a-requests-deadlines)).
  A report's number links here with `outcome` and `month` (see [SLAs](slas.md#reports)), for
  everyone who reads the report: the list then says what it shows, with **Show every request**.
  `?only=<status>` shows the requests of one status instead of a link's group (`ONLY_STATUS_PARAM`;
  its own parameter, since `waiting` is both a group and a status): no status link is current
  then, and a line names the status in the reader's words, with a link back to every status.
  A list without requests says why: nothing matches (a search, a filter menu, or the Waiting or
  Closed link), nothing is active, or, under All, which leaves nothing out, there are no requests
  yet. The last two offer "New request" to whoever may raise one.
  A List | Board toggle under the heading switches to the board with the same search, filters
  and sort.
- **`/requests/board`**, for everyone signed in: the same requests in a lane per status, with the
  list's search, filter menus and sort, and a Move menu on each card the reader may move, or from
  tablet width a drag (see [The board](#the-board)).
- **`/companies/<URL name>`**: the same list for one company, the company's first page, with a
  List | Board toggle above it.
- **`/companies/<URL name>/board`**: that company's requests as a board, for everyone who may see
  them (its people and the staff), under the company's header with its Requests tab still current
  (see [The board](#the-board)).
- **`/requests/new`**: the company (only when there's more than one to choose from; for the staff
  who work on requests always, with "Internal" first, see [Internal requests](#internal-requests)),
  a title, a type with what each is for, and a description. The staff also choose who it's for, themselves
  ("Yourself") or someone at the company (see
  [Raising a request for someone](#raising-a-request-for-someone)), and a priority, or leave it to
  the type. The people come with a company that's chosen already; choosing another asks for its
  people (`raiseForChoicesAction`, busy meanwhile) and puts the choice back to "Yourself". It opens
  the new request. A company that wasn't chosen is asked for like any other
  field (`requestCompanySchema`); "not found" is for a company the reader may not see.
- **`/requests/<prefix>-<number>`**: what was asked (Description), the Conversation with every reply and
  change (and, for the staff, every internal note), oldest first unless the reader chose otherwise
  (see [Reading the activity](#reading-the-activity)), and a Details bar: status, who
  it's assigned to, who is subscribed, type, priority (staff),
  company (or "Internal"), who raised it (and who raised it for them) and when, the staff's first
  response, its SLA and how each of its deadlines stands (see [SLAs](slas.md#a-requests-deadlines)),
  and the last activity, with the
  controls, and under it, for the staff, the Related requests card (see
  [Related and merged requests](#related-and-merged-requests)), the Tasks card for whoever sees a
  linked task or may link one (see [A request's tasks](#a-requests-tasks)) and the Files card (every file on the request, see
  [Attachments](#attachments)). The bar is on
  the right on wide screens, and between the description and the conversation on narrower ones.
  On a wide screen the conversation and the reply's editor get the extra room.
  The conversation loads its latest 50 entries of the groups the reader shows (`THREAD_CHUNK`),
  with a link for earlier ones a chunk of 50 at a time (`?earlier=`, up to 19 more,
  `MAX_EARLIER_CHUNKS`): above them with the oldest first, below them with the newest first.
  Each entry has an anchor (`#entry-<entry ID>`, `entryAnchor`) and the description has one
  (`#request-description`), which the emails link to. Arriving with one, the page brings that
  entry into view below the sticky header and focuses it when focus is nowhere in particular
  (`EntryOnArrival`, like `AnchoredSection` for a card), and an outline marks it while the address
  names it. An entry the address names (`?entry=`) that's older than the latest 50 is shown with
  everything newer than it: `getRequest` counts the entries shown that are newer (only for an
  entry the reader is shown, so a note never counts for someone at the company) and loads as many
  chunks as reach it, without a gap, and the link to earlier entries goes on from there
  (`earlierChunks`). Only an entry further back than every chunk a reader can add isn't on the
  page, which then opens as usual, with the chunks asked for. Both anchors are section IDs, so
  signing in on the way keeps them.
- The **menu** has Requests and the **dashboard** a Requests tile for whoever may raise a request,
  and for the others once there is a request they may see, and an Assigned to you tile for the
  staff who can be assigned, while it counts more than 0; see
  [Navigation and dashboard](companies-and-roles.md#navigation-and-dashboard).

### The board

`/requests/board` shows the requests the reader may see across companies in a lane per status
([decision 0037](decisions/0037-a-board-of-requests.md)), next to the list and with its header,
its search and filter menus (loaded and read as the list's, `loadRequestFilters`, and shown with
`RequestFilterBar` without the status links) and its sort. The List | Board toggle (`RequestViewToggle`) keeps the search, the filter menus,
the sort and the size (`size`), and drops the status link, `?only=` and the page.

A company's page has the same board for that company's requests only, at
`/companies/<URL name>/board` (`RequestBoard` with `company` and the company's `paths`,
`companyViewPaths`), for everyone who may see the company's requests (`requests:view`, the same
check as its list). It sits under the company's header, without a heading of its own, and its
Requests tab stays current there (`CompanyTabs`, since the tab's own segment is the list's). The
toggle above the company's list and board switches between the two, every link on the board (the
filters, the cards per lane, "See all") stays on the company's page, and there's no company menu
and no company on the cards. A deactivated company's board says so above it, and its cards have
no Move menu.

- **Lanes and columns:** a lane per status, in the order a request moves through them
  (`BOARD_LANES`), in five columns (`boardColumns`): Open, To do and In progress each on their
  own, then **Waiting**, with Waiting for the company in its upper half and Waiting for approval in
  its lower half, and **Closed**, with Done above Cancelled (`GROUPED_LANES`). A grouped column's
  heading says its total; each half is a lane of its own, with its heading, count, cards, "See all"
  and empty text. Each lane is named in the words of the reader's strongest part (`laneAudience`:
  "Waiting for your reply" for someone who takes part in any company) with its true count. A card
  whose company addresses its reader otherwise (a Client of one company and a Watcher of another)
  says its status in its own words. An empty lane says so. To screen readers, the columns and
  their halves are groups named by their headings (`role="group"`, not sections, which would make
  about nine landmarks); the headings stay for moving through the board by heading.
- **How many cards:** lanes aren't tables, so they have no pages. An open lane shows the first
  25, 50 or 100 cards in the list's sort ("Cards per lane", one size for every lane, as links like
  the list's rows per page: `PageSizeLinks`), each half of Waiting too; Done and Cancelled show
  their latest 5 each by last activity (`CLOSED_LANE_LIMIT`), whatever the sort. A lane that holds more ends in "See all 132",
  the list with `?only=<status>` and the board's filters and sort, and its list of cards says so
  in its name ("First 25 of 80", "Latest 5 of 132"), so a screen reader doesn't hear a count of
  132 followed by a list of 5 without a word. Across companies, the open
  lanes leave out a deactivated company's requests, as the Active list does, and the closed lanes
  keep them.
- **Cards:** the number, the type, the title (a link stretched over the card), the priority (the
  staff only), the company when the reader sees several, Reopened, the deadlines that are due
  soon, overdue, missed or paused (see [SLAs](slas.md#a-requests-deadlines)), who it's assigned
  to and the last activity.
- **Moving cards:** each card the reader may move has a Move menu ("Move AD-142" to screen readers)
  with the lanes it may go to: `moves`, which `listBoard` gives each card (`statusChoices` with the
  reader's permissions in its company, none in a deactivated company), so the browser never gets
  permissions. The staff who work on requests move a card to any lane but Waiting for approval
  (and, for an internal request, Waiting for the company); a
  company's Admins and Clients move one that's still worked on to Done (not while it waits for
  their approval, which they give on the request) or Cancelled, and a closed one back to Open.
  Watchers, Finance and anyone in a deactivated company only read, and get no menu. Done and
  Cancelled ask first, in the words of the request page's Cancel. `moveRequestAction` calls
  `changeRequestStatus` with `from` (the lane the board showed), then refreshes the board; a move
  from a board that's out of date is refused and the board shows the card where it is. Each move
  is one of the 300 changes an hour a person may make to requests, and is request work, so it's
  allowed while signed in as a user.
- **While a card moves** it's already at the top of its new lane, with both counts changed
  (`useOptimistic` with `placeMovedCard`), and its Move button alone is busy (a spinner, still
  "Move" and named "Move AD-142", still focusable, `aria-busy`). The board's live region, which is always on the page, says "Moving
  AD-142 to In progress…" (a status added to the card already filled in would often go unread). A toast says
  where it went ("AD-142 moved to In progress."); a refusal shows above the lanes and as a toast,
  and the card goes back; the live region is emptied first, so nothing is said twice. Focus follows the card to its Move button in
  the new lane (found by `data-request` once the move is on screen), or to the lane's heading
  when the card isn't on the board anymore (`restoreFocusIfLost`).
- **Dragging** (from tablet width): once the page is there, the board loads its drag and drop
  (Pragmatic drag and drop, through `import()` in `board-drag.ts`, the one file that imports it;
  `src/client-imports.test.ts` checks this, and phones never load it), and each card the reader
  may move gets a grip in its corner (decorative, `aria-hidden`), which drags it; the title link
  isn't draggable itself (`draggable={false}`), so the card moves, never its address. It's an extra
  for the pointer: the Move menu stays the way for the keyboard, screen readers and a single tap
  (WCAG 2.5.7). Each lane takes cards on its own, each half of Waiting and Closed too. While a
  card is dragged, a lane it may go to has a border in the highlight colour, and a ring and what
  letting go does under the pointer ("Let go to move it here"; on Closed's halves "Let go to mark
  it as done" and "Let go to cancel it"); a lane it can't go to has a dashed border, the
  not-allowed cursor and says "Can't move here", and doesn't take it. Waiting for approval's half
  never takes a card: a request waits for approval only after a reply sent as its solution, so a
  drop there says so. A live region
  says what happens, in the reader's language: picked up, which lane the pointer is over and
  whether the card may go there, and then where it goes ("Moving AD-142 to In progress…", as for
  the Move menu), or, for a drop on Done or Cancelled, where it was let go while their question
  is open. A drop on a lane it may go to takes the
  Move menu's path (moved at once, the same action, Done and Cancelled ask first, focus on its
  Move button); a drop on a lane it can't go to sends nothing and says why, above the lanes and
  as a toast (`moveRefusal`: the reader only reads, Waiting for approval comes with a solution, an
  internal request has no company to wait for, a solution is approved on the request, only the
  staff set that status, or not from here); a drop
  on its own lane, between lanes, or a drag given up leaves it where it was. The lanes' row scrolls
  sideways by itself while a card is dragged near its edges (auto-scroll).
- **Layout:** from tablet width the columns sit side by side, at least 14rem each, in a row that
  scrolls sideways inside its own box ("Lanes", reachable and scrolled with the keyboard while it
  overflows); the page itself never does. While it overflows, a row of buttons above it ("Jump to
  a lane", `BoardLaneJump`) has one per column with its name and count (both halves together for
  Waiting and Closed, counted as the board shows them, so a move under way counts at once); a
  press scrolls the row to that column (smoothly, unless the reader asked for less motion) and
  moves the focus to its heading. The row shows by CSS, not by measuring: the board is a
  container, and the row is hidden once the board is 73rem wide (five columns of 14rem and their
  gaps), so it's in the page from the first paint and the lanes don't move down once the page
  runs. If it hides while it has focus (a wider window), focus moves to the main content. From about
  1500px of screen all five columns fit side by side, the row doesn't scroll and the buttons
  aren't there. Below tablet width
  the columns are stacked, each folding away from its heading with its count (a grouped column
  with both its halves).
- **In the code:** the rules in `src/lib/requests/board.ts` (lanes, closed lanes, the columns
  and their halves, the lanes' words, why a drop is refused), on what every board shares in
  `src/lib/board.ts` (columns of halves, placing a moved card); `listBoard` in
  `src/server/requests/board.ts`, which picks and counts each status's cards in one windowed query
  for the open lanes and one for the closed ones, then loads the cards' rows as the list does
  (`loadRequestListItems`); the pages in `src/app/(app)/requests/board/` and
  `src/app/(app)/companies/[companyId]/board/`, and in
  `src/app/(app)/_requests/` the server part (`request-board.tsx`, which renders each card's
  content), the requests' layer of the browser part (`board.tsx`: the columns, the words, the
  refusals, Done and Cancelled asking first) and the action (`board-actions.ts`). The browser part
  itself is the board every board shares, in `src/components/ui/board/` (`board.tsx`,
  `board-column.tsx`, `board-lane-jump.tsx`, `board-card.tsx`, `move-menu.tsx`, and the drag and
  drop, `board-drag.ts`), with the words all boards share in `common.board`.

## In the code

- `src/lib/requests/` (a folder module, free of zod and server code, so the database schema,
  the services and client components all import it): the values, the rules above, how the
  activity is read, the number and the text. Not to be confused with `src/lib/request/`, which is about HTTP requests.
- `src/db/schema/requests.ts`: `request` (its `company_id` null for an internal request),
  `request_participant` (who's assigned and who's subscribed), `request_entry`
  (the conversation, its internal notes and the history in one table, ordered by ID),
  `request_mention` (who a text mentions) and `request_link` (related requests). The counter is the `requests.last_number` setting.
- `src/server/attachments/` (a folder module): `attachmentsOn`, `storeUpload`, `discardUploads`,
  `claimAttachments` (which the services that store a text call), `setVideoFrame`, `sentAttachment`,
  `fileToServe` and `deleteRemovedFile`: attached files, whatever text they're on, deciding nobody's
  access. `src/server/attachment-access.ts` holds `uploadAttachment` and `loadAttachment`, which ask
  the requests (`mayAttachToRequests`, `mayReadRequestFile`) who may upload and who reads a file.
- `src/server/requests/` (a folder module): `mayAttachToRequests`, `mayReadRequestFile` and
  `removeAttachment` (a request's side of its files), `listRequestCompanies`, `listRequests` (built from
  `requestListCondition`, the WHERE every view of the requests shares, `requestListOrder`, its
  sort, and `loadRequestListItems`, which turns selected `requestListColumns` rows into
  `RequestListItem`s, with where a search found each, see [Search](#search)), `listBoard` (the board's lanes, see [The board](#the-board)), `findRequest`,
  `findRequestNumber`, `getRequest`, `setActivityView` (how the reader reads the activity),
  `raiseRequest`, `replyToRequest`, `addNote`, `changeRequestStatus`,
  `updateRequestDetails`, `changeAssignees`, `listAssignableStaff`, `countAssignedRequests`,
  `listRaisableFor` (who a request can be raised for), `listMentionable`, `subscribe`,
  `unsubscribe`, `changeSubscribers`, `listSubscribable`, `linkRequests`, `unlinkRequests`, the
  custom fields' definitions (`fields.ts`) and values (`request-fields.ts`: `changeRequestFields`,
  `requestFieldValues`, `listRaiseFields` and what raising and webhooks read of them),
  `readRequestUpdate` (what one person's email about a request may show), `readWebhookNews` (what
  a webhook is told, see [Webhooks](webhooks.md#whats-sent)), and
  `unassignFrom` and `unsubscribeFrom` for the services that end someone's request work or their
  access.
  Every change checks the permission and that the company is active, validates, takes a rate
  limit keyed on who is acting (`assertChangeLimit`, or `assertReplyLimit` for a reply or a note,
  both in `change.ts` and keyed on `actingUserId`; see
  [Rate limits](security-measures.md#rate-limits)), then runs in a transaction that starts with
  `assertStillMayChange` (`assertStillManages`, then the company, then a sign-in as the actor
  still holding) and locks the request's row (see
  [Lock order](security-measures.md#lock-order)). That transaction refuses again when the company
  was deactivated meanwhile, which the staff's rights don't depend on; the company's row isn't
  locked (company rows come first in the lock order), so this narrows the moment in which a change
  can land just after a deactivation, without closing it.
- Times come from the database's clock at the moment something is written (`clock_timestamp()`,
  `CHANGE_MOMENT`), not from the start of its transaction: a reply that waited for another change
  to the same request is timed after it, as the conversation shows it. A new request's two times
  (raised, last activity) are one reading, taken with its number.
- Request work writes **no audit events**: the request's own conversation is the record, and
  nothing in it is a change of sign-in, role or account. The exceptions are a change of
  subscriptions while signed in as a user, which the conversation doesn't show (see
  [Signed in as a user](#signed-in-as-a-user)), and deleting for good (`request_deleted`,
  `text_version_deleted`), since the request's conversation is gone with it (see
  [Deleting a request](#deleting-a-request)).
- Deleting a request or an earlier version of a text is in `delete.ts` (`deleteRequest`,
  `eraseRequest`) and `delete-version.ts` (`deleteRequestTextVersion`). A new table that points at
  a request, or holds something of one, decides there what a deletion does with it. Every query of
  logged time joins the request with a left join and takes the company from `companyOfTime`
  (`src/server/hours/company-time.ts`).
- `src/app/(app)/_requests/`: what the request pages share (the list, its filters
  (`parseRequestFilters` and `RequestFilterBar` in `request-filters.tsx`, and
  `loadRequestFilters`, which loads what they need for the list and the board), the header and its
  toggle between the list and the board, the board, the badges, the text, the people).
  `src/app/(app)/requests/`: the pages themselves.
- `src/components/ui/markdown/`: what shows a Markdown text: the pipeline with its limits
  (`tree.ts`), the allow-list (`sanitize.ts`), the elements (`elements.tsx`), the languages of
  highlighted code (`languages.ts`), the note above copied code (`code-note.ts`) and the class
  names (`styles.ts`). And what writes one: the
  field (`markdown-field.tsx`), the toolbar (`formatting-toolbar.tsx`), and the editor's own files
  (`editor*.ts(x)`), which only `import()` reaches.
- Example requests for development and the end-to-end tests come from
  `tests/database/store-requests.ts` (see [Testing](testing.md)). One of them is written in
  Markdown with every kind of formatting (`tests/database/formatted-request.ts`).
