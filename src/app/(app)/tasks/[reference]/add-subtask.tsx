/**
 * @file The controls of a task's subtasks (decision 0088): the form in the
 * Subtasks section that creates a subtask from its title, with a link to
 * the new-task form for one with every detail; the dialog, opened from the
 * page's Add menu, that puts an existing task of the project under this one
 * by its number; and a subtask's "⋯" menu, which takes it off. Their text
 * comes from `tasks.detail.subtasks`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { type RefObject, useCallback, useRef } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import Button from '@/components/ui/button';
import ResultAlert from '@/components/ui/result-alert';
import RowMenu from '@/components/ui/row-menu';
import TextField from '@/components/ui/text-field';
import useFocusAfterSuccess from '@/components/ui/use-focus-after-success';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import type { ActionResult } from '@/lib/action-result';
import { TASK_REFERENCE_MAX_LENGTH, TASK_TITLE_MAX_LENGTH } from '@/lib/input-rules';

import { useCancelSectionForm } from './section-form';
import { addSubtaskAction, createSubtaskAction, removeSubtaskAction } from './subtask-actions';

/**
 * The form that creates a subtask from its title, with Add, then Add with
 * details, which opens the new-task form for a subtask of this task, and
 * inside the Subtasks section a quiet Cancel that closes it, focus back on
 * the control that opened it. A success is a toast and empties the field,
 * which keeps focus for the next one after Enter, so the form stays open
 * while subtasks are added; a refusal shows above the field and as a toast,
 * and keeps what was typed. The subtask that fills the task takes the form
 * away, and focus then moves to the section's heading
 * (`useFocusAfterSuccess`).
 *
 * @param props - Component props.
 * @param props.task - The parent's reference, e.g. `WEB-1`.
 * @param props.detailsHref - The new-task form for a subtask of it.
 */
export function QuickAddSubtask({ task, detailsHref }: { task: string; detailsHref: string }) {
  const t = useTranslations('tasks.detail.subtasks');
  const formRef = useRef<HTMLFormElement>(null);
  const succeededRef = useFocusAfterSuccess(formRef);
  const create = useCallback(
    async (previous: ActionResult | null, formData: FormData) => {
      const next = await createSubtaskAction(previous, formData);
      succeededRef.current = next.ok;
      return next;
    },
    [succeededRef],
  );
  const [result, formAction, pending, onSubmit] = useTransientActionState(create, null);
  const cancel = useCancelSectionForm();
  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} className="flex flex-col gap-3">
      <input type="hidden" name="task" value={task} />
      <ResultAlert result={result} />
      <TextField
        label={t('newLabel')}
        description={t('newHint')}
        name="title"
        maxLength={TASK_TITLE_MAX_LENGTH}
        autoComplete="off"
        required
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={pending}>
          {t('add')}
        </Button>
        <Button asChild variant="secondary">
          <Link href={detailsHref}>{t('addWithDetails')}</Link>
        </Button>
        {cancel && (
          <Button type="button" variant="quiet" onClick={cancel}>
            {t('cancel')}
          </Button>
        )}
      </div>
    </form>
  );
}

/**
 * The dialog that puts an existing task of the project under this one, by
 * its number with or without the key. Its caller opens it (`open`), from the
 * page's Add menu, and focus goes back to `returnFocusTo` when it closes.
 *
 * @param props - Component props.
 * @param props.task - The parent's reference, e.g. `WEB-1`.
 * @param props.example - Another task's number as it's shown, e.g. "WEB-12", for the hint.
 * @param props.open - Whether the dialog is open.
 * @param props.onOpenChange - Called when it asks to open or close.
 * @param props.returnFocusTo - What gets focus when it closes, e.g. the Add menu's button.
 */
export function AddExistingSubtask({
  task,
  example,
  open,
  onOpenChange,
  returnFocusTo,
}: {
  task: string;
  example: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusTo: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations('tasks.detail.subtasks');
  return (
    <ActionDialog
      action={addSubtaskAction}
      fields={{ task }}
      open={open}
      onOpenChange={onOpenChange}
      returnFocusTo={returnFocusTo}
      title={t('addExistingTitle')}
      description={t('addExistingDescription')}
      confirmLabel={t('addExistingConfirm')}
      tone="primary"
    >
      <TextField
        label={t('numberLabel')}
        name="subtask"
        maxLength={TASK_REFERENCE_MAX_LENGTH}
        description={t('numberHint', { example })}
        autoComplete="off"
        required
      />
    </ActionDialog>
  );
}

/**
 * The "⋯" menu at the end of a subtask's line, named after the subtask,
 * with "Remove from this task", which takes it off (the task itself stays).
 * When the line goes, focus moves to the section's heading (`RowMenu`).
 *
 * @param props - Component props.
 * @param props.task - The parent's reference, e.g. `WEB-1`.
 * @param props.subtask - The subtask's reference, e.g. `WEB-2`.
 */
export function SubtaskMenu({ task, subtask }: { task: string; subtask: string }) {
  const t = useTranslations('tasks.detail.subtasks');
  return (
    <RowMenu
      label={t('actionsFor', { reference: subtask })}
      items={[
        {
          key: 'remove',
          label: t('remove'),
          action: removeSubtaskAction,
          fields: { task, subtask },
        },
      ]}
    />
  );
}
