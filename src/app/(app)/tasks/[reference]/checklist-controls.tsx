/**
 * @file The controls of a task's Checklist card (decision 0088): the box
 * that ticks an item as soon as it's pressed, the dialog that edits what an
 * item says, and the field that adds one at the end. Their text comes from
 * `tasks.detail.checklist`, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useId, useRef } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import Button from '@/components/ui/button';
import ResultAlert from '@/components/ui/result-alert';
import Spinner from '@/components/ui/spinner';
import { focusRing } from '@/components/ui/styles';
import TextField from '@/components/ui/text-field';
import useFocusAfterSuccess from '@/components/ui/use-focus-after-success';
import useSaveOnPick from '@/components/ui/use-save-on-pick';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import type { ActionResult } from '@/lib/action-result';
import cn from '@/lib/cn';
import { TASK_CHECKLIST_ITEM_MAX_LENGTH } from '@/lib/input-rules';

import {
  addChecklistItemAction,
  editChecklistItemAction,
  tickChecklistItemAction,
} from './checklist-actions';

/** The box of an item: 20px, level with its text's first line, as `CheckboxField` has it. */
const box = cn(
  'mt-px size-5 shrink-0 cursor-pointer rounded-sm border-border-strong accent-primary',
  'disabled:cursor-not-allowed aria-busy:cursor-wait',
  focusRing,
);

/**
 * An item of the checklist: its box, labelled with what it says (struck
 * through once ticked), and under it who ticked it and when. For whoever
 * works on the project the box saves as soon as it's pressed
 * (`useSaveOnPick`): it shows the new state at once, stays focusable and
 * ignores presses while it saves, and shows the saved state again if the
 * change is refused, which a toast and a line under it say. For everyone
 * else it's a box that can't be pressed.
 *
 * @param props - Component props.
 * @param props.task - The task's reference, e.g. `WEB-1`.
 * @param props.item - The item's ID.
 * @param props.text - What it says.
 * @param props.checked - Whether it's ticked.
 * @param props.changes - Whether the reader may tick and untick it.
 * @param props.note - Who ticked it and when, under its text, or nothing.
 */
export function ChecklistTick({
  task,
  item,
  text,
  checked,
  changes,
  note,
}: {
  task: string;
  item: string;
  text: string;
  checked: boolean;
  changes: boolean;
  note: ReactNode;
}) {
  const t = useTranslations('tasks.detail.checklist');
  const id = useId();
  const noteId = `${id}-note`;
  const { formRef, formAction, onSubmit, result, pending, shown, pick, save } = useSaveOnPick(
    tickChecklistItemAction,
    { name: 'checked', saved: checked ? 'yes' : 'no' },
  );
  const ticked = changes ? shown === 'yes' : checked;
  return (
    <form
      ref={formRef}
      action={formAction}
      onSubmit={onSubmit}
      className="flex min-w-0 flex-col gap-1"
    >
      <input type="hidden" name="task" value={task} />
      <input type="hidden" name="item" value={item} />
      <div className="flex items-start gap-3">
        <input
          id={id}
          type="checkbox"
          checked={ticked}
          disabled={!changes}
          aria-busy={pending || undefined}
          aria-disabled={pending || undefined}
          aria-describedby={note ? noteId : undefined}
          onChange={() => {
            if (pending) {
              return;
            }
            const next = shown === 'yes' ? 'no' : 'yes';
            pick(next);
            save(next);
          }}
          className={box}
        />
        <div className="flex min-w-0 flex-col gap-0.5">
          <label
            htmlFor={id}
            className={cn(
              '-my-0.5 py-0.5 text-sm wrap-anywhere',
              ticked ? 'text-muted-foreground line-through' : 'text-foreground',
            )}
          >
            {text}
          </label>
          {note && (
            <div id={noteId} className="text-xs text-muted-foreground">
              {note}
            </div>
          )}
        </div>
        {pending && (
          <>
            <Spinner className="mt-0.5 text-muted-foreground" />
            <span className="sr-only" role="status">
              {t('saving')}
            </span>
          </>
        )}
      </div>
      {result && !result.ok && (
        <span role="alert" className="pl-8 text-xs font-medium text-danger">
          {result.message}
        </span>
      )}
    </form>
  );
}

/**
 * Edit beside an item: a dialog with what it says, which sends the text it
 * started from too, so a change someone made meanwhile isn't overwritten.
 *
 * @param props - Component props.
 * @param props.task - The task's reference.
 * @param props.item - The item's ID.
 * @param props.text - What it says now.
 */
export function EditChecklistItem({
  task,
  item,
  text,
}: {
  task: string;
  item: string;
  text: string;
}) {
  const t = useTranslations('tasks.detail.checklist');
  return (
    <ActionDialog
      action={editChecklistItemAction}
      fields={{ task, item, was: text }}
      triggerLabel={t('edit')}
      triggerAriaLabel={t('editLabel', { text })}
      title={t('editTitle')}
      description={t('editDescription')}
      confirmLabel={t('save')}
      tone="primary"
    >
      <TextField
        label={t('itemLabel')}
        name="text"
        defaultValue={text}
        maxLength={TASK_CHECKLIST_ITEM_MAX_LENGTH}
        autoComplete="off"
        required
      />
    </ActionDialog>
  );
}

/**
 * The field that adds an item at the end of the checklist, with Add. A
 * success is a toast and empties the field, which keeps focus for the next
 * one after Enter; a refusal shows above the field and as a toast, and keeps
 * what was typed. The item that fills the checklist takes the field away, and
 * focus then moves to the card's heading (`useFocusAfterSuccess`).
 *
 * @param props - Component props.
 * @param props.task - The task's reference.
 */
export function AddChecklistItem({ task }: { task: string }) {
  const t = useTranslations('tasks.detail.checklist');
  const formRef = useRef<HTMLFormElement>(null);
  const succeededRef = useFocusAfterSuccess(formRef);
  const add = useCallback(
    async (previous: ActionResult | null, formData: FormData) => {
      const next = await addChecklistItemAction(previous, formData);
      succeededRef.current = next.ok;
      return next;
    },
    [succeededRef],
  );
  const [result, formAction, pending, onSubmit] = useTransientActionState(add, null);
  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} className="flex flex-col gap-3">
      <input type="hidden" name="task" value={task} />
      <ResultAlert result={result} />
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <TextField
            label={t('newLabel')}
            name="text"
            maxLength={TASK_CHECKLIST_ITEM_MAX_LENGTH}
            autoComplete="off"
            required
          />
        </div>
        <Button type="submit" loading={pending}>
          {t('add')}
        </Button>
      </div>
    </form>
  );
}
