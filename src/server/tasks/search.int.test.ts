/**
 * @file Integration tests for the task search's conditions (decision 0080,
 * decision 0088): each can be answered from its index, so the expression in
 * `./search.ts` and the one the indexes in `src/db/schema/tasks.ts` were
 * built on stay the same, and the comments' condition reads the index once
 * for many tasks and only their own entries for a few.
 */
import { type SQL, sql, TransactionRollbackError } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import type { DatabaseOrTransaction } from '@/db';
import { task, taskEntry } from '@/db/schema';

import { storeProject, storeTask } from '../../../tests/integration/helpers';
import { searchQuery } from '../search';
import {
  taskCommentMatches,
  taskCommentsMatch,
  taskDescriptionMatches,
  taskTitleMatches,
} from './search';
import { db } from './test-helpers';

/**
 * Postgres's plan of a statement, as text.
 *
 * @param tx - Where to ask: the transaction that holds the rows planned for.
 * @param statement - The statement.
 * @returns The plan.
 */
async function planOf(tx: DatabaseOrTransaction, statement: SQL) {
  return (await tx.execute<{ 'QUERY PLAN': string }>(sql`explain ${statement}`)).rows
    .map((row) => row['QUERY PLAN'])
    .join('\n');
}

describe('the task search indexes', () => {
  it('are used for titles, descriptions and comments', async () => {
    const query = searchQuery('banner');
    const plans = await db.transaction(async (tx) => {
      await tx.execute(sql`set local enable_seqscan = off`);
      // One after the other: a transaction runs one statement at a time.
      const title = await planOf(
        tx,
        sql`select ${task.id} from ${task} where ${taskTitleMatches(query)}`,
      );
      const description = await planOf(
        tx,
        sql`select ${task.id} from ${task} where ${taskDescriptionMatches(query)}`,
      );
      const comment = await planOf(
        tx,
        sql`select ${taskEntry.id} from ${taskEntry} where ${taskCommentMatches(query)}`,
      );
      return { title, description, comment };
    });
    expect(plans.title).toContain('task_title_search_idx');
    expect(plans.description).toContain('task_description_search_idx');
    expect(plans.comment).toContain('task_entry_body_search_idx');
  });

  it('are read once for many tasks, and for a few only their own comments are', async () => {
    const project = await storeProject(db);
    const one = await storeTask(db, project.id, { title: 'Desk', description: 'Nothing.' });
    const query = searchQuery('banner');
    const plans: string[] = [];
    const rolledBack = db.transaction(async (tx) => {
      // Enough tasks with the words in a comment that reading the index once pays, and
      // Postgres's statistics of them; the rows go with the rollback.
      await tx.execute(sql`
        insert into task (project_id, number, title, description, description_format, status, priority)
        select project_id, 100000 + g, title, description, description_format, status, priority
        from task, generate_series(1, 2000) g where id = ${one.id}`);
      await tx.execute(sql`
        insert into task_entry (task_id, kind, body)
        select id, 'comment', 'The banner is too dark.' from task where project_id = ${project.id}`);
      await tx.execute(sql`analyze task, task_entry`);
      // A table this small could be read whole instead of through an index: the plans name the
      // indexes a real one's would.
      await tx.execute(sql`set local enable_seqscan = off`);
      // In one of the texts, as the list asks (`matchesSearch` in `./list.ts`).
      const inTexts = sql`(${taskTitleMatches(query)} or ${taskCommentsMatch(query)})`;
      // One after the other: a transaction runs one statement at a time.
      plans.push(await planOf(tx, sql`select count(*) from ${task} where ${inTexts}`));
      plans.push(
        await planOf(
          tx,
          sql`select count(*) from ${task} where ${task.id} = ${one.id} and ${inTexts}`,
        ),
      );
      tx.rollback();
    });
    await expect(rolledBack).rejects.toBeInstanceOf(TransactionRollbackError);
    // Many tasks: the index once, each task looked up in what it found.
    expect(plans[0]).toContain('task_entry_body_search_idx');
    expect(plans[0]).toContain('hashed SubPlan');
    // One task: only its own comments, never every comment that has the words.
    expect(plans[1]).toContain('task_entry_task_idx');
    expect(plans[1]).not.toContain('task_entry_body_search_idx');
  });
});
