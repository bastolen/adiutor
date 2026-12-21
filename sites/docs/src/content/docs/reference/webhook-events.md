---
title: 'Webhook events and payloads'
description: 'Every webhook event, the JSON and chat messages sent for them, the signing headers, retries and what turns a webhook off.'
sidebar:
  order: 4
---

This page is for staff Admins who set up webhooks, and for developers who write the receiver. It lists the events a webhook can be told about, shows exactly what is sent in each format, and explains the headers, the timeouts, the retries and when a webhook turns itself off. Setting a webhook up is on [Webhooks](/settings/webhooks/), and checking its signature on [Verifying webhooks](/settings/verifying-webhooks/).

Webhooks hear of requests only. Nothing that happens to a [project or a task](/projects/projects/), such as a comment, a status change or time logged on a task, is sent to a webhook.

## What a webhook is told

A webhook is an address that Adiutor sends what happens to requests to: a system of the staff's own, as signed JSON, or a chat channel, as a message. Each webhook chooses:

- **Its events**, at least one, from the table below.
- **Its request types**: **All request types** (new ones too), or **Chosen types**.
- **Its format**: **Signed JSON** or **Chat message**.

A webhook hears of a change when it's on, it chose the change's event, and it covers the request's type, whoever made the change. A change of a request's type reaches the webhooks of the type it had and of the type it got, each once. Internal requests, the staff's own, are told like any other request, with their company as `null`.

Each event is a choice of its own in the webhook's **Send** list:

| Event      | Label in Settings        | Told when                                                                                                                                                                                                                        |
| ---------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `raised`   | Requests raised          | A request is raised, also one the staff raise for someone at the company. Carries the description.                                                                                                                               |
| `reply`    | Replies                  | Someone replies, from either side. A reply sent as the solution, and the reason someone gives when they deny a solution, are replies too.                                                                                        |
| `note`     | Internal notes           | The staff add an internal note.                                                                                                                                                                                                  |
| `status`   | Status changes           | A status changes, whoever changed it: the staff, a company Admin or Client, an approval or denial, or a company reply that moves the request from waiting to In progress.                                                        |
| `assignee` | Assignees                | A staff member is assigned to a request, or removed from it, also when someone is taken off all their requests at once.                                                                                                          |
| `details`  | Title, type and priority | Someone changes a request's title, type or priority. Each field changed is an event.                                                                                                                                             |
| `deadline` | Missed deadlines         | One of a request's SLA deadlines is missed: its response or its resolution, each once, whether its time ran out or a late reply or close missed it. Nobody did it, so it has no `by`. A webhook gets it only once it chooses it. |
| `time`     | Logged time              | A staff member logs, changes or removes time on a request. Offered only while logging time is on, and nothing is sent while it's off. A webhook gets it only once it chooses it.                                                 |
| `tags`     | Tags                     | A staff member puts a tag on a request or takes one off. Each tag is an event. A webhook gets it only once it chooses it.                                                                                                        |
| `fields`   | Fields                   | Someone fills in, changes or clears one of a request's fields, from either side, the staff's own fields too. Each field is an event; what's filled in when a request is raised isn't. A webhook gets it only once it chooses it. |
| `links`    | Related requests         | A staff member links the request to another one, or removes their link, or merges a duplicate into the request it repeats. Both requests get the event. A webhook gets it only once it chooses it.                               |
| `ratings`  | Ratings                  | Someone at the company rates a done request, or changes its rating. Offered only while ratings are on, and nothing is sent while they're off. A webhook gets it only once it chooses it.                                         |

Edits to a description or a reply, subscribers, and files don't send an event.

