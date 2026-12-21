/**
 * @file Server actions for a task's page (decision 0088): changing its
 * status, changing its details, commenting on it, editing its description
 * or a comment (each with the files uploaded for it, decision 0089),
 * removing a file, changing who it's assigned to, changing who's
 * subscribed to it (the reader themselves, or others), putting it in a
 * milestone or taking it out, changing its labels, and deleting an earlier
 * version of a text for good (decision 0099). One per service (and
 * one per control where a refusal is worded for it), which checks who may do
 * what; these read the form, refresh the page and word the confirmation in
 * the request's language (`tasks.detail.saved`). A change made from what the
 * page showed refreshes the page also when someone changed the task
 * meanwhile (`refreshOnConflict`), so it then shows the task as it is.
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field, { checkboxChanges, fieldValues } from '@/lib/form-data';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import {
  changeTaskAssignees,
  changeTaskLabels,
  changeTaskStatus,
  changeTaskSubscribers,
  commentOnTask,
  deleteTask,
  deleteTaskTextVersion,
  editTaskComment,
  editTaskDescription,
  removeTaskAttachment,
  setTaskMilestone,
  subscribeToTask,
  unsubscribeFromTask,
  updateTaskDetails,
} from '@/server/tasks';

import confirmFirstIfNeeded from '../../_people/confirm-grant';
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
 * Changes a task's title, priority, due date and estimate from the Edit
 * details dialog, which sends what it started from (`was_title`,
 * `was_priority`, `was_due`, `was_estimate`): when a colleague changed a
 * detail meanwhile, nothing is saved, and the dialog starts from the task as
 * it is when it's opened again.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference), `title`, `priority` and `due` (`YYYY-MM-DD`,
 *   or empty for none), `estimate_hours` and `estimate_minutes` (both empty for no estimate), and
 *   the values the dialog started from: `was_title`, `was_priority`, `was_due` and `was_estimate`
 *   (the estimate in minutes, or empty for none).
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
        estimate: {
          hours: field(formData, 'estimate_hours'),
          minutes: field(formData, 'estimate_minutes'),
          was: field(formData, 'was_estimate'),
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
 * Comments on a task, with the files uploaded for the comment.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference), `text` (Markdown) and `attachment` (each
 *   uploaded file's ID, repeated).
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
      attachments: fieldValues(formData, 'attachment'),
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
 * @param formData - Fields `task` (its reference), `text` (Markdown, may be empty), `edits` and
 *   `attachment` (each file uploaded to add to it, repeated).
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
        attachments: fieldValues(formData, 'attachment'),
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
 * @param formData - Fields `task` (its reference), `comment` (its ID), `text` (Markdown),
 *   `edits` and `attachment` (each file uploaded to add to it, repeated).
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
        attachments: fieldValues(formData, 'attachment'),
      }),
    );
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('text', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Removes a file from one of a task's texts, from its tile's Remove button
 * (after the confirmation).
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference) and `attachment` (the file's ID).
 * @returns A confirmation that names the file, or why it failed.
 */
export async function removeTaskAttachmentAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await removeTaskAttachment(appContext, actor, {
      task: field(formData, 'task'),
      attachment: field(formData, 'attachment'),
    });
    refresh();
    const t = await getTranslations('attachments');
    return { ok: true, message: t('removedDone', { name }) };
  });
}

/**
 * The most keys either list of a dialog of people is read with: who's
 * ticked, and who was ticked when it opened. The lists hold everyone on the
 * task in that role, so they may be longer than what one change may add or
 * remove (the service's `MAX_TASK_PEOPLE_CHANGES`), but never this long:
 * only a crafted form sends more, and it's refused before anything is
 * compared, since the form is read before the service checks who sent it.
 */
const MAX_LISTED_PEOPLE = 1000;

/**
 * What a dialog of people changed: who's ticked now and wasn't when it
 * opened, and who was and isn't any more, each once. Someone a colleague
 * added or removed meanwhile, whom the dialog's user left alone, stays as
 * the colleague left them. The lists are compared as sets, so the work
 * grows with their length, not its square.
 *
 * @param formData - The dialog's form.
 * @param name - The checkboxes' name; who was ticked when it opened is `was_<name>`.
 * @returns The keys to add and to remove.
 * @throws {ServiceError} `invalid` ("Check your input.") for a list longer than
 *   {@link MAX_LISTED_PEOPLE}.
 */
function peopleChanges(formData: FormData, name: string): { add: string[]; remove: string[] } {
  const tickedKeys = fieldValues(formData, name);
  const wasKeys = fieldValues(formData, `was_${name}`);
  if (tickedKeys.length > MAX_LISTED_PEOPLE || wasKeys.length > MAX_LISTED_PEOPLE) {
    throw new ServiceError('invalid', 'validation.checkInput');
  }
  const ticked = new Set(tickedKeys);
  const was = new Set(wasKeys);
  return {
    add: [...ticked].filter((key) => !was.has(key)),
    remove: [...was].filter((key) => !ticked.has(key)),
  };
}

/**
 * Changes who a task is assigned to, from the dialog's checkboxes. It sends
 * who's ticked (`assignee`) and who was assigned when it opened
 * (`was_assignee`), each by their key in the project, so only what its user
 * changed is saved.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `task` (its reference), and `assignee` and `was_assignee`, each a
 *   person's key (as the dialog got it) and sent once per person.
 * @returns A confirmation, or why it failed.
 */
export async function changeTaskAssigneesAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { added, removed } = await changeTaskAssignees(appContext, actor, {
      task: field(formData, 'task'),
      ...peopleChanges(formData, 'assignee'),
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('assignees', { changed: added + removed }) };
  });
}

