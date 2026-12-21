/**
 * @file Server actions for a project's Settings (decision 0088): its name,
 * description and lead, its staff members, the companies given access and
 * their levels, archiving and restoring it, and planning and cancelling its
 * deletion. Each sends the project's
 * key (`project`), refreshes the page and confirms with a toast; the
 * services check who may do what.
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import getReaderTimes from '@/lib/i18n/request-times';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import {
  addProjectMember,
  archiveProject,
  cancelProjectDeletion,
  changeCompanyLevel,
  describeProject,
  giveCompanyAccess,
  planProjectDeletion,
  removeCompanyAccess,
  removeProjectMember,
  renameProject,
  restoreProject,
  setProjectLead,
} from '@/server/projects';

import confirmFirstIfNeeded from '../../../_people/confirm-grant';
import refreshOnConflict from '../../../refresh-on-conflict';
import NO_LEAD from './no-lead';

/**
 * Renames the project. Its key stays.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key) and `name`.
 * @returns A confirmation, or why it failed.
 */
export async function renameProjectAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await renameProject(appContext, actor, {
      project: field(formData, 'project'),
      name: field(formData, 'name'),
    });
    refresh();
    const t = await getTranslations('projects.settings.details.name');
    return { ok: true, message: t('saved') };
  });
}

/**
 * Saves the project's description, as its lead or the staff who manage it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key) and `description` (Markdown, may be empty).
 * @returns A confirmation, or why it failed.
 */
export async function describeProjectAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await describeProject(appContext, actor, {
      project: field(formData, 'project'),
      description: field(formData, 'description'),
    });
    refresh();
    const t = await getTranslations('projects.settings.details.description');
    return { ok: true, message: t('saved') };
  });
}

/**
 * Chooses the project's lead, or none.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key) and `lead` (a user ID, or `NO_LEAD` for none).
 * @returns A confirmation, or why it failed.
 */
export async function setLeadAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const picked = field(formData, 'lead');
    const lead = picked === NO_LEAD ? '' : picked;
    await setProjectLead(appContext, actor, { project: field(formData, 'project'), lead });
    refresh();
    const t = await getTranslations('projects.settings.details.lead');
    return { ok: true, message: lead ? t('saved') : t('savedNone') };
  });
}

/**
 * Adds someone on the staff to the project's members: the one picked, or the
 * staff member who presses "Add myself".
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key) and `user` (their user ID; `me` for oneself).
 * @returns A confirmation, or why it failed.
 */
export async function addMemberAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const picked = field(formData, 'user');
    const self = picked === 'me';
    await addProjectMember(appContext, actor, {
      project: field(formData, 'project'),
      user: self ? actor.id : picked,
    });
    refresh();
    const t = await getTranslations('projects.settings.members');
    return { ok: true, message: self ? t('addedYourself') : t('added') };
  });
}

/**
 * Takes someone off the project's members.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key) and `user` (their user ID).
 * @returns A confirmation, or why it failed.
 */
export async function removeMemberAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await removeProjectMember(appContext, actor, {
      project: field(formData, 'project'),
      user: field(formData, 'user'),
    });
    refresh();
    const t = await getTranslations('projects.settings.members');
    return { ok: true, message: t('removed') };
  });
}

/**
 * Gives a company access to the project, with a level.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key), `company` (its ID) and `level`.
 * @returns A confirmation naming the company, or why it failed.
 */
export async function giveAccessAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await giveCompanyAccess(appContext, actor, {
      project: field(formData, 'project'),
      company: field(formData, 'company'),
      level: field(formData, 'level'),
    });
    refresh();
    const t = await getTranslations('projects.settings.companies');
    return { ok: true, message: t('added', { company: name }) };
  });
}

/**
 * Changes a company's level in the project.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key), `company` (its ID) and `level`.
 * @returns A confirmation, or why it failed.
 */
export async function changeLevelAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const level = field(formData, 'level');
    await changeCompanyLevel(appContext, actor, {
      project: field(formData, 'project'),
      company: field(formData, 'company'),
      level,
    });
    refresh();
    const t = await getTranslations('projects.settings.companies');
    return { ok: true, message: t('levelSaved', { level }) };
  });
}

/**
 * Takes a company's access to the project away.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key) and `company` (its ID).
 * @returns A confirmation, or why it failed.
 */
export async function removeAccessAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await removeCompanyAccess(appContext, actor, {
      project: field(formData, 'project'),
      company: field(formData, 'company'),
    });
    refresh();
    const t = await getTranslations('projects.settings.companies');
    return { ok: true, message: t('removed') };
  });
}

/**
 * Archives the project, or restores it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key) and `archived` (`yes` to archive it, `no` to restore it).
 * @returns A confirmation, or why it failed.
 */
export async function setArchivedAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const archive = field(formData, 'archived') === 'yes';
    const input = { project: field(formData, 'project') };
    const { name } = archive
      ? await archiveProject(appContext, actor, input)
      : await restoreProject(appContext, actor, input);
    refresh();
    const t = await getTranslations('projects.settings.archive');
    return { ok: true, message: archive ? t('archived', { name }) : t('restored', { name }) };
  });
}

/**
 * Plans to delete the project for good (`planProjectDeletion`). Without a
 * recent confirmation, it sends the staff Admin to confirm it's them first.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `project` (its key), `confirmKey` and `returnTo`.
 * @returns A confirmation that says when, or why it failed.
 */
export async function planDeletionAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const project = field(formData, 'project');
    const { name, dueAt } = await confirmFirstIfNeeded(
      formData,
      `/projects/${encodeURIComponent(project)}/settings`,
      () =>
        refreshOnConflict(
          planProjectDeletion(appContext, actor, {
            project,
            confirmKey: field(formData, 'confirmKey'),
          }),
        ),
    );
    refresh();
    const [t, times] = await Promise.all([
      getTranslations('projects.settings.deletion'),
      getReaderTimes(),
    ]);
    return { ok: true, message: t('done', { name, date: times.dateTime(dueAt) }) };
  });
}

/**
 * Cancels the project's planned deletion (`cancelProjectDeletion`).
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `project` (its key).
 * @returns A confirmation, or why it failed.
 */
export async function cancelDeletionAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await cancelProjectDeletion(appContext, actor, { project: field(formData, 'project') });
    refresh();
    const t = await getTranslations('projects.deletion');
    return { ok: true, message: t('cancelled') };
  });
}
