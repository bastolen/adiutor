/**
 * @file A staff Admin's "Delete task" dialog on a task's page (decision
 * 0100): what goes for good and what stays, and the task's number to type
 * before it does. Its text comes from `tasks.detail.deletion`, which the
 * page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import TextField from '@/components/ui/text-field';
import { TASK_REFERENCE_MAX_LENGTH } from '@/lib/input-rules';

import { deleteTaskAction } from './actions';

/**
 * A button that opens a dialog to delete the task for good. It sends a staff
 * Admin who hasn't lately to confirm it's them first, before anything is
 * typed. Afterwards the project's tasks load afresh, since this page is gone:
 * a navigation within the app would keep it, with the deleted texts, in the
 * browser. Only in this tab, as another may hold something half written.
 *
 * @param props - Component props.
 * @param props.reference - The task's number as it's shown, e.g. "ABC-12", which they type to confirm.
 * @param props.project - The key of its project, whose tasks open afterwards.
 * @param props.hasTime - Whether time is logged on it, to say that it goes too.
 * @param props.hasSubtasks - Whether it has subtasks, to say that they stay.
 */
export default function DeleteTaskDialog({
  reference,
  project,
  hasTime,
  hasSubtasks,
}: {
  reference: string;
  project: string;
  hasTime: boolean;
  hasSubtasks: boolean;
}) {
  const t = useTranslations('tasks.detail.deletion');
  return (
    <ActionDialog
      action={deleteTaskAction}
      fields={{ task: reference }}
      triggerLabel={t('open')}
      triggerVariant="danger-subtle"
      title={t('title', { reference })}
      description={t('description')}
      confirmLabel={t('confirm')}
      confirmFirst
      loadOnSuccess={`/projects/${project}/tasks`}
      loadEveryTab={false}
    >
      {hasTime && <p className="text-sm text-muted-foreground">{t('timeGoes')}</p>}
      {hasSubtasks && <p className="text-sm text-muted-foreground">{t('subtasksStay')}</p>}
      <TextField
        label={t('numberLabel')}
        name="confirmNumber"
        maxLength={TASK_REFERENCE_MAX_LENGTH}
        description={t('numberHint', { reference })}
        autoComplete="off"
        spellCheck={false}
        required
      />
    </ActionDialog>
  );
}
