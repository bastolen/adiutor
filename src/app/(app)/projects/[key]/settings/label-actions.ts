/**
 * @file Server actions for a project's labels on its Settings tab (decision
 * 0088): adding, changing, archiving and restoring. Each sends the project's
 * key (`project`), refreshes the page and confirms with a toast; the
 * services check who may do what.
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
  addProjectLabel,
  archiveProjectLabel,
  changeProjectLabel,
  restoreProjectLabel,
} from '@/server/projects';

/**
 * Adds a label to the project.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key), `name` and `tone`.
 * @returns A confirmation, or why it failed.
 */
export async function addLabelAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await addProjectLabel(appContext, actor, {
      project: field(formData, 'project'),
      name: field(formData, 'name'),
      tone: field(formData, 'tone'),
    });
    refresh();
    const t = await getTranslations('projects.settings.labels');
    return { ok: true, message: t('added') };
  });
}

/**
 * Changes a label's name and tone.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key), `label` (its key), `name` and `tone`.
 * @returns A confirmation, or why it failed.
 */
export async function changeLabelAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await changeProjectLabel(appContext, actor, {
      project: field(formData, 'project'),
      label: field(formData, 'label'),
      name: field(formData, 'name'),
      tone: field(formData, 'tone'),
    });
    refresh();
    const t = await getTranslations('projects.settings.labels');
    return { ok: true, message: t('saved', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Archives a label: its tasks keep it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key) and `label` (its key).
 * @returns A confirmation naming the label, or why it failed.
 */
export async function archiveLabelAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await archiveProjectLabel(appContext, actor, {
      project: field(formData, 'project'),
      label: field(formData, 'label'),
    });
    refresh();
    const t = await getTranslations('projects.settings.labels');
    return { ok: true, message: t('archiveDone', { name }) };
  });
}

/**
 * Restores an archived label.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key) and `label` (its key).
 * @returns A confirmation naming the label, or why it failed.
 */
export async function restoreLabelAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await restoreProjectLabel(appContext, actor, {
      project: field(formData, 'project'),
      label: field(formData, 'label'),
    });
    refresh();
    const t = await getTranslations('projects.settings.labels');
    return { ok: true, message: t('restoreDone', { name }) };
  });
}
