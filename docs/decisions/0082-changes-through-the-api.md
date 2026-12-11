# 0082. Changes through the API

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The API ([decision 0081](0081-access-tokens-for-the-api.md)) reads. People's tools also want to act:
a form on a company's own site that raises a request, a script that replies when a build is done,
a timer that logs the time it measured. Every such change already has a service the pages use, with
its rules, its history entry, its emails and its webhooks; replies by email
([decision 0072](0072-replies-by-email-act-as-their-person.md)) already run those services as a person without a
session.

## Decision

- **A token with the `write` scope changes things through the same services,** as its owner:
  raising a request, replying (the staff may send a reply as the solution), changing the status,
  answering a solution, adding an internal note, and logging, correcting and removing time. The
  services decide everything, as for a page; the API only reads the body and maps the answer. Making
  a token that may change things is a choice in the same dialog, with the same confirmation.
- **A change through the API is marked.** Requests and entries store `via = 'api'` beside `'email'`,
  the request page shows "via the API", and the API and webhooks give `via`. A raise through the API
  fills in required custom fields as the page does; only a mail, which can't, skips them.
- **Bodies are JSON, bounded before they're parsed** (64 KiB), and writes have a limit of their own
  per token, on top of the services' limits per person, which the pages share.
- **A retried raise, reply, note or logged time counts once** with an `Idempotency-Key`: the first
  answer is stored per token and key in the change's own transaction, so a stored answer always
  means the change happened, and a repeat gets it back for 24 hours. A key sent again with another
  body is refused. Status changes, answers, corrections and removals need no key: repeating one
  changes nothing or is refused as a conflict.
- **Texts are Markdown only.** Mentions need a person's key, which the API doesn't give out yet, and
  files need an upload route for tokens; both come later.

## Consequences

- A tool can do what its owner can do on the pages, and everyone on a request hears of it the same
  way, with the history showing it came through the API.
- A leaked token with `write` can change what its owner can change, until it's revoked or expires;
  that's why `write` is a choice, never the default.
- Mentions and files through the API need their own decision when they come.
