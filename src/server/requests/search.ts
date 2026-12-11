/**
 * @file The search of what's written on requests (their titles,
 * descriptions, replies and, for the staff, internal notes) as SQL: the
 * query a search becomes and the conditions a list of requests is narrowed
 * by. The words go through the same expression as the indexes
 * (`searchVector` in `src/db/search.ts`): the `simple` configuration, accents
 * folded, stored mentions' markers left out, and each word matched from its
 * start, as people type. Every word must be in one text. Only the current
 * texts are searched, never the versions an edit kept (`request_text_version`).
 *
 * A reader without `requests:view-internal` is never matched by the text of
 * an entry only the staff see (`STAFF_ONLY_ENTRY_KINDS`): of the written
 * kinds, that's the internal note.
 */
import { type SQL, sql } from 'drizzle-orm';

import { request, requestEntry } from '@/db/schema';
import { searchVector } from '@/db/search';
import { withoutControlCharacters } from '@/lib/character-rules';
import {
  MAX_SEARCH_WORDS,
  MIN_PREFIX_LENGTH,
  MIN_SEARCH_WORD_LENGTH,
  SEARCH_TEXT_MAX_LENGTH,
  STAFF_ONLY_ENTRY_KINDS,
  WRITTEN_ENTRY_KINDS,
  type WrittenEntryKind,
} from '@/lib/requests';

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
 * The `tsquery` of a search: the words the indexes' expression finds in it
 * (so "adiutor.dev" is looked for as the indexes keep it), at least
 * `MIN_SEARCH_WORD_LENGTH` long, its first `MAX_SEARCH_WORDS`, each matched
 * from its start (`:*`; a word shorter than `MIN_PREFIX_LENGTH` only whole,
 * which keeps the index's prefix scans small) and all of them needed (`&`). Each word is quoted
 * for `to_tsquery`, so nothing in it is read as an operator. `null` when
 * there's no such word: nothing matches it.
 *
 * @param term - The search, trimmed and not empty.
 * @returns The query, an uncorrelated subquery Postgres runs once.
 */
export function searchQuery(term: string): SQL {
  const text = withoutControlCharacters(term.slice(0, SEARCH_TEXT_MAX_LENGTH));
  const quoted = sql.raw(
    String.raw`'''' || replace(replace(lexeme, '\', '\\'), '''', '''''') || '''' || case when length(lexeme) >= ${MIN_PREFIX_LENGTH} then ':*' else '' end`,
  );
  return sql`(select to_tsquery('simple', string_agg(${quoted}, ' & ')) from (select lexeme from unnest(${searchVector(sql`${text}::text`)}) where length(lexeme) >= ${sql.raw(String(MIN_SEARCH_WORD_LENGTH))} order by positions[1], lexeme limit ${sql.raw(String(MAX_SEARCH_WORDS))}) as words)`;
}

/**
 * Whether a request's title has every word of a search.
 *
 * @param query - The search's query ({@link searchQuery}).
 * @returns The condition.
 */
export function titleMatches(query: SQL): SQL {
  return sql`${searchVector(request.title)} @@ ${query}`;
}

/**
 * Whether a request's description has every word of a search.
 *
 * @param query - The search's query ({@link searchQuery}).
 * @returns The condition.
 */
export function descriptionMatches(query: SQL): SQL {
  return sql`${searchVector(request.description)} @@ ${query}`;
}

/**
 * Whether one of a request's replies (and, for readers with
 * `requests:view-internal`, its internal notes) has every word of a search.
 * Written as `request.id in (…)`, so Postgres can read the index once and
 * join, instead of looking per request.
 *
 * @param query - The search's query ({@link searchQuery}).
 * @param internal - Whether the reader sees what only the staff see.
 * @returns The condition.
 */
export function entriesMatch(query: SQL, internal: boolean): SQL {
  return sql`${request.id} in (select ${requestEntry.requestId} from ${requestEntry} where ${requestEntry.kind} in (${kindList(searchedEntryKinds(internal))}) and ${searchVector(requestEntry.body)} @@ ${query})`;
}

/**
 * Whether one entry of the kinds a reader's search looks in has every word
 * of a search: for finding where a search found a request.
 *
 * @param query - The search's query ({@link searchQuery}).
 * @param internal - Whether the reader sees what only the staff see.
 * @returns The condition, on `request_entry`.
 */
export function entryMatches(query: SQL, internal: boolean): SQL {
  return sql`${requestEntry.kind} in (${kindList(searchedEntryKinds(internal))}) and ${searchVector(requestEntry.body)} @@ ${query}`;
}
