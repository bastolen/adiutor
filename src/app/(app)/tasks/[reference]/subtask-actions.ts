/**
 * @file Server actions for the Subtasks card of a task's page (decision
 * 0088): creating a subtask from its title alone, putting an existing task
 * of the project under this one by its number, and taking a subtask off.
 * One per service, which checks who may do what; these read the form,
 * refresh the page and word the confirmation in the request's language
 * (`tasks.detail.saved`).
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import { DEFAULT_TASK_PRIORITY, parseTaskReference } from '@/lib/tasks';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { addSubtask, createTask, removeSubtask } from '@/server/tasks';

/**
 * Creates a subtask from the title typed in the card, with the defaults of
 * a new task (no description, Normal priority, no due date), and stays on
 * the parent's page: the field empties for the next one.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (the parent's reference) and `title`.
 * @returns A confirmation naming the new subtask, or why it failed.
 */
export async function createSubtaskAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const parent = field(formData, 'task');
    const named = parseTaskReference(parent);
    if (named === null) {
      throw new ServiceError('not_found', 'errors.notFound');
    }
    const { reference } = await createTask(appContext, actor, {
      project: named.key,
      parent,
      title: field(formData, 'title'),
      description: '',
      priority: DEFAULT_TASK_PRIORITY,
      due: '',
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('subtaskCreated', { reference }) };
  });
}

/**
 * Puts an existing task of the project under this one, by the number typed
 * in the dialog ("12", "#12" or "WEB-12").
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (the parent's reference) and `subtask` (as typed).
 * @returns A confirmation naming the subtask, or why it failed.
 */
export async function addSubtaskAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed, subtask } = await addSubtask(appContext, actor, {
      task: field(formData, 'task'),
      subtask: field(formData, 'subtask'),
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return {
      ok: true,
      message: t('subtaskAdded', { changed: changed ? 'yes' : 'no', reference: subtask }),
    };
  });
}

/**
 * Takes a subtask off this task: it stays a task of the project, of its own.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (the parent's reference) and `subtask` (the subtask's).
 * @returns A confirmation naming the subtask, or why it failed.
 */
export async function removeSubtaskAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed, subtask } = await removeSubtask(appContext, actor, {
      task: field(formData, 'task'),
      subtask: field(formData, 'subtask'),
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return {
      ok: true,
      message: t('subtaskRemoved', { changed: changed ? 'yes' : 'no', reference: subtask }),
    };
  });
}
