/**
 * @file Looking for what a permanent deletion left behind, through the whole
 * database.
 */
import { sql } from 'drizzle-orm';

import type { Database } from '@/db';

/**
 * The tables that hold a text anywhere in one of their rows: every table
 * there is, so one that's added later is looked through too.
 *
 * @param db - The test database client.
 * @param text - What to look for.
 * @returns The names of the tables that hold it.
 */
export async function tablesWith(db: Database, text: string): Promise<string[]> {
  const { rows: tables } = await db.execute<{ name: string }>(
    sql`select tablename as name from pg_tables where schemaname = 'public' order by tablename`,
  );
  const found: string[] = [];
  for (const { name } of tables) {
    // eslint-disable-next-line no-await-in-loop -- one table after the other
    const { rows } = await db.execute<{ there: boolean }>(
      sql`select exists (select 1 from ${sql.identifier(name)} as held where held::text ilike ${`%${text}%`}) as there`,
    );
    if (rows[0]?.there) {
      found.push(name);
    }
  }
  return found;
}
