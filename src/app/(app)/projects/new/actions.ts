/**
 * @file The server action that creates a project (decision 0088).
 */
'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { createProject } from '@/server/projects';

/**
 * Creates a project and goes to its page, which confirms it (`created=1`).
 *
 * It refreshes before it redirects: Next drops the pages it kept alive only
 * for an action that refreshes, and a redirect alone leaves them as they
 * were. Back would then show this form still filled in, ready to create the
 * project again, and the list before it without the new project.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `name`, `key` (in any case) and `description` (Markdown, may be empty).
 * @returns Why it failed; on success the browser is sent to the new project.
 */
export default async function createProjectAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { key } = await createProject(appContext, actor, {
      name: field(formData, 'name'),
      key: field(formData, 'key'),
      description: field(formData, 'description'),
    });
    refresh();
    redirect(`/projects/${key}?created=1`);
  });
}
