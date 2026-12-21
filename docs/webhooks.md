# Webhooks

Back to the [documentation](README.md).

A webhook is an address Adiutor sends what happens to requests to: a system of the staff's own (a
procurement tool, a script, an automation service) as signed JSON, or a chat channel as a message.
Why it works this way is in [decision 0046](decisions/0046-webhooks.md).

## Who sets them up

The staff who manage request types (`staff:manage`: staff Admins) add, change, turn off and on and
remove webhooks, and renew their signing secrets, on **Settings › Integrations**
(`/admin/settings/integrations#webhooks`; the services in `src/server/webhooks/manage.ts`). The **Webhooks** card lists each
webhook with whether it's on (or why it's off), its format, the host it sends to, its request
types and its events; **Add webhook** opens a dialog with its fields, after the Admin confirms it's
them when they haven't in the last 15 minutes, and then shows its signing secret once.

A webhook's own page (`/admin/settings/webhooks/[webhookId]`, its name links there, with the
Integrations tab current) shows its details as rows
([decision 0083](decisions/0083-settings-as-rows.md)): whether it's on, with **Turn off** (asks first,
since what happens meanwhile is never sent) or **Turn on**; where it sends and what, changed in one
dialog with the card's **Edit** (the same fields, its address empty to keep the saved one); and its
signing secret, with **Renew secret** (the new one shown once). A notice above the card says why
Adiutor turned it off by itself. Editing, renewing and turning on ask the Admin to confirm it's them
first, and come back to the card. Below it, its deliveries of the last 30 days, newest first, with
**Send a test** and **Send again** (see [Tests and sending again](#tests-and-sending-again)), and a red
card with **Remove** (asks first, then goes back to the list). The page's title never names the webhook. Nobody else
sees them, and a staff member signed in as a user can't change them
([decision 0028](decisions/0028-request-work-while-signed-in-as-a-user.md)).

A webhook has:

- **A name**, which the staff choose (at most 80 characters, by the rules for names, since the
  email that tells the staff Admins it was turned off quotes it).
- **An address**, `https://` in production (see [Addresses](#addresses)). It's a secret too: a chat
  app's address carries its token. It's stored sealed and never shown again; Settings shows its
  host. Left empty when the webhook is changed, it keeps the saved one.
- **A format:** signed JSON, or a chat message.
- **The request types it covers:** all of them, new ones too, or the ones chosen.
- **Its events**, at least one: a request raised, a reply (a solution included), a status change,
  a staff member assigned or removed, a change of title, type or priority, an internal note, a
  missed deadline (offered once there is an SLA, `slasInUse`), a tag put on or taken off, a custom field filled in, changed or cleared, a link
  to another request made or removed or a duplicate merged (related requests), and, while logging
  time is on, logged time (see
  [Logged time](hours.md#webhooks)). Internal notes go only to the webhooks that choose them,
  logged time likewise, priorities only to the webhooks that choose changes of title, type and
  priority (those changes, and the request's priority in every JSON delivery, see [JSON](#json)),
  and tags only to the webhooks that choose them (their changes, and the request's tags in every
  JSON delivery; [decision 0073](decisions/0073-tags-are-the-staffs.md)), custom fields only to
  the webhooks that choose them (their changes, the staff's own fields too, and the request's fields
  in every JSON delivery; [decision 0078](decisions/0078-custom-fields.md)), and related requests
  likewise ([decision 0077](decisions/0077-related-and-merged-requests.md)). They go wherever the
  webhook sends, so choose them only for a place that the staff alone read.
  Every webhook also gets the internal requests, the staff's own
  ([decision 0048](decisions/0048-internal-requests-have-no-company.md)), so a webhook is for a
  place that the staff alone read in any case; Settings says so beside the events. While logging
  time is off, Settings neither offers nor shows logged time, and a webhook keeps the choice it
  had (`listWebhookEvents`).
- **A signing secret** (`whsec_` and 32 random bytes), made by Adiutor, sealed, and shown once:
  when the webhook is added and when it's renewed. A renewed secret replaces the old one straight
  away.

## How news reaches a webhook

A webhook is a recipient of the news about requests, like a person on a request
([decision 0031](decisions/0031-emails-about-requests.md)), through the same queued job:

- **Who hears of what** is decided in one place, `tellWebhooks` (`src/server/requests/tell-webhooks.ts`),
  in the transaction of each change: a webhook that's on hears of the events it chose, on the request
  types it covers, whoever made the change. A change of type reaches the webhooks of the type it
  had and of the type it got, each once. Each piece of news is a `request-update` job for the
  webhook, holding IDs only (the request, the webhook, the type that matched, the event and the
  entry).
- **One delivery per tick:** the jobs of one webhook about one request share a batch key, so a reply
  and the status change it brought, or three replies in five minutes, go out as one delivery with
  their events in order (`deliverWebhookNews` in `src/server/webhooks/deliver.ts`).
- **Checked again when it's sent:** news for a webhook that's off or gone, that no longer chooses
  the event or covers the type the news was queued for, about an entry that's gone, or about
  logged time while logging time is off, is skipped.
- **The first attempt** is made by the job, straight away; the delivery is recorded with the IDs of
  what it tells of (`webhook_delivery`), its result and the receiver's status, never its answer. A
  receiver that fails is recorded, never thrown: it fails no job and records no error in the app.
  The delivery is stored together with its first attempt queued for 5 minutes later, as a safety
  net: if the attempt the job makes never records (the database failed, the process died), the
  queued one makes it, under the same `webhook-id`, instead of the batch running again and
  sending the news as a second delivery. An attempt goes on only while the delivery is still at
  the attempt before it, and records only if that still holds, so the safety net does nothing once
  the first attempt recorded, and an attempt run twice never records twice. Deliveries are kept
  for 30 days (the `retention` job, see [Background jobs](jobs.md#the-jobs)). When a request is
  deleted for good ([decision 0099](decisions/0099-permanent-deletion.md)) its deliveries stay, as
  the record of what was sent, without their request (`request_id` becomes empty), and the ones
  still waiting are cancelled. A webhook isn't told of the deletion.
- **A failing receiver doesn't hold up the emails:** the batch that makes the first attempt also
  sends the emails about requests, so while a webhook is failing (`failing_since` is set) the job
  only stores its delivery and leaves the first attempt to the queued one. An attempt gives up
  after 3 seconds when the connection doesn't open, and after 10 in all.
- **At least once:** an attempt that sent but couldn't record is sent again with the same
  `webhook-id`, and a `request-update` job that couldn't be noted as done before its delivery was
  stored is run again, as an email can arrive twice. A receiver drops what it already has by
  `webhook-id` or an event's `id`.

## Retries and turning off

A receiver that doesn't take a delivery (anything but a `2xx` answer, no answer within 10 seconds,
a redirect, an address that can't be reached) is tried again, the same delivery with the same
`webhook-id`, 5 minutes, 30 minutes, 2 hours, 8 hours and a day after the attempt before
(`WEBHOOK_RETRY_MINUTES` in `src/lib/webhooks.ts`): six attempts over about a day and a half. Each
later attempt is a `webhook-delivery` job of its own, queued for when it's due, and every attempt
reads the news afresh, so a text edited meanwhile goes out as it is by then. It also sends only
what the webhook still wants: each piece of news is stored with the request type it was queued
for, and an event or a type a staff Admin unticked since is left out (a delivery with nothing left
is cancelled), so unticking internal notes stops them at once. It goes to the webhook's address as
it is then. After the sixth, the delivery is given up (`failed`).

These are the delivery's own attempts, not the queue's: the queue retries a job only when it throws,
on one schedule for every kind, recording an error in the app each time and alerting the staff
Admins once it gives up, and a receiver that's down is no fault of Adiutor's. A delivery's job throws
only for Adiutor's own faults (the database), and the queue then tries it again as it would any
job. On the Jobs page a refused delivery counts as done; the webhook's deliveries show what
happened.

A webhook turns itself off (`src/server/webhooks/deliver.ts`):

- **after three days of nothing but failures** (`WEBHOOK_FAILING_DAYS`): every attempt since the
  last one a receiver took has failed (`webhook.failing_since`), so a receiver that's been gone for
  days doesn't keep a queue of attempts going;
- **at once when its receiver answers `410 Gone`**, as the Standard Webhooks specification
  describes for a receiver that's gone for good;
- **when its address or secret can't be read any more** (an old auth secret was dropped).

Turning off cancels what was still to be delivered to it, records `webhook_turned_off` in the audit
log with why (by nobody: Adiutor did it), and emails every active staff Admin
(`webhook-turned-off`, in their language, naming the webhook and why, never its address). A staff
Admin turns it on again once its receiver works; it then starts with a clean slate, and what
happened while it was off isn't sent.

## Tests and sending again

The staff who manage webhooks see a webhook's deliveries of the last 30 days, newest first: what
each told of (its events and request), its status, its attempts, the receiver's last status or how
the last attempt failed, and when the next one is due (`listDeliveries` in
`src/server/webhooks/history.ts`), never what was sent or what the receiver answered.

- **A test** (`sendTestEvent`) is sent while the Admin waits, at most 10 seconds, and the page says
  how it went: `webhook.test` with the webhook's name, or a chat message from the staff, by their
  name (`staff.name`), saying it works. A
  webhook that's off can be tested, to check it before turning it on. It's recorded among the
  deliveries, and never counts towards turning the webhook off. It's sent from the request rather
  than queued, an exception to [decision 0018](decisions/0018-background-jobs-in-postgres-with-one-tick.md)
  that [decision 0046](decisions/0046-webhooks.md) records: a queued test could wait minutes for a
  tick.
- **Send again** (`resendDelivery`) gives a delivery that's over (delivered, failed or cancelled)
  one more attempt at the next tick, with the same `webhook-id`, whatever it had before; once its
  own attempts ran out, no further ones follow by themselves. Only for a webhook that's on, and
  never a test.
- Both connect to an address, so they share a limit: 20 per staff Admin per hour
  (`webhookSendsPerUser`).

## What's sent

What a webhook is told is read when it's sent (`readWebhookNews` in
`src/server/requests/read-webhook-news.ts`), like an email about a request: the request as it is by
then, and its events in the order they happened. People are named as the request's page names them:
their own name, or their side's (the company's name, the staff's name) once their account is gone.
The people a text mentions are "@" and their name. Never an email address, a user ID, a link that
signs anyone in, or who did something while signed in as someone else
([decision 0028](decisions/0028-request-work-while-signed-in-as-a-user.md)). Every event says how it came,
`via`: `email`, `api` (a token, [decision 0082](decisions/0082-changes-through-the-api.md)) or
`null` for a change made on a page or by Adiutor itself.

### JSON

The Standard Webhooks shape, `{ type, timestamp, data }` (`jsonBody` in
`src/server/webhooks/formats.ts`):

```json
{
  "type": "request.updated",
  "timestamp": "2026-11-25T10:05:00.000Z",
  "data": {
    "request": {
      "id": "019abcde-…",
      "number": 142,
      "reference": "AD-142",
      "title": "The printer is broken",
      "status": "proposed",
      "type": { "key": "bug", "name": "Bug" },
      "priority": "high",
      "company": { "id": "019abcde-…", "name": "Adiutor" },
      "url": "https://adiutor.dev/requests/AD-142?entry=019abcdf-…#entry-019abcdf-…",
      "raisedAt": "2026-11-25T09:12:00.000Z",
      "lastActivityAt": "2026-11-25T10:00:00.000Z"
    },
    "events": [
      {
        "type": "reply",
        "id": "019abcdf-…",
        "at": "2026-11-25T10:00:00.000Z",
        "by": { "name": "Ann Admin", "side": "staff" },
        "via": null,
        "text": { "format": "markdown", "text": "Fixed it, see @Sam Support's note." }
      },
      {
        "type": "status",
        "id": "019abce0-…",
        "at": "2026-11-25T10:00:00.000Z",
        "by": { "name": "Ann Admin", "side": "staff" },
        "via": null,
        "from": "in_progress",
        "to": "proposed"
      }
    ]
  }
}
```

- **The request:** its status, priority and type key are the values Adiutor stores (`open`,
  `todo`, `in_progress`, `waiting`, `proposed`, `done`, `cancelled`; `low`, `normal`, `high`), its
  link opens its page at the first event that has a place there. Its `priority` is there only for
  a webhook that chooses changes of title, type and priority (`details`), like the example's;
  priorities are only for the staff, so for every other webhook the field is left out, on every
  attempt (`readWebhookNews` reads the webhook's events as they are when it's sent). Its
  `company` is `null` for an internal request, the staff's own, which has none
  ([decision 0048](decisions/0048-internal-requests-have-no-company.md)); a webhook is told about
  internal requests like any other. Its `tags`, each a `key` and a `name`, sorted by name, are
  there only for a webhook that chooses tags (`tags`), for the same reason: tags are only for the
  staff. Its `fields`, its active custom fields by key, each with its value typed as in a `fields`
  event (`null` when it isn't filled in), the staff's own fields too, are there only for a webhook
  that chooses fields (`fields`), for the same reason.
- **The events**, each with an `id` (the entry of the request's history; the request's for
  `raised`), `at` and `by` (a name and a side, `company` or `staff`):
  - `raised`: the request was raised, with its description as `text`;
  - `reply` and `note`: a reply or an internal note, with its `text` as it is now (`format`
    `markdown`, or `plain` for a text written before Markdown);
  - `status`: `from` and `to`; a solution is a reply followed by a status change to `proposed`;
  - `assignee`: `change` (`assigned` or `unassigned`) and `person`, the staff member's name (`null`
    once their account is gone);
  - `details`: `field` (`title`, `type` or `priority`), `from` and `to` (a type as its key and
    name);
  - `deadline`: one of the request's SLA deadlines was missed (decision 0061), with `deadline`
    (`response` or `resolution`) and no `by`: nobody did it. A webhook gets it only once it
    chooses it, so the webhooks from before it don't. Settings offers it only once there is an
    SLA, since no deadline can be missed before.
  - `time`: someone logged, changed or removed time (decision 0066), with `change` (`logged`,
    `changed` or `removed`) and `time`, the entry as that change left it (for a removal, as it was
    when it was removed): its `id` and `version` (from 1; keep the highest), `worker` (the name of
    the staff member who worked it, `null` once their account is gone), `day` (`YYYY-MM-DD`),
    `minutes` as typed, `rounding`, `roundedMinutes` (what it counts as), `counts`, `shown`
    (whether the company sees it although it doesn't count) and `description`. A webhook gets it
    only once it chooses it, and nothing about it while logging time is off.
  - `tags`: someone put a tag on the request or took one off (decision 0073), with `change`
    (`added` or `removed`) and `tag`, its `key` and its `name` as it is when it's sent. A change of
    several tags is an event per tag. A webhook gets it only once it chooses it.
  - `fields`: someone filled in, changed or cleared a custom field (decision 0078), with `field`
    (its `key`, its `name` as it is when it's sent, its `kind` and `staffOnly`, whether only the
    staff fill it in) and `from` and `to`, typed by the kind: a text (a long text whole), a number
    as a JSON number with every digit of its written form (up to 15 digits and 4 decimals: a
    receiver that reads it as a 64-bit float may round the longest), a day as `YYYY-MM-DD`, `true`
    or `false`, or the chosen options as a list of `key` and `name` (as it is when it's sent), in
    the field's order; `null` when it wasn't filled in, or was cleared. A change of several fields
    is an event per field; values filled in when the request is raised are no event, but are in
    the request's `fields`. A webhook gets it only once it chooses it, the staff's own fields
    included.
  - `links`: someone linked the request to another one or removed their link, or merged one of
    the two into the other as a duplicate (decision 0077), with `change` (`linked`, `unlinked`,
    `merged_into` on the duplicate or `merged_from` on the original) and `request`, the other
    request's `id`, `number`, `reference` and `title` as it is when it's sent (`null` once it's
    gone, deleted with its company). Both requests get the event; a merge also sends the
    duplicate's `status` event, to `cancelled`. A webhook gets it only once it chooses it, and
    hears of it by the type of the request the news is about: it names the other request whatever
    that one's type.
  - `ratings`: someone at the company rated the request or changed its rating (decision 0079),
    with `stars` (1 to 5), `previous` (the stars it replaced, `null` for a first rating) and
    `comment`, the rating's comment as it is when it's sent (`null` for none). A webhook gets it
    only once it chooses it, and nothing about it while ratings are off.
- **A test** is `{ "type": "webhook.test", "timestamp": "…", "data": { "webhook": { "name": "…" } } }`.

### Chat

A `{"text": "…"}` message, which Slack, Google Chat, Mattermost and Discord's Slack-compatible
address (`…/slack`) take as it is, in Adiutor's default language (`chatBody`): the reference and
title, a sentence per event (the `webhooks` catalogue), up to 300 characters of each text, and the
link on a line of its own. Logged time is said as the request's history says it, with who made the
change, the time it counts as, the day, "(not counted)" when it doesn't count (never on an internal
request), and what was done; a tag by its name ("Ann Admin added the tag Billing to this
request."); a custom field as the history says it ("Ann Admin changed Version from 2.1 to 2.2."),
with a number and a day as the language writes them, yes or no in its words and options by their
names, and a long text only said to have changed ("Ann Admin changed Root cause."); a link or a
merge by the other request's number and title ("Ann Admin linked this request to AD-12: The
printer is broken.", "Ann Admin merged this request into AD-12: The printer is broken."). A text is shortened to its words: its formatting, links' addresses and
images are left out. What someone wrote can never form a chat app's markup: `<` and `>` become `‹`
and `›` (so no `<!here>`, `<@id>` or `<users/all>`), every `@` is followed by a word joiner (so
no `@here`, `@channel`, `@everyone` or a mention of anyone), `![` is broken up (so no image
loads), and so is a `]` before `(`, `[` or `:` (so no Markdown link, which Mattermost and Discord
show as its words, hides where it goes). An address written out in full stays one, and a chat app
may show a preview of it. A delivery with more events than fit in 3,000 characters says how many more there were.

## Changes are security changes

A webhook sends request texts out of Adiutor, so a stolen staff Admin session could use one to read
along:

- **A recent second step:** adding, changing, renewing the secret and turning on need the Admin's
  second step from the last 15 minutes (`confirmation_required`). Turning off and removing don't:
  they send less.
- **Rate-limited:** 30 changes per staff Admin per hour (`webhookChangesPerUser`), and 20 tests and
  deliveries sent again (`webhookSendsPerUser`).
- **In the audit log** (Companies and staff): `webhook_added`, `webhook_changed` (with what
  changed, and the host an address replaced), `webhook_secret_renewed`, `webhook_turned_off` (with
  why), `webhook_turned_on` and `webhook_removed`, each with the webhook's name and host, never its
  address or secret.
- **Turning off** cancels what was still to be delivered. **Turning on** needs an address and a
  secret that can still be read, starts with a clean slate (no days of failures behind it), and
  sends nothing of what happened meanwhile.

## Addresses

A webhook never reaches Adiutor's own network: an address that is, or resolves to, a private,
loopback, link-local, shared or reserved address is refused when it's saved and on every connection
(`src/server/webhooks/address-guard.ts`; how, and why, is under
[Webhooks' addresses](security-measures.md#webhooks-addresses)). An operator can allow a network of
their own with `WEBHOOK_ALLOWED_NETWORKS` (see [Webhooks to your own network](https://docs.adiutor.dev/self-hosting/overview/#webhooks-to-your-own-network) in the guide).

## Secrets

The address and the signing secret are sealed with the auth secret (`src/server/sealed-secrets.ts`,
Better Auth's `symmetricEncrypt` with the versioned secrets), so
[Rotating the auth secret](https://docs.adiutor.dev/self-hosting/secrets-and-incidents/#rotating-the-auth-secret) in the guide holds for them: keep an old
version while webhooks sealed with it are left. One that can't be read any more is turned off,
until it's given its address again and a new secret.

## Verifying a delivery

Every delivery is signed as the [Standard Webhooks](https://www.standardwebhooks.com)
specification describes, with three headers:

- `webhook-id`: the delivery's ID, the same on every attempt, so a receiver can drop one it already
  has;
- `webhook-timestamp`: when this attempt was sent, in seconds since 1970, so a receiver can refuse
  an old one as a replay (5 minutes is usual);
- `webhook-signature`: `v1,` and the base64 HMAC-SHA-256 of `<webhook-id>.<webhook-timestamp>.<body>`,
  keyed with the secret's bytes (the base64 after `whsec_`).

The specification's libraries check all three. By hand, compare in constant time and use the body
exactly as received.
