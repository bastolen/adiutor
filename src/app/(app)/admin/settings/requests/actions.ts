/**
 * @file Server actions for the Requests tab of Settings: the prefix request
 * numbers are shown with and the type of requests raised by email; adding,
 * editing, reordering, archiving and restoring request types and custom
 * fields; adding, editing, archiving and restoring tags and SLAs;
 * the business hours and closed days SLA times are counted with; and the
 * settings of logged time.
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field, { fieldValues, textFields } from '@/lib/form-data';
import { hoursNoticeSwitches } from '@/lib/hours';
import { SLA_TIMES_MAX_TYPES } from '@/lib/input-rules';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { setHoursSettings } from '@/server/hours';
import { setRequestPrefix } from '@/server/people/staff';
import {
  addRequestField,
  addRequestType,
  addTag,
  archiveRequestField,
  archiveRequestType,
  archiveTag,
  moveRequestField,
  moveRequestType,
  restoreRequestField,
  restoreRequestType,
  setEmailRequestType,
  restoreTag,
  setRatingsEnabled,
  updateRequestField,
  updateRequestType,
  updateTag,
} from '@/server/requests';
import {
  addClosedDay,
  addSla,
  archiveSla,
  removeClosedDay,
  restoreSla,
  setBusinessHours,
  type SlaInput,
  updateSla,
} from '@/server/slas';

/**
 * Sets the prefix request numbers are shown with.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `prefix`.
 * @returns A confirmation, or why it failed.
 */
export async function saveRequestPrefixAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await setRequestPrefix(appContext, actor, field(formData, 'prefix'));
    refresh();
    const t = await getTranslations('admin.settings.requests.requestNumbers');
    return { ok: true, message: t('saved') };
  });
}

/**
 * Chooses the type requests raised by email get.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `type`, a request type's key.
 * @returns A confirmation, or why it failed.
 */
export async function saveEmailRequestTypeAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await setEmailRequestType(appContext, actor, field(formData, 'type'));
    refresh();
    const t = await getTranslations('admin.settings.requests.emailRequests');
    return { ok: true, message: t('saved') };
  });
}

/**
 * The fields of a request type's form.
 *
 * @param formData - Fields `name`, `description` and `startingPriority`, and, while logging time
 *   is turned on, `timeCountsShown` with the `timeCounts` checkbox (`yes` when ticked).
 * @returns The fields; whether time counts only when the form showed it.
 */
function typeFields(formData: FormData) {
  return {
    name: field(formData, 'name'),
    description: field(formData, 'description'),
    startingPriority: field(formData, 'startingPriority'),
    ...(field(formData, 'timeCountsShown') === 'yes' && {
      timeCounts: field(formData, 'timeCounts') === 'yes',
    }),
  };
}

/**
 * Adds a request type.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `name`, `description` and `startingPriority`, and, while logging time
 *   is on, `timeCountsShown` and `timeCounts` (see `typeFields`).
 * @returns A confirmation, or why it failed.
 */
export async function addRequestTypeAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await addRequestType(appContext, actor, typeFields(formData));
    refresh();
    const t = await getTranslations('admin.settings.requests.requestTypes');
    return { ok: true, message: t('added') };
  });
}

/**
 * Changes a request type's name, what it's for, its starting priority and
 * whether its time counts.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `type` (its key), `name`, `description` and `startingPriority`, and,
 *   while logging time is on, `timeCountsShown` and `timeCounts` (see `typeFields`).
 * @returns A confirmation, or why it failed.
 */
export async function updateRequestTypeAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await updateRequestType(appContext, actor, {
      type: field(formData, 'type'),
      ...typeFields(formData),
    });
    refresh();
    const t = await getTranslations('admin.settings.requests.requestTypes');
    return { ok: true, message: t('saved', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Moves a request type one place up or down.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `type` (its key) and `direction` (`up` or `down`).
 * @returns A confirmation, or why it failed.
 */
export async function moveRequestTypeAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await moveRequestType(appContext, actor, {
      type: field(formData, 'type'),
      direction: field(formData, 'direction'),
    });
    refresh();
    const t = await getTranslations('admin.settings.requests.requestTypes');
    return { ok: true, message: t('moved') };
  });
}

/**
 * Archives a request type. The confirmation names it as the service found it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `type` (its key).
 * @returns A confirmation, or why it failed.
 */
export async function archiveRequestTypeAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await archiveRequestType(appContext, actor, { type: field(formData, 'type') });
    refresh();
    const t = await getTranslations('admin.settings.requests.requestTypes');
    return { ok: true, message: t('archivedDone', { name }) };
  });
}

/**
 * Restores an archived request type. The confirmation names it as the
 * service found it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `type` (its key).
 * @returns A confirmation, or why it failed.
 */
export async function restoreRequestTypeAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await restoreRequestType(appContext, actor, { type: field(formData, 'type') });
    refresh();
    const t = await getTranslations('admin.settings.requests.requestTypes');
    return { ok: true, message: t('restored', { name }) };
  });
}

/**
 * Adds a tag.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `name` and `tone`.
 * @returns A confirmation, or why it failed.
 */
