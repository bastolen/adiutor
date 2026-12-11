# 0080. The search finds what's written, as each reader may read it

- **Status:** Accepted
- **Date:** 2026-12-11

## Context

The search box on the list and the board of requests found a request only by its title or its
number. What people remember of a request is often a word from its description or a reply: an
order number, an error message, a name. Searching those texts touches what a reader may read: a
company must never find a request through the staff's internal notes, or learn from a match what a
note says. The search has to stay fast on large histories, work the same in every language Adiutor
offers, and run on any Postgres an operator brings, managed ones included.

## Decision

How it works is in [Requests](../requests.md#search). The choices behind it:

- **Postgres full-text search, the `simple` configuration.** No stemming, so every language
  behaves the same and nothing is matched that wasn't typed; each word matches from its start, so
  the list narrows as people type. A word of two characters matches only whole, which keeps the
  index's prefix scans small. Every word must be in one text (the title, the description, one
  reply or one internal note), so a match is something one person wrote, and the excerpt can show
  it.
- **Accents are folded with Postgres's own `normalize()`,** then the combining marks removed, in
  the indexed expression and the query alike (`searchVector` in `src/db/search.ts`): "informacion"
  finds "información". The `unaccent` extension isn't on every managed database, and an
  expression index needs immutable functions, which `normalize()` and `regexp_replace()` are.
- **GIN expression indexes, no stored column:** on the title, the description and the written
  entries (a partial index on replies and notes). A mention's marker is taken out in the
  expression, so a person's mention ID is never a word to find. The query names the kinds of
  entry as literals, so the partial index covers it.
- **Each reader searches only what they may read,** decided in the service
  (`src/server/requests/search.ts`): replies for everyone, internal notes only with
  `requests:view-internal`, within the requests the list shows them anyway. Only the current texts
  count: the versions an edit kept (`request_text_version`) are the staff's record, never
  searched.
- **The list says where it found a request** when that's outside its title and number: "In a
  reply by Ann Smith:" and a short excerpt with the words marked. The excerpt is built from the
  stored text in code, as text (`excerptAround` in `src/lib/requests/search.ts`), never with
  `ts_headline` or as HTML: the page renders its parts, and a mention shows as "@", naming nobody.
- **Custom field values and tag names aren't searched** for now: the filters cover tags, and a
  field's values can be added to the same pattern later.

## Consequences

- People find requests by what was said in them, in any language, without the operator installing
  an extension.
- A new kind of written entry, or a new kind that only the staff see, follows
  `WRITTEN_ENTRY_KINDS` and `STAFF_ONLY_ENTRY_KINDS`; the index's kinds come from the first, and a
  migration rebuilds it when they change.
- The indexes cost some space and some time on every write of a text.
- Changing the indexed expression means a migration that rebuilds the indexes, and the queries
  change with it, as both come from `searchVector`.
