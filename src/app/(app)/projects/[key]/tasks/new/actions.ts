/**
 * @file The server action that creates a task in a project (decision 0088).
 */
'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';

import type { ActionResult } from '@/lib/action-result';
import field, { fieldValues } from '@/lib/form-data';
import { taskPath } from '@/lib/tasks';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { createTask } from '@/server/tasks';

/**
 * Creates a task and goes to its page (`created=1`, for the page to
 * confirm it), the way raising a request ends on the request.
 *
 * It refreshes before it redirects: Next drops the pages it kept alive only
 * for an action that refreshes, and a redirect alone leaves them as they
 * were. Back would then show this form still filled in, ready to create the
 * task again, and the Tasks table before it without the new task.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key), `title`, `description` (Markdown, may be empty),
 *   `priority`, `due` (`YYYY-MM-DD`, or empty for none), `attachment` (each file uploaded for
 *   its description, repeated) and, for a subtask, `parent` (the task it goes under, e.g.
 *   `ABC-3`).
 * @returns Why it failed; on success the browser is sent to the new task.
 */
export default async function createTaskAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { reference } = await createTask(appContext, actor, {
      project: field(formData, 'project'),
      title: field(formData, 'title'),
      description: field(formData, 'description'),
      priority: field(formData, 'priority'),
      due: field(formData, 'due'),
      attachments: fieldValues(formData, 'attachment'),
      parent: field(formData, 'parent'),
    });
    refresh();
    redirect(`${taskPath(reference)}?created=1`);
  });
}
