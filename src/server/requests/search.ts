/**
 * @file The search of what's written on requests (their titles,
 * descriptions, replies and, for the staff, internal notes) as SQL: the
 * query a search becomes and the conditions a list of requests is narrowed
 * by. The words go through the same expression as the indexes
 * (`searchVector` in `src/db/search.ts`): the `simple` configuration, accents
 * folded, stored mentions' markers left out, and each word matched from its
 * start, as people type (`searchQuery` in `src/server/search.ts`). Every
 * word must be in one text. Only the current texts are searched, never the
 * versions an edit kept (`request_text_version`).
 *
 * A reader without `requests:view-internal` is never matched by the text of
 * an entry only the staff see (`STAFF_ONLY_ENTRY_KINDS`): of the written
 * kinds, that's the internal note.
 */
import { type SQL, sql } from 'drizzle-orm';

import { request, requestEntry } from '@/db/schema';
import { searchVector } from '@/db/search';
import { STAFF_ONLY_ENTRY_KINDS, WRITTEN_ENTRY_KINDS, type WrittenEntryKind } from '@/lib/requests';

/**
 * The kinds of written entry a reader's search looks in: replies, and
 * internal notes only for readers with `requests:view-internal`.
 *
 * @param internal - Whether the reader sees what only the staff see.
 * @returns The kinds.
 */
export function searchedEntryKinds(internal: boolean): WrittenEntryKind[] {
  return WRITTEN_ENTRY_KINDS.filter(
    (kind) => internal || !STAFF_ONLY_ENTRY_KINDS.some((staffOnly) => staffOnly === kind),
  );
}

/**
 * The kinds as an SQL list of literals, so Postgres sees that the partial
 * index on written entries covers the condition (a parameter would hide it).
 * The kinds are fixed values from code, never input.
 *
 * @param kinds - The kinds.
 * @returns The list, e.g. `'comment', 'note'`.
 */
function kindList(kinds: readonly WrittenEntryKind[]): SQL {
  return sql.raw(kinds.map((kind) => `'${kind}'`).join(', '));
}

/**
 * Whether a request's title has every word of a search.
 *
 * @param query - The search's query (`searchQuery`).
 * @returns The condition.
 */
export function titleMatches(query: SQL): SQL {
  return sql`${searchVector(request.title)} @@ ${query}`;
}

/**
 * Whether a request's description has every word of a search.
 *
 * @param query - The search's query (`searchQuery`).
 * @returns The condition.
 */
export function descriptionMatches(query: SQL): SQL {
  return sql`${searchVector(request.description)} @@ ${query}`;
}

/**
 * Whether one of a request's replies (and, for readers with
 * `requests:view-internal`, its internal notes) has every word of a search.
 * Written as an `exists` on the request's own entries, so Postgres chooses
 * by how many requests the other conditions leave: for many, it reads the
 * index (`request_entry_body_search_idx`) once and looks each request up in
 * what it found; for a few (one company's), it reads only their entries
 * (`request_entry_request_idx`), never every entry of every company that has
 * the words.
 *
 * @param query - The search's query (`searchQuery`).
 * @param internal - Whether the reader sees what only the staff see.
 * @returns The condition.
 */
export function entriesMatch(query: SQL, internal: boolean): SQL {
  return sql`exists (select 1 from ${requestEntry} where ${requestEntry.requestId} = ${request.id} and ${requestEntry.kind} in (${kindList(searchedEntryKinds(internal))}) and ${searchVector(requestEntry.body)} @@ ${query})`;
}

/**
 * Whether one entry of the kinds a reader's search looks in has every word
 * of a search: for finding where a search found a request.
 *
 * @param query - The search's query (`searchQuery`).
 * @param internal - Whether the reader sees what only the staff see.
 * @returns The condition, on `request_entry`.
 */
export function entryMatches(query: SQL, internal: boolean): SQL {
  return sql`${requestEntry.kind} in (${kindList(searchedEntryKinds(internal))}) and ${searchVector(requestEntry.body)} @@ ${query}`;
}
