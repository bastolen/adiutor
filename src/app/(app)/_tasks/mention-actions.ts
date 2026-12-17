/**
 * @file The people a task's text can mention, for the list at "@" in the
 * comment form, the editor of a description or a comment, and the form for a
 * new task (decision 0088). A read, asked for by the editor the first time
 * someone types "@": it changes nothing.
 */
'use server';

import type { MentionChoice } from '@/components/ui/markdown/mentions';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import getStaffName from '@/server/people/staff-name';
import { listTaskMentionable } from '@/server/tasks';

/**
 * Reads where a text is written from what the browser sent: a task, or the
 * project a new task is created in.
 *
 * @param where - What the browser sent.
 * @returns The task (its reference) or the project (its key), or `null` for anything else.
 */
function textPlace(where: unknown): { task: string } | { project: string } | null {
  if (typeof where !== 'object' || where === null) {
    return null;
  }
  if ('task' in where && typeof where.task === 'string') {
    return { task: where.task };
  }
  if ('project' in where && typeof where.project === 'string') {
    return { project: where.project };
  }
  return null;
}

/**
 * Lists who the viewer can mention in a task's text (`listTaskMentionable`):
 * a key and a name each, and the staff's name as the label of a staff
 * member. Never an ID or an address.
 *
 * @param where - The task the text is in (its reference, e.g. `WEB-12`), or the project a new
 *   task is created in (its key).
 * @returns The people; nobody for a task or a project the viewer may not write in, like for one
 *   that doesn't exist.
 */
export async function taskMentionChoicesAction(where: unknown): Promise<MentionChoice[]> {
  const place = textPlace(where);
  if (place === null) {
    return [];
  }
  const actor = await getActor();
  try {
    const [people, staffName] = await Promise.all([
      listTaskMentionable(appContext, actor, place),
      getStaffName(appContext.db),
    ]);
    return people.map(({ key, name, staff }) => ({ key, name, label: staff ? staffName : null }));
  } catch (error) {
    // Whatever the viewer may not see or write in has nobody to mention.
    if (error instanceof ServiceError) {
      return [];
    }
    throw error;
  }
}
