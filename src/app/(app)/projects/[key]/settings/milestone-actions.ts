/**
 * @file Server actions for a project's milestones on its Settings tab
 * (decision 0088): adding, changing, closing and reopening. Each sends the
 * project's key (`project`), refreshes the page and confirms with a toast;
 * the services check who may do what.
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
  addProjectMilestone,
  changeProjectMilestone,
  closeProjectMilestone,
  reopenProjectMilestone,
} from '@/server/projects';

/**
 * Adds a milestone to the project.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key), `name`, `description` and `due` (a day, or empty).
 * @returns A confirmation, or why it failed.
 */
export async function addMilestoneAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await addProjectMilestone(appContext, actor, {
      project: field(formData, 'project'),
      name: field(formData, 'name'),
      description: field(formData, 'description'),
      due: field(formData, 'due'),
    });
    refresh();
    const t = await getTranslations('projects.settings.milestones');
    return { ok: true, message: t('added') };
  });
}

/**
 * Changes a milestone's name, description and due date.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key), `milestone` (its ID), `name`, `description` and
 *   `due`.
 * @returns A confirmation, or why it failed.
 */
export async function changeMilestoneAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await changeProjectMilestone(appContext, actor, {
      project: field(formData, 'project'),
      milestone: field(formData, 'milestone'),
      name: field(formData, 'name'),
      description: field(formData, 'description'),
      due: field(formData, 'due'),
    });
    refresh();
    const t = await getTranslations('projects.settings.milestones');
    return { ok: true, message: t('saved', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Closes a milestone: its tasks keep it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key) and `milestone` (its ID).
 * @returns A confirmation naming the milestone, or why it failed.
 */
export async function closeMilestoneAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await closeProjectMilestone(appContext, actor, {
      project: field(formData, 'project'),
      milestone: field(formData, 'milestone'),
    });
    refresh();
    const t = await getTranslations('projects.settings.milestones');
    return { ok: true, message: t('closeDone', { name }) };
  });
}

/**
 * Reopens a closed milestone.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key) and `milestone` (its ID).
 * @returns A confirmation naming the milestone, or why it failed.
 */
export async function reopenMilestoneAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await reopenProjectMilestone(appContext, actor, {
      project: field(formData, 'project'),
      milestone: field(formData, 'milestone'),
    });
    refresh();
    const t = await getTranslations('projects.settings.milestones');
    return { ok: true, message: t('reopenDone', { name }) };
  });
}
