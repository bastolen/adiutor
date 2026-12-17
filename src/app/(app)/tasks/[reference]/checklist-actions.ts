/**
 * @file Server actions for the Checklist card of a task's page (decision
 * 0088): adding an item, ticking and unticking it, editing what it says,
 * moving it up or down, and removing it. One per service, which checks who
 * may do what; these read the form, refresh the page and word the
 * confirmation in the request's language (`tasks.detail.saved`). An edit
 * refused because someone changed the item meanwhile refreshes the page
 * too (`refreshOnConflict`), so closing the dialog shows the item as it is.
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import {
  addChecklistItem,
  editChecklistItem,
  moveChecklistItem,
  removeChecklistItem,
  tickChecklistItem,
} from '@/server/tasks';

import refreshOnConflict from '../../refresh-on-conflict';

/**
 * Adds an item at the end of the task's checklist.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference) and `text`.
 * @returns A confirmation, or why it failed.
 */
export async function addChecklistItemAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await addChecklistItem(appContext, actor, {
      task: field(formData, 'task'),
      text: field(formData, 'text'),
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('checklistAdded') };
  });
}

/**
 * Ticks an item or unticks it: the form says which, so sending it twice
 * changes nothing the second time.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference), `item` (the item's ID) and `checked` (`yes`
 *   to tick it, anything else to untick it).
 * @returns A confirmation, or why it failed.
 */
export async function tickChecklistItemAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const checked = field(formData, 'checked') === 'yes' ? 'yes' : 'no';
    const { changed } = await tickChecklistItem(appContext, actor, {
      task: field(formData, 'task'),
      item: field(formData, 'item'),
      checked,
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return {
      ok: true,
      message: t('checklistTicked', { changed: changed ? 'yes' : 'no', checked }),
    };
  });
}

/**
 * Saves what an item says, refused when it changed since the dialog showed
 * it; the page is refreshed then, so it shows what the item says now.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference), `item` (the item's ID), `text` (the new
 *   text) and `was` (the text the dialog started from).
 * @returns A confirmation, or why it failed.
 */
export async function editChecklistItemAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await refreshOnConflict(
      editChecklistItem(appContext, actor, {
        task: field(formData, 'task'),
        item: field(formData, 'item'),
        text: field(formData, 'text'),
        was: field(formData, 'was'),
      }),
    );
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('checklistEdited', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Moves an item one place up or down the checklist.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference), `item` (the item's ID) and `direction`
 *   (`up` or `down`).
 * @returns A confirmation, or why it failed.
 */
export async function moveChecklistItemAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await moveChecklistItem(appContext, actor, {
      task: field(formData, 'task'),
      item: field(formData, 'item'),
      direction: field(formData, 'direction'),
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('checklistMoved', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Removes an item from the checklist for good.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `task` (its reference) and `item` (the item's ID).
 * @returns A confirmation, or why it failed.
 */
export async function removeChecklistItemAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await removeChecklistItem(appContext, actor, {
      task: field(formData, 'task'),
      item: field(formData, 'item'),
    });
    refresh();
    const t = await getTranslations('tasks.detail.saved');
    return { ok: true, message: t('checklistRemoved') };
  });
}
