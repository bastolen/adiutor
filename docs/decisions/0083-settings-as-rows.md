# 0083. Settings as rows, on five tabs

- **Status:** Accepted
- **Date:** 2026-12-13
- **Supersedes:** [0055](0055-four-settings-tabs.md)

## Context

[Decision 0055](0055-four-settings-tabs.md) grouped Settings into four tabs and made every new
setting a card on one of them. Each feature since then added its card, until there were 27, 11 of
them on Requests, and nearly every one held a form that was always open: a title, an explanation, a
field, a hint and a Save button of its own. The pages were long, what was set couldn't be seen at a
glance, and the lists used week to week sat between forms used once. The lists themselves worked
well: each item shows what it is, and a dialog changes it.

## Decision

How the tabs look is in [Companies, users and roles](../companies-and-roles.md#staff-screens), and
how a row works in [Design](../design.md#settings).

- **A setting is a row with its value,** and **Edit** opens its form in a dialog, with the long
  explanation there. What's only on or off has **Turn on** or **Turn off** on the row instead, and
  turning off asks first. [Decision 0095](0095-a-time-format-for-the-platform-and-each-person.md) adds
  a toggle on the row for a choice between two short values.
- **Second actions sit on the row** (Remove for the logo, Turn off for incoming mail, setting up the
  storage's folder), never in the dialog, so no dialog opens above another.
- **What the server's environment chooses** shows its value and says so, with **View** for the
  details where there are more, and no Edit.
- **Five tabs:** General, Staff, Requests, **SLAs** and Integrations. SLAs have a tab of their own,
  with the business hours and closed days that only they use.
- **What goes where:** one value or a few that belong together is a row, in the card of its group
  (Basics, Branding, Working time, Email, Attachments, API). Things staff Admins add
  and remove are a list in a card of their own (request types, fields, tags, shared replies, SLAs, webhooks).
  A new card only for a new list or a group that fits none of these, and a new tab only for a group
  that fits none of the five.
- **Integrations is only for other systems that work with Adiutor:** the webhooks and the API. Email
  is on General, the tab Settings opens on, since nobody can sign in with a link until there's a
  mail server. Attachments are on Requests, as files are attached to requests, and where they're
  kept stays with them, since attaching needs it.
- **Inviting staff is a button on the People card,** since it's an action and not a setting. The open
  invitations and invite links stay cards: a company's Members page shows the same ones.
- **The account's pages follow it too** (Profile, Preferences and Security): what has a value is a row,
  and passkeys, two-step verification, connected accounts and access tokens, which are lists or
  take several steps, stay cards, as does deactivating the account, which can't be undone lightly. Emails already sent link to
  its cards, so those keep their former anchors (`Card`'s `formerIds`).
- **The old addresses aren't redirected,** as 0055's no longer are. Links in emails, and the returns
  from confirming it's you, point at a card's anchor: `#email-settings` for both the mail server and incoming
  mail.

## Consequences

- A setting takes one more press to change, and everything set can be read without opening anything.
- A setting that needs a recent confirmation asks for it before its dialog opens, so nothing typed
  is lost on the way to the step-up page. When the confirmation runs out while the dialog is open,
  what was typed is lost, as it already was for webhooks.
- A dialog can't be closed while it saves, so the answer of a mail server's test, which can take 20
  seconds, is never missed.
- A form in a dialog starts afresh each time it opens, so it needs no care to empty a password or
  put a select back after a save.
- Links in emails sent before this, to `#mail-server` and `#incoming-mail`, open the tab at its top.

## Alternatives considered

- **Eight tabs with the cards regrouped:** shorter pages, but the same open forms, and more tabs
  than fit beside each other.
- **A sixth tab, "Email and files":** shorter pages, but one name for two unrelated things, and the
  mail server behind a later tab.
- **A sidebar of sections instead of tabs:** refused in 0055, and for five tabs still a second kind
  of navigation for one page.
- **Forms that unfold in their row:** what's below jumps, and several half-filled forms can be open
  at once.
