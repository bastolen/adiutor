/**
 * @file Server actions for the Tasks card of a request's page (decision
 * 0090): linking a task to the request and removing the link. The service
 * checks who may do what; these read the form, refresh the page and word the
 * confirmation in the request's language (`requests.saved`).
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { linkTaskToRequest, unlinkRequestAndTask } from '@/server/request-tasks';

/**
 * Links a task to the request, by its number as typed in the dialog
 * ("WEB-12").
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (the request's number) and `task` (as typed).
 * @returns A confirmation naming the task, or why it failed.
 */
export async function linkTaskToRequestAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed, task } = await linkTaskToRequest(appContext, actor, {
      request: field(formData, 'request'),
      task: field(formData, 'task'),
    });
    refresh();
    const t = await getTranslations('requests.saved');
    return {
      ok: true,
      message: t('taskLinked', { changed: changed ? 'yes' : 'no', reference: task }),
    };
  });
}

/**
 * Removes the link between the request and a task.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `request` (the request's number) and `task` (the task's reference).
 * @returns A confirmation naming the task, or why it failed.
 */
export async function unlinkTaskFromRequestAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed, task } = await unlinkRequestAndTask(appContext, actor, {
      request: field(formData, 'request'),
      task: field(formData, 'task'),
    });
    refresh();
    const t = await getTranslations('requests.saved');
    return {
      ok: true,
      message: t('taskUnlinked', { changed: changed ? 'yes' : 'no', reference: task }),
    };
  });
}
