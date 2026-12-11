# 0074. Saved replies: personal and shared, filled in for the request

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

The staff give the same answers again and again: a welcome, the steps to reset a printer, a
note that a request is closed. They want to keep such a text and put it into a reply or an
internal note with one choice, with the name of whoever raised the request, their own name and
the request's number filled in. Some answers are one person's way of writing, others the whole
staff's. A text the staff keep must never let someone at a company learn anything, and must not
undo the rules for mentions ([decision 0023](0023-mentions-as-markers-to-rows.md)) or attachments
([decision 0044](0044-attachments.md)).

## Decision

How it works is in [Requests](../requests.md#saved-replies). The choices behind it:

- **One table, two kinds:** a row of `saved_reply` with an owner is that person's own; one
  without is shared. A person's own replies are read and changed only by them, staff Admins
  included; shared ones are read by everyone who works on requests (`mayUseSavedReplies`,
  `requests:manage`) and changed only with `staff:manage`.
- **Not request work:** keeping and reading replies is the staff member's own setting, so every
  service refuses while someone is signed in as them (`assertNotSignedInAs`), reads included: a
  staff member signed in as a colleague never sees the colleague's replies.
- **Placeholders filled in on the server:** `{{requester}}`, `{{me}}` and `{{number}}`, the same
  English words in every language, become the name of whoever raised the request (for one raised
  for someone, that person), the reader's own name and the request's number, by
  `listSavedRepliesFor`, which reads the request as its page does. Names go in as literal
  Markdown (`markdownLiteral`), so a name can't format, link or mention. A word in braces that
  isn't a placeholder stays as written, with a warning when the reply is stored.
- **No mentions, no files:** a mention in a stored reply becomes its plain text (`@Ann`), and a
  reply holds no attachments, keys or IDs. What's put in is typed text: the writer mentions and
  attaches as usual.
- **Put in by the editor:** `insertMarkdown` parses the text as a paste does and puts it in at
  the cursor (in a block of code as text), as one step that can be undone.
- **Audit for shared replies only:** adding, changing and removing a shared reply is a staff
  setting and recorded (`saved_reply_added`, `saved_reply_changed`, `saved_reply_removed`, with
  the title); a person's own replies are their notes and aren't.
- **Small lists:** at most 200 replies per person and 500 shared, so the picker loads them all
  and searches in the browser; changes take a rate limit (60 an hour).
- **One text, no languages:** a reply is written in whatever language its writer chose.

## Consequences

- Using a reply sends nothing of its own: the reply or note it went into is sent as usual, with
  its history, emails and webhooks.
- Editing or removing a saved reply never changes a text it was put into.
- A person's replies go with their account when it's deleted.

## Alternatives considered

- **Placeholders filled in by the browser:** the page would need the requester's name and the
  number in the editor, and the rules for names would live in two places.
- **Replies per language:** most staff write in one language; a reply per language would double
  the work for a choice nobody asked for.
- **Mentions kept in replies:** a stored marker points at a request's people, which a reply
  doesn't have.
