# 0065. A link never has a user name or password before its host

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

A request's text links only whole `http` and `https` addresses
([decision 0021](0021-markdown-for-request-text.md)), and it's written by one side and read by the
other. An address may have a user name and a password before its host:
`https://adiutor.dev@docs.adiutor.dev/guide` goes to `docs.adiutor.dev`, with `adiutor.dev` as
the user name. Written out, the address is the link's own text, so readers see one host and are
sent to another. GitHub Flavored Markdown links `www.sam:secret@adiutor.dev` the same way. A password in a
shared text is also one that every reader of the request now has. A backslash before the `@` does
the same: the page writes it as `%5C`, part of the user name, so
`http://www.adiutor.dev\@docs.adiutor.dev`, which a browser reads as a path on `www.adiutor.dev`,
went to `docs.adiutor.dev`.

The editor already refused a user name for a `www.` address it linked while it was typed, but the
server linked it, so a text read differently in the editor and once it was sent.

## Decision

An address with a user name or a password before its host never links, anywhere a request's text
is shown: the page, emails, plain texts and the editor (`linkTarget` in
`src/lib/requests/text.ts`). The editor's Link dialog refuses such an address with a message of its
own. A link that has one shows as its text, as any other address that doesn't link; for an address
written out, that's the address itself.

Telling which host an address is on stays a separate step (`webAddress`), which reads an address
with a user name too. So such an address on Adiutor's host still counts as one of the staff's pages
(`isStaffPage`, `staffLinksAsLabels`), and is still taken out of a text the company reads: it never
links, but its path can hold an ID.

See [Requests](../requests.md#text) and
[Text people write](../security-measures.md#text-people-write).

## Consequences

- A text saved before this change with such a link shows it as text. Nothing stored changes.
- A link's address is checked in two steps, and code that asks where an address goes must pick the
  right one: `linkTarget` for whether it links, `webAddress` for which host it's on. Picking
  `linkTarget` to find the staff's pages would let an address with a user name keep its ID.
- The editor and the server agree on user names again, so a text reads the same while it's written
  and once it's sent.

## Alternatives considered

- **Refuse it only where the address is its own text** (written out, or in a plain text): a link
  with a text of its own can already name anything. But the address still shows in the browser's
  status bar and the Link dialog, and a user name has no use in a link someone shares.
- **Link to the address without its user name:** the link would no longer go where it was written
  to, while its text still named the other host.
- **Leave it as it was:** the text people see would keep naming a host the link doesn't go to.
