/**
 * @file The controls of a task's Subtasks card that add to it (decision
 * 0088): a field that creates a subtask from its title, a link to the
 * new-task form for one with every detail, and a dialog that puts an
 * existing task of the project under this one by its number. Their text
 * comes from `tasks.detail.subtasks`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useRef } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import Button from '@/components/ui/button';
import ResultAlert from '@/components/ui/result-alert';
import TextField from '@/components/ui/text-field';
import useFocusAfterSuccess from '@/components/ui/use-focus-after-success';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import type { ActionResult } from '@/lib/action-result';
import { TASK_REFERENCE_MAX_LENGTH, TASK_TITLE_MAX_LENGTH } from '@/lib/input-rules';

import { addSubtaskAction, createSubtaskAction } from './subtask-actions';

/**
 * The field that creates a subtask from its title, with Add, and Add with
 * details beside it, which opens the new-task form for a subtask of this
 * task. A success is a toast and empties the field, which keeps focus for
 * the next one after Enter; a refusal shows above the field and as a toast,
 * and keeps what was typed. The subtask that fills the task takes the field
 * away, and focus then moves to the card's heading (`useFocusAfterSuccess`).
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
      </div>
    </form>
  );
}

/**
 * A button that opens a dialog to put an existing task of the project under
 * this one, by its number with or without the key.
 *
 * @param props - Component props.
 * @param props.task - The parent's reference, e.g. `WEB-1`.
 * @param props.example - Another task's number as it's shown, e.g. "WEB-12", for the hint.
 */
export function AddExistingSubtask({ task, example }: { task: string; example: string }) {
  const t = useTranslations('tasks.detail.subtasks');
  return (
    <ActionDialog
      action={addSubtaskAction}
      fields={{ task }}
      triggerLabel={t('addExisting')}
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
