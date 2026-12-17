/**
 * @file The words of a text as the search of requests reads them: one SQL
 * expression that the full-text indexes (`src/db/schema/requests.ts`) and the
 * queries that use them (`searchQuery` in `src/server/search.ts`, and
 * `src/server/requests/search.ts`) share, so Postgres
 * sees the same expression in both and uses the index.
 *
 * The `simple` configuration only lowercases (no stemming, the same in every
 * language). Accents are folded with Postgres's own `normalize()` (NFD) and
 * the removal of combining marks, so "informacion" finds "información"
 * without the `unaccent` extension, which not every database has. A stored
 * mention's marker (`[@](mention:<id>)`, `storedMentionMarker`) is taken out,
 * so the ID in it is never a word to find.
 *
 * Imported by the schema, so it uses no path aliases and no `server-only`.
 */
import { type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

/**
 * The SQL that turns a text into the text that's searched: its stored
 * mentions' markers taken out and its accents folded. Constants only, written
 * into the SQL (never parameters), so a query's expression reads the same as
 * the index's.
 *
 * @param text - The text: a column, or a value.
 * @returns The folded text.
 */
export function searchText(text: AnyPgColumn | SQL): SQL {
  return sql`regexp_replace(normalize(regexp_replace(${text}, ${sql.raw(String.raw`'\[@\]\(mention:[0-9a-f-]+\)'`)}, ' ', 'g'), NFD), ${sql.raw(String.raw`'[\u0300-\u036f]'`)}, '', 'g')`;
}

/**
 * The words of a text, as the indexes keep them: the folded text
 * ({@link searchText}) through the `simple` configuration.
 *
 * @param text - The text: a column, or a value.
 * @returns The `tsvector`.
 */
export function searchVector(text: AnyPgColumn | SQL): SQL {
  return sql`to_tsvector('simple', ${searchText(text)})`;
}
