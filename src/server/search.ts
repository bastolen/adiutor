/**
 * @file Helpers for text search in SQL queries: an `ILIKE` pattern for a
 * name or an address, and the `tsquery` a search of what's written becomes
 * (decision 0080), for every topic that searches what's written. Each topic
 * keeps its own conditions on the indexes' expression (`searchVector` in `src/db/search.ts`)
 * next to its queries.
 */
import { type SQL, sql } from 'drizzle-orm';

import { searchVector } from '@/db/search';
import { withoutControlCharacters } from '@/lib/character-rules';
import {
  MAX_SEARCH_WORDS,
  MIN_PREFIX_LENGTH,
  MIN_SEARCH_WORD_LENGTH,
  SEARCH_TEXT_MAX_LENGTH,
} from '@/lib/search';

/**
 * Turns a search term into an `ILIKE` pattern that matches it anywhere. `%`,
 * `_` and `\` in the term are escaped, so they match literally. Control
 * characters are dropped: nothing people search for has them, and Postgres
 * refuses a query with a NUL character (`?q=%00`), which would be an error
 * page instead of a list.
 *
 * @param term - The search term.
 * @returns The pattern, e.g. `%adiutor%`.
 */
export default function containsPattern(term: string): string {
  return `%${withoutControlCharacters(term).replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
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
