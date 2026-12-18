/**
 * @file The "Edit details" dialog on a task's page: its title, priority,
 * due date and estimate. Its text comes from `tasks.detail.editDetails` and
 * the priorities' from `tasks.priority`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import DurationFields from '@/components/ui/duration-fields';
import SelectField from '@/components/ui/select-field';
import TextField from '@/components/ui/text-field';
import { TASK_TITLE_MAX_LENGTH } from '@/lib/input-rules';
import {
  TASK_EARLIEST_DUE,
  TASK_ESTIMATE_MAX_HOURS,
  TASK_LATEST_DUE,
  TASK_PRIORITIES,
  type TaskPriority,
} from '@/lib/tasks';

import { updateTaskDetailsAction } from './actions';

/** A task's details as the dialog starts with them. */
export interface TaskDetailsValues {
  /** The title. */
  title: string;
  /** The priority. */
  priority: TaskPriority;
  /** The due date (`YYYY-MM-DD`), or `null` for none. */
  due: string | null;
  /** How long it's expected to take, in minutes, or `null` for no estimate. */
  estimate: number | null;
}

/**
 * The dialog's fields. The values they started from go with them
 * (`was_title`, `was_priority`, `was_due`, `was_estimate`), so a detail a
 * colleague changed since the page was loaded is refused rather than
 * overwritten. They're the
 * details the dialog opened with, kept while it's open, also when the page
 * behind it is refreshed: the fields don't follow a refresh either, and the
 * two have to stay what the editor saw.
 *
 * @param props - Component props.
 * @param props.details - The task's details as they are.
 */
function DetailsFields({ details }: { details: TaskDetailsValues }) {
  const t = useTranslations('tasks.detail.editDetails');
  const tPriority = useTranslations('tasks.priority');
  const [started] = useState(details);

  return (
    <>
      <input type="hidden" name="was_title" value={started.title} />
      <input type="hidden" name="was_priority" value={started.priority} />
      <input type="hidden" name="was_due" value={started.due ?? ''} />
      <input type="hidden" name="was_estimate" value={started.estimate ?? ''} />
      <TextField
        label={t('titleLabel')}
        name="title"
        maxLength={TASK_TITLE_MAX_LENGTH}
        defaultValue={started.title}
        autoComplete="off"
        required
      />
      <SelectField
        label={t('priorityLabel')}
        name="priority"
        options={TASK_PRIORITIES.map((value) => ({
          value,
          label: tPriority('label', { priority: value }),
        }))}
        defaultValue={started.priority}
      />
      <TextField
        label={t('dueLabel')}
        name="due"
        type="date"
        min={TASK_EARLIEST_DUE}
        max={TASK_LATEST_DUE}
        defaultValue={started.due ?? ''}
      />
      <DurationFields
        legend={t('estimateLabel')}
        hoursName="estimate_hours"
        minutesName="estimate_minutes"
        maxHours={TASK_ESTIMATE_MAX_HOURS}
        minutes={started.estimate}
        description={t('estimateHint')}
      />
    </>
  );
}

/**
 * A button that opens a dialog to change a task's title, priority, due
 * date and estimate (each of the last two emptied for none). Each change
 * shows in the task's activity. When a colleague changed a detail
 * meanwhile, the dialog says so and stays open; the page behind it then shows the task as it is, which the dialog starts
 * from when it's opened again.
 *
 * @param props - Component props.
 * @param props.task - The task's reference, e.g. `ABC-12`.
 * @param props.details - Its details as they are.
 */
export default function EditTaskDetails({
  task,
  details,
}: {
  task: string;
  details: TaskDetailsValues;
}) {
  const t = useTranslations('tasks.detail.editDetails');
  return (
    <ActionDialog
      action={updateTaskDetailsAction}
      fields={{ task }}
      triggerLabel={t('button')}
      title={t('title')}
      description={t('description')}
      confirmLabel={t('save')}
      tone="primary"
    >
      <DetailsFields details={details} />
    </ActionDialog>
  );
}
