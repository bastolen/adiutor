/**
 * @file Server actions for the time logged on a task (decision 0093): logging
 * it, correcting it and removing it. One per service, which checks who may do
 * what; these read the form, refresh the page and word the confirmation in
 * the reader's language (`tasks.detail.saved`). A correction or removal
 * refused because the time changed meanwhile refreshes the page too
 * (`refreshOnConflict`), so it shows the time as it is. A correction's dialog
 * stays open then, so only its refusal says to close it
 * (`errors.tasks.time.changedInDialog`).
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { changeTaskTime, logTaskTime, removeTaskTime } from '@/server/tasks';

import refreshOnConflict from '../../refresh-on-conflict';

/**
 * Reads the version a form sends back: anything that isn't one can't match,
 * so the change is refused as made meanwhile.
 *
 * @param formData - The form's fields.
 * @returns The version, or `-1`.
 */
function sentVersion(formData: FormData): number {
  const version = Number(field(formData, 'version'));
  return Number.isSafeInteger(version) ? version : -1;
}

/**
 * Logs time worked on a task.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference), `day` (`YYYY-MM-DD`), `hours`, `minutes`,
 *   `description` and, for whoever may log for others, `worker` (a person's key in the project;
 *   the reader's own, or nothing, for the reader themselves).
 * @returns A confirmation, or why it failed.
 */
export async function logTaskTimeAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await logTaskTime(appContext, actor, {
      task: field(formData, 'task'),
      worker: field(formData, 'worker'),
      day: field(formData, 'day'),
      hours: field(formData, 'hours'),
      minutes: field(formData, 'minutes'),
      description: field(formData, 'description'),
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('timeLogged') };
  });
}

/**
 * Corrects logged time. When it was changed or removed meanwhile, nothing is
 * saved and the page is refreshed all the same, so it shows the time as it
 * is. The dialog keeps the version it opened with, so another press is refused
 * too: the refusal says to close it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference), `time` (its ID), `version`, `day`, `hours`,
 *   `minutes` and `description`.
 * @returns A confirmation, or why it failed.
 */
export async function changeTaskTimeAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await refreshOnConflict(
      changeTaskTime(appContext, actor, {
        task: field(formData, 'task'),
        time: field(formData, 'time'),
        version: sentVersion(formData),
        day: field(formData, 'day'),
        hours: field(formData, 'hours'),
        minutes: field(formData, 'minutes'),
        description: field(formData, 'description'),
      }),
      'errors.tasks.time.changedInDialog',
    );
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('timeChanged', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Removes logged time. When it was changed or removed meanwhile, nothing is
 * removed and the page is refreshed all the same.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference), `time` (its ID) and `version`.
 * @returns A confirmation, or why it failed.
 */
export async function removeTaskTimeAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await refreshOnConflict(
      removeTaskTime(appContext, actor, {
        task: field(formData, 'task'),
        time: field(formData, 'time'),
        version: sentVersion(formData),
      }),
    );
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('timeRemoved') };
  });
}