export async function addTagAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await addTag(appContext, actor, {
      name: field(formData, 'name'),
      tone: field(formData, 'tone'),
    });
    refresh();
    const t = await getTranslations('admin.settings.requests.tags');
    return { ok: true, message: t('added') };
  });
}

/**
 * Changes a tag's name and tone.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `tag` (its key), `name` and `tone`.
 * @returns A confirmation, or why it failed.
 */
export async function updateTagAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await updateTag(appContext, actor, {
      tag: field(formData, 'tag'),
      name: field(formData, 'name'),
      tone: field(formData, 'tone'),
    });
    refresh();
    const t = await getTranslations('admin.settings.requests.tags');
    return { ok: true, message: t('saved', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Archives a tag. The confirmation names it as the service found it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `tag` (its key).
 * @returns A confirmation, or why it failed.
 */
export async function archiveTagAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await archiveTag(appContext, actor, { tag: field(formData, 'tag') });
    refresh();
    const t = await getTranslations('admin.settings.requests.tags');
    return { ok: true, message: t('archivedDone', { name }) };
  });
}

/**
 * Restores an archived tag. The confirmation names it as the service found it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `tag` (its key).
 * @returns A confirmation, or why it failed.
 */
export async function restoreTagAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await restoreTag(appContext, actor, { tag: field(formData, 'tag') });
    refresh();
    const t = await getTranslations('admin.settings.requests.tags');
    return { ok: true, message: t('restored', { name }) };
  });
}

/**
 * Reads the SLA dialog's fields: the name, and per type its counting and
 * times. The form is read in one pass, with at most one type past the
 * limit, which the service then refuses: it's read before the service
 * checks who sent it, so a crafted form can't make it costly.
 *
 * @param formData - Fields `name`, `types` (each type's key, once per type), and per type
 *   `counting.<key>`, `responseHours.<key>`, `responseMinutes.<key>`, `resolutionHours.<key>` and
 *   `resolutionMinutes.<key>`.
 * @returns The SLA's input.
 */
function slaInput(formData: FormData): SlaInput {
  const fields = textFields(formData);
  const types = [...new Set(fieldValues(formData, 'types'))].slice(0, SLA_TIMES_MAX_TYPES + 1);
  /**
   * One of a type's fields.
   *
   * @param name - The field's name before the type's key.
   * @param type - The type's key.
   * @returns Its value, or an empty string when it's missing.
   */
  const of = (name: string, type: string) => fields.get(`${name}.${type}`) ?? '';
  return {
    name: fields.get('name') ?? '',
    times: types.map((type) => ({
      type,
      counting: of('counting', type),
      responseHours: of('responseHours', type),
      responseMinutes: of('responseMinutes', type),
      resolutionHours: of('resolutionHours', type),
      resolutionMinutes: of('resolutionMinutes', type),
    })),
  };
}

/**
 * Adds an SLA with its name and times.
 *
 * @param _previous - The previous result (unused).
 * @param formData - The dialog's fields (see `slaInput`).
 * @returns A confirmation, or why it failed.
 */
export async function addSlaAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await addSla(appContext, actor, slaInput(formData));
    refresh();
    const t = await getTranslations('admin.settings.requests.slas');
    return { ok: true, message: t('added') };
  });
}

/**
 * Edits an SLA's name and times.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `sla` (its ID), and the dialog's fields (see `slaInput`).
 * @returns A confirmation, or why it failed.
 */
export async function updateSlaAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await updateSla(appContext, actor, {
      sla: field(formData, 'sla'),
      ...slaInput(formData),
    });
    refresh();
    const t = await getTranslations('admin.settings.requests.slas');
    return { ok: true, message: t('saved', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Archives an SLA. The confirmation names it as the service found it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `sla` (its ID).
 * @returns A confirmation, or why it failed.
 */
export async function archiveSlaAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await archiveSla(appContext, actor, { sla: field(formData, 'sla') });
    refresh();
    const t = await getTranslations('admin.settings.requests.slas');
    return { ok: true, message: t('archivedDone', { name }) };
  });
}

/**
 * Restores an archived SLA. The confirmation names it as the service found it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `sla` (its ID).
 * @returns A confirmation, or why it failed.
 */
export async function restoreSlaAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await restoreSla(appContext, actor, { sla: field(formData, 'sla') });
    refresh();
    const t = await getTranslations('admin.settings.requests.slas');
    return { ok: true, message: t('restored', { name }) };
  });
}

/**
 * Sets the business hours and working days.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `opensAt` and `closesAt` (`HH:MM`), and `workingDays` (one per day,
 *   from Monday, 1).
 * @returns A confirmation, or why it failed.
 */
