/**
 * @file Server actions for a task's page (decision 0088): changing its
 * status, changing its details, commenting on it, and editing its
 * description or a comment. One per service, which checks who may do what;
 * these read the form, refresh the page and word the confirmation in the
 * request's language (`tasks.detail.saved`). A change made from what the
 * page showed refreshes the page also when someone changed the task
 * meanwhile (`refreshOnConflict`), so it then shows the task as it is.
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import {
  changeTaskStatus,
  commentOnTask,
  editTaskComment,
  editTaskDescription,
  updateTaskDetails,
} from '@/server/tasks';

import refreshOnConflict from '../../refresh-on-conflict';

/**
 * Runs a change of the details or a text like `refreshOnConflict`, and also
 * refreshes the page when the task was done or cancelled meanwhile, which
 * refuses an edit: the page then shows the task as it is. The details
 * dialog stays open with the values it started from, so its refusal says to
 * close it (`errors.tasks.detailsChanged`) rather than to try again.
 *
 * @param change - The service call that makes the change.
 * @param inDialog - Whether the change comes from the details dialog.
 * @returns What the change returned.
 */
async function refreshWhenStale<T>(change: Promise<T>, inDialog = false): Promise<T> {
  try {
    return await refreshOnConflict(change);
  } catch (error) {
    if (error instanceof ServiceError && error.key === 'errors.tasks.closedNoEdit') {
      refresh();
    }
    if (inDialog && error instanceof ServiceError && error.code === 'conflict') {
      throw new ServiceError('conflict', 'errors.tasks.detailsChanged');
    }
    throw error;
  }
}

/**
 * Reads how many times a text had been edited when its editor started.
 *
 * @param formData - The editor's form.
 * @returns The count; `-1` for one that isn't one, which can't match, so the edit is refused as
 *   made meanwhile.
 */
function editsOf(formData: FormData): number {
  const counted = Number(field(formData, 'edits'));
  return Number.isSafeInteger(counted) ? counted : -1;
}

/**
 * Moves a task to another status, from the status select. It sends the
 * status the page showed (`from`), so a change that a colleague's came
 * before is refused.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference), `status` and `from` (the status the page
 *   showed).
 * @returns A confirmation, or why it failed.
 */
export async function changeTaskStatusAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await refreshOnConflict(
      changeTaskStatus(appContext, actor, {
        task: field(formData, 'task'),
        from: field(formData, 'from'),
        to: field(formData, 'status'),
      }),
    );
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('status', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Changes a task's title, priority and due date from the Edit details
 * dialog, which sends what it started from (`was_title`, `was_priority`,
 * `was_due`): when a colleague changed a detail meanwhile, nothing is saved,
 * and the dialog starts from the task as it is when it's opened again.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference), `title`, `priority` and `due` (`YYYY-MM-DD`,
 *   or empty for none), and the values the dialog started from: `was_title`, `was_priority` and
 *   `was_due`.
 * @returns A confirmation, or why it failed.
 */
export async function updateTaskDetailsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await refreshWhenStale(
      updateTaskDetails(appContext, actor, {
        task: field(formData, 'task'),
        title: field(formData, 'title'),
        priority: field(formData, 'priority'),
        due: field(formData, 'due'),
        was: {
          title: field(formData, 'was_title'),
          priority: field(formData, 'was_priority'),
          due: field(formData, 'was_due'),
        },
      }),
      true,
    );
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('details', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Comments on a task.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference) and `text` (Markdown).
 * @returns A confirmation, or why it failed.
 */
export async function commentOnTaskAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await commentOnTask(appContext, actor, {
      task: field(formData, 'task'),
      text: field(formData, 'text'),
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('comment') };
  });
}

/**
 * Edits a task's description. It sends how many times the description had
 * been edited when its editor started, so an edit that crossed another is
 * refused.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference), `text` (Markdown, may be empty) and `edits`.
 * @returns A confirmation, or why it failed.
 */
export async function editTaskDescriptionAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await refreshWhenStale(
      editTaskDescription(appContext, actor, {
        task: field(formData, 'task'),
        text: field(formData, 'text'),
        edits: editsOf(formData),
      }),
    );
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('text', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Edits a comment on a task, which only its author may. It sends how many
 * times the comment had been edited when its editor started, so an edit that
 * crossed another is refused.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference), `comment` (its ID), `text` (Markdown) and
 *   `edits`.
 * @returns A confirmation, or why it failed.
 */
export async function editTaskCommentAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await refreshWhenStale(
      editTaskComment(appContext, actor, {
        task: field(formData, 'task'),
        comment: field(formData, 'comment'),
        text: field(formData, 'text'),
        edits: editsOf(formData),
      }),
    );
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('text', { changed: changed ? 'yes' : 'no' }) };
  });
}
