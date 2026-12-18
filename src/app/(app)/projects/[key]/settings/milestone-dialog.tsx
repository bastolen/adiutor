/**
 * @file The dialog that adds a milestone, or edits one, on a project's
 * Settings tab (decision 0088). Its text comes from
 * `projects.settings.milestones`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import TextField from '@/components/ui/text-field';
import { MILESTONE_DESCRIPTION_MAX_LENGTH, MILESTONE_NAME_MAX_LENGTH } from '@/lib/input-rules';
import { TASK_EARLIEST_DUE, TASK_LATEST_DUE } from '@/lib/tasks';

import { addMilestoneAction, changeMilestoneAction } from './milestone-actions';

/** A milestone as the dialog edits it. */
export interface EditedMilestone {
  /** Its ID, which the form sends. */
  id: string;
  /** Its name. */
  name: string;
  /** What it's about; empty for none. */
  description: string;
  /** The day it's due (`YYYY-MM-DD`), or `null` for none. */
  dueOn: string | null;
}

/**
 * A button that opens a dialog with a milestone's name, its description (one
 * line) and its due date: "Add milestone" for a new one, or "Edit" (named with the milestone
 * for screen readers) for one that's there. A success is a toast; a refusal
 * stays in the dialog, with what was typed.
 *
 * @param props - Component props.
 * @param props.project - The project's key and name.
 * @param props.project.key - The project's key.
 * @param props.project.name - The project's name.
 * @param props.milestone - The milestone to edit; without one, the dialog adds a milestone.
 */
export default function MilestoneDialog({
  project,
  milestone = undefined,
}: {
  project: { key: string; name: string };
  milestone?: EditedMilestone;
}) {
  const t = useTranslations('projects.settings.milestones');
  const fields = (
    <>
      <TextField
        label={t('nameLabel')}
        name="name"
        maxLength={MILESTONE_NAME_MAX_LENGTH}
        defaultValue={milestone?.name}
        autoComplete="off"
        required
      />
      {/* One line, as the service takes it (`milestoneDescriptionSchema` refuses line breaks). */}
      <TextField
        label={t('descriptionLabel')}
        description={t('descriptionHelp')}
        name="description"
        maxLength={MILESTONE_DESCRIPTION_MAX_LENGTH}
        defaultValue={milestone?.description}
        autoComplete="off"
      />
      <TextField
        label={t('dueLabel')}
        description={t('dueHelp')}
        name="due"
        type="date"
        min={TASK_EARLIEST_DUE}
        max={TASK_LATEST_DUE}
        defaultValue={milestone?.dueOn ?? ''}
      />
    </>
  );

  if (!milestone) {
    return (
      <ActionDialog
        action={addMilestoneAction}
        fields={{ project: project.key }}
        triggerLabel={t('add')}
        title={t('addTitle', { project: project.name })}
        description={t('addDescription')}
        confirmLabel={t('addConfirm')}
        tone="primary"
      >
        {fields}
      </ActionDialog>
    );
  }
  return (
    <ActionDialog
      action={changeMilestoneAction}
      fields={{ project: project.key, milestone: milestone.id }}
      triggerLabel={t('edit')}
      triggerAriaLabel={t('editLabel', { name: milestone.name })}
      title={t('editTitle', { name: milestone.name })}
      description={t('editDescription')}
      confirmLabel={t('save')}
      tone="primary"
    >
      {fields}
    </ActionDialog>
  );
}
