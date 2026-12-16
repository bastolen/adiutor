/**
 * @file Integration tests for the task search's conditions (decision 0080,
 * decision 0088): each can be answered from its index, so the expression in
 * `./search.ts` and the one the indexes in `src/db/schema/tasks.ts` were
 * built on stay the same.
 */
import { type SQL, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { task, taskEntry } from '@/db/schema';

import { searchQuery } from '../search';
import { taskCommentMatches, taskDescriptionMatches, taskTitleMatches } from './search';
import { db } from './test-helpers';

describe('the task search indexes', () => {
  it('are used for titles, descriptions and comments', async () => {
    const query = searchQuery('banner');
    const plans = await db.transaction(async (tx) => {
      await tx.execute(sql`set local enable_seqscan = off`);
      /**
       * Postgres's plan of a statement, as text.
       *
       * @param statement - The statement.
       * @returns The plan.
       */
      const plan = async (statement: SQL) =>
        (await tx.execute<{ 'QUERY PLAN': string }>(sql`explain ${statement}`)).rows
          .map((row) => row['QUERY PLAN'])
          .join('\n');
      // One after the other: a transaction runs one statement at a time.
      const title = await plan(
        sql`select ${task.id} from ${task} where ${taskTitleMatches(query)}`,
      );
      const description = await plan(
        sql`select ${task.id} from ${task} where ${taskDescriptionMatches(query)}`,
      );
      const comment = await plan(
        sql`select ${taskEntry.id} from ${taskEntry} where ${taskCommentMatches(query)}`,
      );
      return { title, description, comment };
    });
    expect(plans.title).toContain('task_title_search_idx');
    expect(plans.description).toContain('task_description_search_idx');
    expect(plans.comment).toContain('task_entry_body_search_idx');
  });
});