:::caution
Every webhook gets the internal requests. A webhook that chooses **Internal notes** sends the notes too, one that chooses **Title, type and priority** sends priorities (their changes, and the request's priority in each JSON delivery), one that chooses **Logged time** sends all the time the staff see, also the time the company doesn't, one that chooses **Tags** sends the tags, which only the staff see: their changes, and the request's tags in each JSON delivery, one that chooses **Fields** sends the fields only the staff fill in along with the company's: their changes, and the request's fields in each JSON delivery, and one that chooses **Related requests** sends which requests the staff linked, also requests of other companies. Point a webhook only at a place that the staff alone read. Settings says the same beside the events.
:::

## How news arrives

- **Batched.** The news about one request for one webhook that is queued between two runs of the background jobs goes out as one delivery, with its events in order. A reply and the status change it brought are one delivery, not two. The background jobs usually run every 5 minutes, so a webhook hears of a change at the next run, not at the moment it happens. See [Background jobs](/self-hosting/background-jobs/).
- **Read when it's sent.** The request and its events are read as they are at that moment, so a text edited in between goes out as it is by then.
- **At least once.** An attempt that was sent but couldn't be recorded is sent again with the same `webhook-id`. Drop what you already have by `webhook-id`, or by an event's `id`.
- **Names only.** People appear as the request's page names them, by name and side (`company` or `staff`). Never an email address, a user ID, a link that signs anyone in, or who did something while signed in as someone else. Once someone's account is gone, their side's name stands in: the company's name, or the staff's.

## The JSON format

Every delivery is an HTTP `POST` of one JSON object with the Standard Webhooks shape: `type`, `timestamp` and `data`. A request update has the `type` `request.updated`.

```json
{
  "type": "request.updated",
  "timestamp": "2026-11-30T10:05:00.000Z",
  "data": {
    "request": {
      "id": "019a0000-0000-7000-8000-000000000006",
      "number": 6,
      "reference": "AD-6",
      "title": "Checkout shows an error after paying",
      "status": "proposed",
      "type": { "key": "bug", "name": "Bug" },
      "priority": "high",
      "company": { "id": "019a0000-0000-7000-8000-0000000000a1", "name": "Adiutor Alpha" },
      "url": "https://adiutor.dev/requests/AD-6?entry=019a0000-0000-7000-8000-0000000000e1#entry-019a0000-0000-7000-8000-0000000000e1",
      "raisedAt": "2026-11-30T09:12:00.000Z",
      "lastActivityAt": "2026-11-30T10:00:00.000Z"
    },
    "events": [
      {
        "type": "reply",
        "id": "019a0000-0000-7000-8000-0000000000e1",
        "at": "2026-11-30T10:00:00.000Z",
        "by": { "name": "Morgan Manager", "side": "staff" },
        "via": null,
        "text": {
          "format": "markdown",
          "text": "Fixed in the latest release. Please try paying again."
        }
      },
      {
        "type": "status",
        "id": "019a0000-0000-7000-8000-0000000000e2",
        "at": "2026-11-30T10:00:00.000Z",
        "by": { "name": "Morgan Manager", "side": "staff" },
        "via": null,
        "from": "in_progress",
        "to": "proposed"
      }
    ]
  }
}
```

### The request

The `data.request` object describes the request as it is when the delivery is sent.

| Field            | Value                                                                                                                                                                                                                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`             | The request's ID.                                                                                                                                                                                                                                                                      |
| `number`         | Its number in the series shared by every company, such as `6`.                                                                                                                                                                                                                         |
| `reference`      | The number as people see it, with the staff's prefix: `AD-6`.                                                                                                                                                                                                                          |
| `title`          | The title.                                                                                                                                                                                                                                                                             |
| `status`         | One of `open`, `todo`, `in_progress`, `waiting`, `proposed`, `done`, `cancelled`. See the table below.                                                                                                                                                                                 |
| `type`           | The request type as an object: its `key`, which never changes, and its `name`.                                                                                                                                                                                                         |
| `priority`       | `low`, `normal` or `high`, only for a webhook that chooses **Title, type and priority**. For every other webhook, the field is left out.                                                                                                                                               |
| `tags`           | The request's tags as they are now, sorted by name, each an object with its `key`, which never changes, and its `name`; only for a webhook that chooses **Tags**. For every other webhook, the field is left out.                                                                      |
| `fields`         | The request's active fields as they are now, the staff's own too: an object with each field's value by the field's `key`, typed as in a [`fields` event](#fields), `null` when it isn't filled in; only for a webhook that chooses **Fields**. For every other webhook, it's left out. |
| `company`        | An object with the company's `id` and `name`, or `null` for an internal request.                                                                                                                                                                                                       |
| `url`            | The address of the request's page, opened at the first event that has a place there. It never signs anyone in: whoever opens it signs in as usual.                                                                                                                                     |
| `raisedAt`       | When it was raised, as an ISO 8601 time in UTC.                                                                                                                                                                                                                                        |
| `lastActivityAt` | When it last changed for everyone who reads it, in the same form.                                                                                                                                                                                                                      |

The status values match the names in [Statuses](/reference/statuses/):

| Value         | Status                  |
| ------------- | ----------------------- |
| `open`        | Open                    |
| `todo`        | To do                   |
| `in_progress` | In progress             |
| `waiting`     | Waiting for the company |
| `proposed`    | Waiting for approval    |
| `done`        | Done                    |
| `cancelled`   | Cancelled               |

### The events

`data.events` lists what happened, in the order of the request's history. Every event has these fields:

| Field  | Value                                                                                                                                                              |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `type` | The event's key from the first table: `raised`, `reply`, `note`, `status`, `assignee`, `details`, `deadline`, `time`, `tags`, `fields`, `links` or `ratings`.      |
| `id`   | The ID of the history entry. For `raised` it's the request's ID.                                                                                                   |
| `at`   | When it happened, as an ISO 8601 time in UTC.                                                                                                                      |
| `by`   | Who did it: an object with their `name` and their `side`, `company` or `staff`. A `deadline` event has none: nobody did it.                                        |
| `via`  | How it came when it wasn't made on Adiutor's pages: `email` (a reply to an email, or a mail that raised the request) or `api` (through the API). `null` otherwise. |

Then, by kind:

| Kinds                     | Further fields                                                                                                                                       |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `raised`, `reply`, `note` | `text`: an object with `format` (`markdown`, or `plain` for a text written before Markdown) and `text`, as it is now. A mention is `@` and the name. |
| `status`                  | `from` and `to`, both status values.                                                                                                                 |
| `assignee`                | `change`, `assigned` or `unassigned`, and `person`, the staff member's name, or `null` once their account is gone.                                   |
| `details`                 | `field`, `title`, `type` or `priority`, and `from` and `to`: titles as text, priorities as values, types as objects with `key` and `name`.           |
| `deadline`                | `deadline`, `response` or `resolution`: which deadline was missed. `at` is when it was noted, at most a few minutes after it passed.                 |
| `time`                    | `change`, `logged`, `changed` or `removed`, and `time`: the logged time as this change left it. See [Logged time](#logged-time) below.               |
| `tags`                    | `change`, `added` or `removed`, and `tag`: an object with the tag's `key` and its `name` as it is now. See [Tags](#tags) below.                      |
| `fields`                  | `field`: the field, and `from` and `to`: its values. See [Fields](#fields) below.                                                                    |
| `links`                   | `change`, `linked`, `unlinked`, `merged_into` or `merged_from`, and `request`: the other request. See [Related requests](#related-requests) below.   |
| `ratings`                 | `stars`, from 1 to 5, `previous`, the stars it replaced or `null`, and `comment`, as it is now or `null`. See [Ratings](#ratings) below.             |

A solution is a `reply` followed by a `status` event to `proposed`. The other kinds look like this:

```json
{
  "type": "assignee",
  "id": "019a0000-0000-7000-8000-0000000000e3",
  "at": "2026-11-30T09:30:00.000Z",
  "by": { "name": "Alex Admin", "side": "staff" },
  "via": null,
  "change": "assigned",
  "person": "Morgan Manager"
}
```

```json
{
  "type": "deadline",
  "id": "019a0000-0000-7000-8000-0000000000e5",
  "at": "2026-11-30T13:15:00.000Z",
  "deadline": "response"
}
```

```json
{
  "type": "details",
  "id": "019a0000-0000-7000-8000-0000000000e4",
  "at": "2026-11-30T09:31:00.000Z",
  "by": { "name": "Alex Admin", "side": "staff" },
  "via": null,
  "field": "type",
  "from": { "key": "support", "name": "Support" },
  "to": { "key": "bug", "name": "Bug" }
}
```

### Logged time

A `time` event tells one change of logged time: who made it in `by`, what happened in `change`, and the time as that change left it in `time`. A removal tells the time as it was when it was removed. Each change is an event of its own, so a receiver that keeps the time keeps, per `time.id`, the event with the highest `time.version`, and drops the time once it's `removed`.

```json
{
  "type": "time",
  "id": "019a0000-0000-7000-8000-0000000000e6",
  "at": "2026-11-30T16:10:00.000Z",
  "by": { "name": "Morgan Manager", "side": "staff" },
  "via": null,
  "change": "logged",
  "time": {
    "id": "019a0000-0000-7000-8000-0000000000f1",
    "version": 1,
    "worker": "Sam Support",
    "day": "2026-11-30",
    "minutes": 70,
    "rounding": 15,
    "roundedMinutes": 75,
    "counts": true,
    "shown": false,
    "description": "Copied the intranet’s files to the new server."
  }
}
```

| Field                 | Value                                                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `time.id`             | The logged time's ID, the same through all its changes.                                                                       |
| `time.version`        | Its version after this change: 1 when it's logged, one more with each change.                                                 |
| `time.worker`         | The name of the staff member who worked it, or `null` once their account is gone.                                             |
| `time.day`            | The day it was worked, as `YYYY-MM-DD`, in the staff's default time zone.                                                     |
| `time.minutes`        | The time as it was typed, in minutes.                                                                                         |
| `time.rounding`       | What it's rounded up to, in minutes: `1`, `5`, `10`, `15` or `30`, as Settings said when it was logged.                       |
| `time.roundedMinutes` | The time it counts as, rounded up, in minutes.                                                                                |
| `time.counts`         | Whether it counts against the company's reserved hours. Never on an internal request.                                         |
| `time.shown`          | Whether the company sees it although it doesn't count. Time that counts is always shown, once the company has reserved hours. |
| `time.description`    | What was done, as plain text.                                                                                                 |

### Tags

A `tags` event tells one tag put on a request or taken off: who did it in `by`, `added` or `removed` in `change`, and the tag in `tag`, by its `key`, which never changes, and its `name` as it is when the delivery is sent, so a tag renamed in between goes out by its new name. A change of several tags at once is an event per tag. A webhook that chooses **Tags** also gets the request's tags in `data.request.tags`.

```json
{
  "type": "tags",
  "id": "019a0000-0000-7000-8000-0000000000e7",
  "at": "2026-11-30T16:20:00.000Z",
  "by": { "name": "Morgan Manager", "side": "staff" },
  "via": null,
  "change": "added",
  "tag": { "key": "billing", "name": "Billing" }
}
```

### Fields

A `fields` event tells one field filled in, changed or cleared: who did it in `by`, from either side, the field in `field`, and what it was and became in `from` and `to`. A change of several fields at once is an event per field. What's filled in when a request is raised is no event of its own: it's in `data.request.fields`, which a webhook that chooses **Fields** gets in every delivery.

| Field             | Value                                                                                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `field.key`       | The field's key, which never changes.                                                                                            |
| `field.name`      | Its name as it is when the delivery is sent.                                                                                     |
| `field.kind`      | `short_text`, `long_text`, `number`, `date`, `choice` or `yes_no`. It never changes.                                             |
| `field.staffOnly` | Whether only the staff fill it in and see it.                                                                                    |
| `from`, `to`      | The values, typed by the kind as in the table below; `from` is `null` when the field wasn't filled in, `to` when it was cleared. |

| Kind                      | Value                                                                                                                                                                   |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `short_text`, `long_text` | The text, whole.                                                                                                                                                        |
| `number`                  | A JSON number with every digit Adiutor keeps: up to 15 before the point and 4 after it. A receiver that reads it as a 64-bit float may round the longest.               |
| `date`                    | The day as `YYYY-MM-DD`.                                                                                                                                                |
| `yes_no`                  | `true` or `false`.                                                                                                                                                      |
| `choice`                  | A list of the chosen options in the field's order, each an object with its `key`, which never changes, and its `name` as it is now; one item for a field of one choice. |

```json
{
  "type": "fields",
  "id": "019a0000-0000-7000-8000-0000000000e8",
  "at": "2026-11-30T16:25:00.000Z",
  "by": { "name": "Morgan Manager", "side": "staff" },
  "via": null,
  "field": { "key": "environment", "name": "Environment", "kind": "choice", "staffOnly": false },
  "from": [{ "key": "staging", "name": "Staging" }],
  "to": [{ "key": "production", "name": "Production" }]
}
```

### Related requests

A `links` event tells a link the staff made between two requests, or removed: who did it in `by`, `linked` or `unlinked` in `change`, and the other request in `request`, with its `id`, `number`, `reference` and `title` as they are when the delivery is sent. Both requests get an event, each naming the other. Once the other request is gone, deleted with its company, `request` is `null`.

A merge is told the same way, on both requests: `merged_into` on the duplicate, which the merge cancels, and `merged_from` on the request it was merged into. The duplicate's change of status to `cancelled` is a `status` event of its own, for a webhook that chooses **Status changes**.

```json
{
  "type": "links",
  "id": "019a0000-0000-7000-8000-0000000000e8",
  "at": "2026-11-30T16:30:00.000Z",
  "by": { "name": "Morgan Manager", "side": "staff" },
  "via": null,
  "change": "linked",
  "request": {
    "id": "019a0000-0000-7000-8000-0000000000a9",
    "number": 9,
    "reference": "AD-9",
    "title": "Payment provider times out"
  }
}
```

### Ratings

A `ratings` event tells that someone at the company rated a done request, or changed its rating: who in `by`, the stars in `stars`, the stars it had before in `previous` (`null` for a first rating) and the rating's `comment` as it is when the delivery is sent (`null` without one). A change of the comment alone has the same `stars` and `previous`.

```json
{
  "type": "ratings",
  "id": "019a0000-0000-7000-8000-0000000000e9",
  "at": "2026-11-30T17:00:00.000Z",
  "by": { "name": "Avery Alpha", "side": "company" },
  "via": null,
  "stars": 4,
  "previous": null,
  "comment": "Quick and clear."
}
```

## The test delivery

**Send a test** on a webhook's page sends a test while the Admin waits, for at most 10 seconds, and says how it went: "Test delivered: the receiver answered 200." A webhook that is off can be tested, to check it before turning it on. A test is recorded among the deliveries and never counts towards turning the webhook off. In JSON it is:

```json
{
  "type": "webhook.test",
  "timestamp": "2026-11-30T10:00:00.000Z",
  "data": { "webhook": { "name": "Procurement" } }
}
```

A chat webhook gets a chat message instead: "This is a test message from Adiutor for the webhook “Procurement”. It works." Tests are signed like every delivery. Tests and deliveries sent again share a limit of 20 per staff Admin per hour.

## The chat format

A **Chat message** webhook gets a small JSON object with one field, `text`, which Slack, Google Chat, Mattermost and Discord (with its Slack-compatible address, ending in `/slack`) show as it is.

- **What the message holds.** A heading with the request's reference and title, one sentence per event, and the request's link on a line of its own.
- **Language.** The staff's default language, not each reader's.
- **Texts are shortened.** A reply, note or description is cut to 300 characters at a word, with an ellipsis, as plain text: its formatting, link addresses and images are left out.
- **Length.** The whole message stays within about 3,000 characters. When more events don't fit, it ends with a line such as "And 2 more changes." before the link.
- **What someone wrote can't ping or format.** `<` and `>` become `‹` and `›`, every `@` is followed by an invisible joiner so `@here` or `@channel` don't ping anyone, and image and link markup is broken up. An address written out in full stays one, and a chat app may show a preview of it.

For the request in the example above, a chat webhook gets:

```text
AD-6: Checkout shows an error after paying
Morgan Manager replied: Fixed in the latest release. Please try paying again.
Morgan Manager proposed a solution.
https://adiutor.dev/requests/AD-6?entry=019a0000-0000-7000-8000-0000000000e1#entry-019a0000-0000-7000-8000-0000000000e1
```

The sentences, by event:

| Kind                     | Sentence                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Raised                   | "Avery Alpha raised this request: " and the excerpt.                                                                                                                                                                                                                                                                                                                                             |
| Reply                    | "Morgan Manager replied: " and the excerpt.                                                                                                                                                                                                                                                                                                                                                      |
| Note                     | "Morgan Manager added an internal note: " and the excerpt.                                                                                                                                                                                                                                                                                                                                       |
| Status                   | "Morgan Manager proposed a solution.", "... approved the solution.", "... didn’t approve the solution.", "... marked this request as done.", "... cancelled this request.", "... reopened this request.", or "Morgan Manager changed the status from In progress to Waiting for the company."                                                                                                    |
| Assignee                 | "Alex Admin assigned Morgan Manager to this request." or "... removed Morgan Manager from this request." Once the staff member's account is gone: "... assigned a staff member to this request." or "... removed a staff member from this request."                                                                                                                                              |
| Title, type and priority | "Alex Admin changed the title from “Old” to “New”.", "... changed the type from Support to Bug.", "... changed the priority from Normal to High."                                                                                                                                                                                                                                                |
| Missed deadlines         | "This request missed its response deadline." or "This request missed its resolution deadline."                                                                                                                                                                                                                                                                                                   |
| Logged time              | "Morgan Manager logged 1 h 15 min that Sam Support worked on Mon, Nov 30, 2026: " and what was done. "... changed time logged for Mon, Nov 30, 2026 to 45 min: ..." or "... removed 45 min logged for Mon, Nov 30, 2026: ...". Time that doesn't count ends in "(not counted)" before what was done, except on an internal request.                                                              |
| Tags                     | "Morgan Manager added the tag Billing to this request." or "... removed the tag Billing from this request."                                                                                                                                                                                                                                                                                      |
| Fields                   | "Morgan Manager changed Environment from Staging to Production.", "... filled in Order number: 4500012345." or "... cleared Environment." A long text is only said to have changed: "... changed Root cause."                                                                                                                                                                                    |
| Related requests         | "Morgan Manager linked this request to AD-9: Payment provider times out." or "... removed the link between this request and AD-9: Payment provider times out." Once the other request is gone: "... linked this request to a request that’s gone." A merge: "... merged this request into AD-9: Payment provider times out." or "... merged AD-9: Payment provider times out into this request." |
| Ratings                  | "Avery Alpha rated this request 4 stars out of 5.", "... changed the rating of this request from 4 to 5 stars." or "... changed the comment of this request’s rating (5 stars)." The comment itself isn't sent in a chat message.                                                                                                                                                                |

## Headers

Every delivery, of either format, is signed as the [Standard Webhooks](https://www.standardwebhooks.com) specification describes. These headers come with it:

| Header              | Value                                                                                                                                                                                     |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `webhook-id`        | The delivery's ID, the same on every attempt, so you can drop one you already have.                                                                                                       |
| `webhook-timestamp` | When this attempt was sent, in whole seconds since 1970. Refuse an old one as a replay; 5 minutes is usual.                                                                               |
| `webhook-signature` | `v1,` and the base64 HMAC-SHA-256 of the `webhook-id`, the `webhook-timestamp` and the body, joined with dots, keyed with the signing secret's bytes: the base64 after `whsec_`, decoded. |
| `content-type`      | `application/json`.                                                                                                                                                                       |
| `user-agent`        | `Adiutor`.                                                                                                                                                                                |

The signing secret starts with `whsec_`, is made by Adiutor and is shown once, when the webhook is added or its secret renewed. [Verifying webhooks](/settings/verifying-webhooks/) shows how to check a signature, with the specification's libraries or by hand.

## Timeouts, answers and retries

Adiutor sends one `POST` per attempt and then judges the receiver by its status code alone. It reads at most 4 KB of the answer and never keeps it.

- **Delivered** means any `2xx` status.
- **Timeouts.** An attempt gives up after 3 seconds when the connection doesn't open, and after 10 seconds in all. Answer quickly and do the work afterwards.
- **Redirects** are never followed. A `3xx` answer is a failure.
- **Any other answer** (`4xx`, `5xx`), and an attempt that can't connect, can't find the host, can't trust its certificate or is refused for pointing inside Adiutor's own network, is a failure too.

A failed attempt is tried again, the same delivery with the same `webhook-id`. Each wait counts from the attempt before:

| Attempt | Sent                                                   |
| ------- | ------------------------------------------------------ |
| 1       | At the run of the background jobs that sends the news. |
| 2       | 5 minutes after attempt 1.                             |
| 3       | 30 minutes after attempt 2.                            |
| 4       | 2 hours after attempt 3.                               |
| 5       | 8 hours after attempt 4.                               |
| 6       | A day after attempt 5.                                 |

While a webhook is failing, a new delivery's first attempt waits 5 minutes too, so a receiver that's down doesn't hold up the other news. That is six attempts over about a day and a half. After the sixth the delivery is given up and shows **Failed**. Each retry reads the news afresh and sends only the events and types the webhook still chooses, so unticking **Internal notes** stops notes at once. A delivery with nothing left is **Cancelled**.

### Being turned off

A webhook turns itself off, and nothing more is sent to it, when:

- **every attempt has failed for 3 days**, counted from the first failure after the last delivery the receiver took;
- **its receiver answers `410 Gone`**, which means it's gone for good: at once, on that attempt;
- **its address or signing secret can't be read any more**, for instance after an old auth secret was dropped.

Turning off cancels the deliveries still waiting, records it in the audit log, and emails every active staff Admin: "The webhook “Procurement” was turned off", with the reason. Its page then says why: **Off: kept failing**, **Off: receiver gone** or **Off: can’t be read**. A staff Admin turns it on again once the receiver works. After **Off: can’t be read**, they first enter its address again and renew its secret, then turn it on. A webhook that is turned on again then starts with a clean slate, and what happened while it was off isn't sent.

## The delivery log

A webhook's page lists its **Deliveries** of the last 30 days, newest first. Older ones are deleted. Each shows what it told of, its status, its attempts, the receiver's last status or how the last attempt failed, and when the next one is due. Never what was sent, or what the receiver answered.

| Status    | Meaning                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------ |
| Sending   | Waiting for its first attempt, or for the next one.                                                          |
| Delivered | The receiver answered with a `2xx` status.                                                                   |
| Failed    | No attempt worked and none follows: all six failed, or a failure turned the webhook off. A test that failed. |
| Cancelled | The webhook was turned off, or nothing the delivery told of is still wanted or still there.                  |

The reason for a failed attempt reads one of: "No answer within 10 seconds.", "Its host name can’t be found.", "Its address is inside this server’s own network.", "The connection was refused or broke off.", "Its certificate or encryption can’t be trusted.", "It answered with a redirect (302), which webhooks never follow.", "It answered 500." or "Its address or secret can’t be read any more."

**Send again** gives a delivery that is over one more attempt at the next run, with the same `webhook-id`. It's offered only for a webhook that's on, never for a test.

## Addresses

A webhook's address must be `https://` in production, without a user name or password. Adiutor never sends to its own network: an address that is, or resolves to, a private, loopback, link-local or other reserved address is refused when it's saved and on every connection. Whoever runs the server can allow a network of their own with `WEBHOOK_ALLOWED_NETWORKS`, described in [Environment variables](/reference/environment-variables/).

## Related

- [Webhooks](/settings/webhooks/): adding, changing and turning off webhooks
- [Verifying webhooks](/settings/verifying-webhooks/)
- [Environment variables](/reference/environment-variables/)
- [Statuses](/reference/statuses/)
- [Roles and permissions](/reference/roles-and-permissions/): who may manage webhooks
