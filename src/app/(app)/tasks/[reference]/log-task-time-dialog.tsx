/**
 * @file The "Log time" dialog of a task's page (decision 0093): the day, the
 * time worked and what was done, and, for whoever may log time for others,
 * who worked it. Opened from the page's Add menu or the Time section's
 * quiet "Log time" button. Its text comes from `tasks.detail.time`, which
 * the page passes through `ClientMessages`.
 */
'use client';

import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type RefObject, useRef } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import Button from '@/components/ui/button';
import { useTransientState } from '@/components/ui/use-transient-state';

import TaskTimeFields, { type TaskTimeWorker } from './task-time-fields';
import { logTaskTimeAction } from './time-actions';

/**
 * The dialog that logs time worked on the task ({@link TaskTimeFields}).
 * Its caller opens it (`open`), and focus goes back to `returnFocusTo` when
 * it closes. A success is a toast; a refusal stays in the dialog, with what
 * was typed.
 *
 * @param props - Component props.
 * @param props.task - The task's reference, e.g. `WR-12`.
 * @param props.workers - Who the time can be logged for, the reader among them; empty for a reader
 *   who logs only their own.
 * @param props.open - Whether the dialog is open.
 * @param props.onOpenChange - Called when it asks to open or close.
 * @param props.returnFocusTo - What gets focus when it closes, e.g. the Add menu's button.
 */
export function LogTaskTimeDialog({
  task,
  workers,
  open,
  onOpenChange,
  returnFocusTo,
}: {
  task: string;
  workers: readonly TaskTimeWorker[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusTo: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations('tasks.detail.time');
  return (
    <ActionDialog
      action={logTaskTimeAction}
      fields={{ task }}
      open={open}
      onOpenChange={onOpenChange}
      returnFocusTo={returnFocusTo}
      title={t('logTitle')}
      description={t('logDescription')}
      confirmLabel={t('logConfirm')}
      tone="primary"
    >
      <TaskTimeFields workers={workers} />
    </ActionDialog>
  );
}

/**
 * The Time section's quiet "Log time" button, beside its heading, which
 * opens {@link LogTaskTimeDialog} and gets focus back when it closes. Its
 * open state is transient, so the dialog isn't still open when the reader
 * comes back to the page.
 *
 * @param props - Component props.
 * @param props.task - The task's reference, e.g. `WR-12`.
 * @param props.workers - Who the time can be logged for, the reader among them; empty for a reader
 *   who logs only their own.
 */
export function LogTaskTimeButton({
  task,
  workers,
}: {
  task: string;
  workers: readonly TaskTimeWorker[];
}) {
  const t = useTranslations('tasks.detail.time');
  const [open, setOpen] = useTransientState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={buttonRef}
        type="button"
        variant="quiet"
        size="sm"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Plus aria-hidden="true" />
        {t('log')}
      </Button>
      <LogTaskTimeDialog
        task={task}
        workers={workers}
        open={open}
        onOpenChange={setOpen}
        returnFocusTo={buttonRef}
      />
    </>
  );
}
