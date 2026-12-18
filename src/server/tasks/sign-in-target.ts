/**
 * @file Where the link in an email about a task signs its person in to
 * (decision 0091): the task's page, at the comment it points at, while they
 * read the task's project now. The code that follows such links
 * (`src/server/auth/request-links.ts`) asks this, so who may read a task is
 * decided here, by the project's rules, and nowhere in the sign-in code.
 */
import { and, desc, eq, sql } from 'drizzle-orm';

import type { Database } from '@/db';
import { task, taskEntry } from '@/db/schema';
import { formatTaskNumber, taskPath, taskPathWithEarlier } from '@/lib/tasks';
import { UUID_SOURCE } from '@/lib/uuid';

import { loadActor } from '../actor';
import { ServiceError } from '../errors';
import { getProjectAccessById } from '../projects';
import { MAX_EARLIER_TASK_CHUNKS, TASK_HISTORY_CHUNK } from './detail';

/** An entry's ID, as the task's page names a comment: anything else names nothing. */
const ENTRY_ID = new RegExp(`^${UUID_SOURCE}$`);

/** Where a task's sign-in link opens, for someone who reads its project now. */
export interface TaskSignInTarget {
  /** The task's number as people see it, e.g. "ABC-12". */
  reference: string;
  /**
   * Its page, with the earlier chunks of its history the comment the link
   * points at needs, while that's still there. It has no anchor: the
   * browser keeps the one the email's link has through its redirect.
   */
  path: string;
}

/**
 * The path of a task's page with the earlier chunks of its history that one
 * of its comments needs, as the email's own link has it; the page as it
 * opens when the entry isn't a comment of the task (any more).
 *
 * @param db - Database client.
 * @param taskId - The task.
 * @param reference - Its number.
 * @param entry - The entry the link points at, if any (unvalidated input is fine).
 * @returns The path.
 */
async function pathAt(
  db: Database,
  taskId: string,
  reference: string,
  entry: string | null,
): Promise<string> {
  if (entry === null || !ENTRY_ID.test(entry)) {
    return taskPath(reference);
  }
  const placed = db
    .select({
      id: taskEntry.id,
      kind: taskEntry.kind,
      place:
        sql<number>`(row_number() over (order by ${desc(taskEntry.createdAt)}, ${desc(taskEntry.id)}))::int`.as(
          'place',
        ),
    })
    .from(taskEntry)
    .where(eq(taskEntry.taskId, taskId))
    .as('placed');
  const [comment] = await db
    .select({ place: placed.place })
    .from(placed)
    .where(and(eq(placed.id, entry), eq(placed.kind, 'comment')));
  if (!comment) {
    return taskPath(reference);
  }
  return taskPathWithEarlier(
    reference,
    Math.min(Math.floor((comment.place - 1) / TASK_HISTORY_CHUNK), MAX_EARLIER_TASK_CHUNKS),
  );
}

/**
 * Where a task's sign-in link takes its person, when they may use it: only
 * while they read the task's project now, by the rules its page uses (an
 * archived project is still read; projects that are off are read by
 * nobody). Nothing about the task, not even its number, is told to someone
 * who can't read it. Whether their account is active is the sign-in code's
 * own check, as for every link.
 *
 * @param db - Database client.
 * @param link - Whom the link signs in, and where.
 * @param link.userId - The link's person.
 * @param link.taskId - The task.
 * @param link.entry - The entry the link points at, if any (unvalidated input is fine).
 * @returns The task's number and page, or `null` when they may not open it now.
 */
export async function taskSignInTarget(
  db: Database,
  { userId, taskId, entry = null }: { userId: string; taskId: string; entry?: string | null },
): Promise<TaskSignInTarget | null> {
  const [found] = await db
    .select({ projectId: task.projectId, number: task.number })
    .from(task)
    .where(eq(task.id, taskId));
  const actor = found ? await loadActor(db, userId) : null;
  if (!found || !actor) {
    return null;
  }
  let key: string;
  try {
    ({
      project: { key },
    } = await getProjectAccessById(db, actor, found.projectId));
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') {
      return null;
    }
    throw error;
  }
  const reference = formatTaskNumber(key, found.number);
  return { reference, path: await pathAt(db, taskId, reference, entry) };
}
