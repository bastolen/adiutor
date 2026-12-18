/**
 * @file The "⋯" menu of an entry in a task's Time section (decision 0093):
 * Change, which opens the dialog that corrects the time with its fields as
 * they are, and Remove, which asks first. Both send the version the page
 * showed (the dialog the one it opened with), so a change made meanwhile isn't lost. Its text comes from
 * `tasks.detail.time`, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { type RefObject, useRef } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import RowMenu from '@/components/ui/row-menu';
import { useTransientState } from '@/components/ui/use-transient-state';

import TaskTimeFields, { type TaskTimeFieldValues } from './task-time-fields';
import { changeTaskTimeAction, removeTaskTimeAction } from './time-actions';

/** What names an entry in the texts that are about it. */
export interface TaskTimeWhich {
  /** Its length, e.g. "1 h 30 min". */
  time: string;
  /** Who worked it. */
  name: string;
  /** The day, as the reader's language writes it. */
  day: string;
}

/**
 * The dialog that corrects logged time, its fields as they are
 * ({@link TaskTimeFields}). The worker never changes, so it has no person
 * field. A refusal stays in the dialog, with what was typed; time changed or
 * removed meanwhile refreshes the page behind it.
 *
 * @param props - Component props.
 * @param props.task - The task's reference.
 * @param props.time - The logged time's ID.
 * @param props.version - Its version, which the change sends back.
 * @param props.values - The time as it is.
 * @param props.open - Whether the dialog is open.
 * @param props.onOpenChange - Called when it asks to open or close.
 * @param props.returnFocusTo - What gets focus when it closes: the entry's menu button.
 */
export function ChangeTaskTimeDialog({
  task,
  time,
  version,
  values,
  open,
  onOpenChange,
  returnFocusTo,
}: {
  task: string;
  time: string;
  version: number;
  values: TaskTimeFieldValues;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusTo: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations('tasks.detail.time');
  return (
    <ActionDialog
      action={changeTaskTimeAction}
      fields={{ task, time, version: String(version) }}
      open={open}
      onOpenChange={onOpenChange}
      returnFocusTo={returnFocusTo}
      title={t('changeTitle')}
      description={t('changeDescription')}
      confirmLabel={t('changeConfirm')}
      tone="primary"
    >
      <TaskTimeFields workers={[]} values={values} />
    </ActionDialog>
  );
}

/**
 * The "⋯" menu at the end of an entry's line, named after the entry: Change
 * (which opens {@link ChangeTaskTimeDialog}) and Remove, which asks first.
 * When the entry goes, focus moves to the section's heading (`RowMenu`).
 *
 * @param props - Component props.
 * @param props.task - The task's reference.
 * @param props.time - The entry's ID.
 * @param props.version - Its version, as the page showed it.
 * @param props.values - The time as it is.
 * @param props.which - What names it, for the menu's name and the question.
 */
export function TaskTimeMenu({
  task,
  time,
  version,
  values,
  which,
}: {
  task: string;
  time: string;
  version: number;
  values: TaskTimeFieldValues;
  which: TaskTimeWhich;
}) {
  const t = useTranslations('tasks.detail.time');
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [changing, setChanging] = useTransientState(false);
  // The version the dialog opened with: a refused change refreshes the page behind it, which
  // hands this menu the newer version, but the dialog keeps sending the one its fields began
  // with, so a second Save is refused too instead of overwriting the change unseen.
  const [openedWith, setOpenedWith] = useTransientState(version);
  /** Opens the dialog that changes the time, remembering the version it shows. */
  const change = () => {
    setOpenedWith(version);
    setChanging(true);
  };
  return (
    <>
      <RowMenu
        label={t('actionsFor', { ...which })}
        buttonRef={buttonRef}
        items={[
          {
            key: 'change',
            label: t('change'),
            onSelect: change,
            opensDialog: true,
          },
          {
            key: 'remove',
            label: t('remove'),
            tone: 'danger',
            action: removeTaskTimeAction,
            fields: { task, time, version: String(version) },
            confirm: {
              title: t('removeTitle'),
              description: t('removeDescription', { ...which }),
              confirmLabel: t('removeConfirm'),
            },
          },
        ]}
      />
      <ChangeTaskTimeDialog
        task={task}
        time={time}
        version={openedWith}
        values={values}
        open={changing}
        onOpenChange={setChanging}
        returnFocusTo={buttonRef}
      />
    </>
  );
}
