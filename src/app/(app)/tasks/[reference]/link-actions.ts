/**
 * @file Server actions for the Linked tasks and Requests cards of a task's
 * page (decisions 0088 and 0089): linking another task of the project to
 * this one and removing the link, and linking a request to it and removing
 * that link. One per service, which checks who may do what; these read the
 * form, refresh the page and word the confirmation in the request's language
 * (`tasks.detail.saved`).
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { linkRequestToTask, unlinkRequestAndTask } from '@/server/request-tasks';
import { linkTask, unlinkTask } from '@/server/tasks';

/**
 * Links another task of the project to this one, by the number typed in the
 * dialog ("12", "#12" or "WEB-12"), the way chosen there.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (this task's reference), `other` (as typed) and `kind`.
 * @returns A confirmation naming the other task, or why it failed.
 */
export async function linkTaskAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed, other } = await linkTask(appContext, actor, {
      task: field(formData, 'task'),
      other: field(formData, 'other'),
      kind: field(formData, 'kind'),
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return {
      ok: true,
      message: t('linked', { changed: changed ? 'yes' : 'no', reference: other }),
    };
  });
}

/**
 * Removes the link between this task and another.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (this task's reference) and `other` (the other's).
 * @returns A confirmation naming the other task, or why it failed.
 */
export async function unlinkTaskAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed, other } = await unlinkTask(appContext, actor, {
      task: field(formData, 'task'),
      other: field(formData, 'other'),
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return {
      ok: true,
      message: t('unlinked', { changed: changed ? 'yes' : 'no', reference: other }),
    };
  });
}

/**
 * Links a request to this task, by the number typed in the dialog ("142",
 * "#142" or "AD-142").
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (this task's reference) and `request` (as typed).
 * @returns A confirmation naming the request, or why it failed.
 */
export async function linkRequestAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed, request } = await linkRequestToTask(appContext, actor, {
      task: field(formData, 'task'),
      request: field(formData, 'request'),
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return {
      ok: true,
      message: t('linked', { changed: changed ? 'yes' : 'no', reference: request }),
    };
  });
}

/**
 * Removes the link between this task and a request.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (this task's reference) and `request` (the request's number).
 * @returns A confirmation naming the request, or why it failed.
 */
export async function unlinkRequestAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed, request } = await unlinkRequestAndTask(appContext, actor, {
      task: field(formData, 'task'),
      request: field(formData, 'request'),
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return {
      ok: true,
      message: t('unlinked', { changed: changed ? 'yes' : 'no', reference: request }),
    };
  });
}
