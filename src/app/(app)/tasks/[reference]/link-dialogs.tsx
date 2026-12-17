/**
 * @file The dialogs of a task's page that link something to it (decisions
 * 0088 and 0090): another task of the project, by its number and the way
 * they're linked, from the Linked tasks card; a request, by its number, from
 * the Requests card. Their text comes from `tasks.detail.links` and
 * `tasks.detail.requests`, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import SelectField from '@/components/ui/select-field';
import TextField from '@/components/ui/text-field';
import { REQUEST_REFERENCE_MAX_LENGTH, TASK_REFERENCE_MAX_LENGTH } from '@/lib/input-rules';
import { TASK_LINK_KINDS } from '@/lib/tasks';

import { linkRequestAction, linkTaskAction } from './link-actions';

/**
 * A button that opens a dialog to link another task of the project to this
 * one: how they're linked, as seen from this task (Related first), and the
 * other's number with or without the key.
 *
 * @param props - Component props.
 * @param props.task - This task's reference, e.g. `WEB-1`.
 * @param props.example - Another task's number as it's shown, e.g. "WEB-12", for the hint.
 */
export function LinkTaskDialog({ task, example }: { task: string; example: string }) {
  const t = useTranslations('tasks.detail.links');
  return (
    <ActionDialog
      action={linkTaskAction}
      fields={{ task }}
      triggerLabel={t('add')}
      title={t('addTitle')}
      description={t('addDescription')}
      confirmLabel={t('addConfirm')}
      tone="primary"
    >
      <SelectField
        label={t('kindLabel')}
        name="kind"
        // In the order of `TASK_LINK_KINDS`: Related first, the link that says least.
        options={TASK_LINK_KINDS.map((kind) => ({ value: kind, label: t('kind', { kind }) }))}
        defaultValue="related"
      />
      <TextField
        label={t('numberLabel')}
        name="other"
        maxLength={TASK_REFERENCE_MAX_LENGTH}
        description={t('numberHint', { example })}
        autoComplete="off"
        required
      />
    </ActionDialog>
  );
}

/**
 * A button that opens a dialog to link a request to this task, by its
 * number with or without the prefix.
 *
 * @param props - Component props.
 * @param props.task - This task's reference, e.g. `WEB-1`.
 * @param props.example - A request's number as it's shown, e.g. "AD-142", for the hint.
 */
export function LinkRequestDialog({ task, example }: { task: string; example: string }) {
  const t = useTranslations('tasks.detail.requests');
  return (
    <ActionDialog
      action={linkRequestAction}
      fields={{ task }}
      triggerLabel={t('add')}
      title={t('addTitle')}
      description={t('addDescription')}
      confirmLabel={t('addConfirm')}
      tone="primary"
    >
      <TextField
        label={t('numberLabel')}
        name="request"
        maxLength={REQUEST_REFERENCE_MAX_LENGTH}
        description={t('numberHint', { example })}
        autoComplete="off"
        required
      />
    </ActionDialog>
  );
}