export async function setBusinessHoursAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await setBusinessHours(appContext, actor, {
      opensAt: field(formData, 'opensAt'),
      closesAt: field(formData, 'closesAt'),
      workingDays: fieldValues(formData, 'workingDays'),
    });
    refresh();
    const t = await getTranslations('admin.settings.requests.businessHours');
    return { ok: true, message: t('saved', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Turns logging time on or off, and sets what it's rounded up to, what
 * reserved hours are low below and which emails about them go out.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `enabled` (`yes` when ticked), `rounding` (minutes), `lowHours`,
 *   `lowMinutes` and `emails` (once per ticked email, `HOURS_NOTICE_KINDS`).
 * @returns A confirmation, or why it failed.
 */
export async function setHoursSettingsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await setHoursSettings(appContext, actor, {
      enabled: field(formData, 'enabled') === 'yes',
      rounding: field(formData, 'rounding'),
      lowHours: field(formData, 'lowHours'),
      lowMinutes: field(formData, 'lowMinutes'),
      emails: hoursNoticeSwitches(fieldValues(formData, 'emails')),
    });
    refresh();
    const t = await getTranslations('admin.settings.requests.time');
    return { ok: true, message: t('saved', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Turns ratings of done requests on or off (decision 0079).
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `enabled` (`yes` when ticked).
 * @returns A confirmation, or why it failed.
 */
export async function setRatingsEnabledAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await setRatingsEnabled(
      appContext,
      actor,
      field(formData, 'enabled') === 'yes',
    );
    refresh();
    const t = await getTranslations('admin.settings.requests.ratings');
    return { ok: true, message: t('saved', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Adds a closed day.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `day` (`YYYY-MM-DD`) and `name`.
 * @returns A confirmation, or why it failed.
 */
export async function addClosedDayAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await addClosedDay(appContext, actor, {
      day: field(formData, 'day'),
      name: field(formData, 'name'),
    });
    refresh();
    const t = await getTranslations('admin.settings.requests.closedDays');
    return { ok: true, message: t('added') };
  });
}

/**
 * Removes a closed day. The confirmation names it as the service found it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `closedDay` (its ID).
 * @returns A confirmation, or why it failed.
 */
export async function removeClosedDayAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await removeClosedDay(appContext, actor, {
      closedDay: field(formData, 'closedDay'),
    });
    refresh();
    const t = await getTranslations('admin.settings.requests.closedDays');
    return { ok: true, message: t('removed', { name }) };
  });
}

/**
 * The fields of a custom field's form, whenever it's saved.
 *
 * @param formData - Fields `name`, `description`, `placement`, the `required` checkbox (`yes`
 *   when ticked) and, for a choice field, its options in order: `optionKey` (empty for a new
 *   one), `optionName` and `optionArchived` (`yes` or `no`) for each.
 * @returns The fields.
 */
function fieldFormFields(formData: FormData) {
  const keys = fieldValues(formData, 'optionKey');
  const archived = fieldValues(formData, 'optionArchived');
  return {
    name: field(formData, 'name'),
    description: field(formData, 'description'),
    required: field(formData, 'required') === 'yes',
    placement: field(formData, 'placement'),
    options: fieldValues(formData, 'optionName').map((name, index) => ({
      ...(keys[index] && { key: keys[index] }),
      name,
      archived: archived[index] === 'yes',
    })),
  };
}

/**
 * Adds a custom field.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `kind`, `filledBy`, the `multiple` checkbox (`yes` when ticked), and
 *   those of `fieldFormFields`.
 * @returns A confirmation, or why it failed.
 */
export async function addFieldAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await addRequestField(appContext, actor, {
      ...fieldFormFields(formData),
      kind: field(formData, 'kind'),
      filledBy: field(formData, 'filledBy'),
      multiple: field(formData, 'multiple') === 'yes',
    });
    refresh();
    const t = await getTranslations('admin.settings.requests.fields');
    return { ok: true, message: t('added') };
  });
}

/**
 * Changes a custom field's name, hint, whether it's required, where it shows
 * and a choice field's options.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `field` (its key), and those of `fieldFormFields`.
 * @returns A confirmation, or why it failed.
 */
export async function updateFieldAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await updateRequestField(appContext, actor, {
      field: field(formData, 'field'),
      ...fieldFormFields(formData),
    });
    refresh();
    const t = await getTranslations('admin.settings.requests.fields');
    return { ok: true, message: t('saved', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Moves a custom field one place up or down.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `field` (its key) and `direction` (`up` or `down`).
 * @returns A confirmation, or why it failed.
 */
export async function moveFieldAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await moveRequestField(appContext, actor, {
      field: field(formData, 'field'),
      direction: field(formData, 'direction'),
    });
    refresh();
    const t = await getTranslations('admin.settings.requests.fields');
    return { ok: true, message: t('moved') };
  });
}

/**
 * Archives a custom field. The confirmation names it as the service found it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `field` (its key).
 * @returns A confirmation, or why it failed.
 */
export async function archiveFieldAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await archiveRequestField(appContext, actor, {
      field: field(formData, 'field'),
    });
    refresh();
    const t = await getTranslations('admin.settings.requests.fields');
    return { ok: true, message: t('archivedDone', { name }) };
  });
}

/**
 * Restores an archived custom field. The confirmation names it as the
 * service found it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `field` (its key).
 * @returns A confirmation, or why it failed.
 */
export async function restoreFieldAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await restoreRequestField(appContext, actor, {
      field: field(formData, 'field'),
    });
    refresh();
    const t = await getTranslations('admin.settings.requests.fields');
    return { ok: true, message: t('restored', { name }) };
  });
}