/**
 * Subscribes the reader to a task, or unsubscribes them, from the one
 * button that says which.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference) and `subscribe` (`yes` to subscribe; anything
 *   else unsubscribes).
 * @returns A confirmation, or why it failed.
 */
export async function changeTaskSubscriptionAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const input = { task: field(formData, 'task') };
    const subscribing = field(formData, 'subscribe') === 'yes';
    if (subscribing) {
      await subscribeToTask(appContext, actor, input);
    } else {
      await unsubscribeFromTask(appContext, actor, input);
    }
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return {
      ok: true,
      message: t('subscription', { change: subscribing ? 'subscribed' : 'unsubscribed' }),
    };
  });
}

/**
 * Changes who is subscribed to a task, from the dialog's checkboxes. It
 * sends who's ticked (`subscriber`) and who was subscribed when it opened
 * (`was_subscriber`), each by their key in the project, so only what its
 * user changed is saved.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `task` (its reference), and `subscriber` and `was_subscriber`, each a
 *   person's key (as the dialog got it) and sent once per person.
 * @returns A confirmation, or why it failed.
 */
export async function changeTaskSubscribersAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { added, removed } = await changeTaskSubscribers(appContext, actor, {
      task: field(formData, 'task'),
      ...peopleChanges(formData, 'subscriber'),
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('subscribers', { changed: added + removed }) };
  });
}

/**
 * Puts a task in one of its project's milestones or moves it to another,
 * from the milestone dialog (an empty `milestone`, saved with none chosen,
 * leaves it in none). It sends the milestone the dialog opened with
 * (`from`): when a colleague changed it meanwhile, nothing is saved and the
 * page refreshes to show the task as it is, while the dialog stays open with
 * what it started from, so its refusal says to close it
 * (`errors.tasks.milestones.changed`) rather than to try again.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference), `milestone` (the milestone's ID, or empty for
 *   none) and `from` (the ID of the milestone the dialog opened with, or empty for none).
 * @returns A confirmation, or why it failed.
 */
export async function setTaskMilestoneAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const milestone = field(formData, 'milestone');
    const { changed } = await refreshOnConflict(
      setTaskMilestone(appContext, actor, {
        task: field(formData, 'task'),
        milestone,
        from: field(formData, 'from'),
      }),
    );
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    const result = { changed: changed ? 'yes' : 'no' };
    return {
      ok: true,
      message: milestone === '' ? t('milestoneRemoved', result) : t('milestone', result),
    };
  });
}

/**
 * Takes a task out of its milestone, from the "⋯" menu of the Details
 * card's Milestone row. It sends the milestone the page showed (`from`):
 * when a colleague changed it meanwhile, nothing is saved, and the page
 * refreshes to show the task as it is. The service's refusal is worded for
 * the dialog, which stays open; here nothing stays open, so it says to check
 * the task and try again (`errors.tasks.changed`).
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference) and `from` (the ID of the milestone the page
 *   showed).
 * @returns A confirmation, or why it failed.
 */
export async function removeTaskMilestoneAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await refreshOnConflict(
      setTaskMilestone(appContext, actor, {
        task: field(formData, 'task'),
        milestone: '',
        from: field(formData, 'from'),
      }),
    ).catch((error: unknown) => {
      if (error instanceof ServiceError && error.code === 'conflict') {
        throw new ServiceError('conflict', 'errors.tasks.changed');
      }
      throw error;
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('milestoneRemoved', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Changes a task's labels from the dialog. It sends the labels ticked
 * (`label`) and those the task had when the dialog opened (`was_label`),
 * each by its key in the project, so only what its user changed is saved.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `task` (its reference), and `label` and `was_label`, each a label's key
 *   and sent once per label.
 * @returns A confirmation, or why it failed.
 */
export async function changeTaskLabelsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { added, removed } = await changeTaskLabels(appContext, actor, {
      task: field(formData, 'task'),
      ...checkboxChanges(formData, 'label'),
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('labels', { changed: added + removed }) };
  });
}

/**
 * Deletes one earlier version of a text on the task for good
 * (`deleteTaskTextVersion`). Without a recent confirmation, it sends the
 * staff Admin to confirm it's them first.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (e.g. "ABC-12"), `version` (its ID) and `returnTo`.
 * @returns A confirmation, or why it failed.
 */
export async function deleteTaskVersionAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const task = field(formData, 'task');
    await confirmFirstIfNeeded(formData, `/tasks/${encodeURIComponent(task)}`, () =>
      refreshOnConflict(
        deleteTaskTextVersion(appContext, actor, { task, version: field(formData, 'version') }),
      ),
    );
    refresh();
    const t = await getTranslations('tasks.detail.edit');
    return { ok: true, message: t('versionDeletedNow') };
  });
}

/**
 * Deletes the task for good (`deleteTask`). Its page is gone with it, so the
 * dialog loads the project's tasks afresh (`loadOnSuccess`). Without a recent
 * confirmation, it sends the staff Admin to confirm it's them first.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (e.g. "ABC-12"), `confirmNumber` and `returnTo`.
 * @returns A confirmation, for the list to show, or why it failed.
 */
export async function deleteTaskAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const task = field(formData, 'task');
    await confirmFirstIfNeeded(formData, `/tasks/${encodeURIComponent(task)}`, () =>
      deleteTask(appContext, actor, { task, confirmNumber: field(formData, 'confirmNumber') }),
    );
    const t = await getTranslations('tasks.detail.deletion');
    return { ok: true, message: t('done') };
  });
}
