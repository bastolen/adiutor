/**
 * @file The search of what's written on a project's tasks (their titles,
 * descriptions and comments) as SQL, as decision 0080 has it for requests:
 * the words go through the same expression as the indexes (`searchVector`
 * in `src/db/search.ts`, which the task indexes in `src/db/schema/tasks.ts`
 * use too), each word matched from its start (`searchQuery` in
 * `src/server/search.ts`), every word in one text. Only the current texts
 * are searched, never the versions an edit kept. Nothing on a task is for
 * the staff alone but those versions, so every reader searches the same
 * texts.
 */
import { type SQL, sql } from 'drizzle-orm';

import { task, taskEntry } from '@/db/schema';
import { searchVector } from '@/db/search';

/**
 * Whether a task's title has every word of a search.
 *
 * @param query - The search's query (`searchQuery`).
 * @returns The condition.
 */
export function taskTitleMatches(query: SQL): SQL {
  return sql`${searchVector(task.title)} @@ ${query}`;
}

/**
 * Whether a task's description has every word of a search.
 *
 * @param query - The search's query (`searchQuery`).
 * @returns The condition.
 */
export function taskDescriptionMatches(query: SQL): SQL {
  return sql`${searchVector(task.description)} @@ ${query}`;
}

/**
 * Whether one comment on a task has every word of a search, as a condition
 * on `task_entry`. The kind is written as a literal, so Postgres sees that
 * the partial index on comments covers it.
 *
 * @param query - The search's query (`searchQuery`).
 * @returns The condition.
 */
export function taskCommentMatches(query: SQL): SQL {
  return sql`${taskEntry.kind} = 'comment' and ${searchVector(taskEntry.body)} @@ ${query}`;
}

/**
 * Whether one of a task's comments has every word of a search. Written as an
 * `exists` on the task's own entries, so Postgres chooses by how many tasks
 * the other conditions leave: for many, it reads the index
 * (`task_entry_body_search_idx`) once and looks each task up in what it
 * found; for a few (one project's), it reads only their entries
 * (`task_entry_task_idx`), never every comment of every project that has the
 * words.
 *
 * @param query - The search's query (`searchQuery`).
 * @returns The condition, on `task`.
 */
export function taskCommentsMatch(query: SQL): SQL {
  return sql`exists (select 1 from ${taskEntry} where ${taskEntry.taskId} = ${task.id} and ${taskCommentMatches(query)})`;
}
