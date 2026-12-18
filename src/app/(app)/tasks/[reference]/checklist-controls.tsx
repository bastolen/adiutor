/**
 * @file The controls of a task's Checklist section (decision 0088): the box
 * that ticks an item as soon as it's pressed, the "⋯" menu of an item (Edit,
 * Move up, Move down, Remove) with the dialog that edits what it says, and
 * the form that adds one at the end. Their text comes from
 * `tasks.detail.checklist`, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, type RefObject, useCallback, useId, useRef } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import Button from '@/components/ui/button';
import ResultAlert from '@/components/ui/result-alert';
import RowMenu from '@/components/ui/row-menu';
import Spinner from '@/components/ui/spinner';
import { focusRing } from '@/components/ui/styles';
import TextField from '@/components/ui/text-field';
import useFocusAfterSuccess from '@/components/ui/use-focus-after-success';
import useSaveOnPick from '@/components/ui/use-save-on-pick';
import { useTransientActionState, useTransientState } from '@/components/ui/use-transient-state';
import type { ActionResult } from '@/lib/action-result';
import cn from '@/lib/cn';
import { TASK_CHECKLIST_ITEM_MAX_LENGTH } from '@/lib/input-rules';

import {
  addChecklistItemAction,
  editChecklistItemAction,
  moveChecklistItemAction,
  removeChecklistItemAction,
  tickChecklistItemAction,
} from './checklist-actions';
import { useCancelSectionForm } from './section-form';

/** The box of an item: 20px, level with its text's first line, as `CheckboxField` has it. */
const box = cn(
  'mt-px size-5 shrink-0 cursor-pointer rounded-sm border-border-strong accent-primary',
  'disabled:cursor-not-allowed aria-busy:cursor-wait',
  focusRing,
);

/**
 * An item of the checklist: its box, labelled with what it says (struck
 * through once ticked), and who ticked it and when (beside the text on a
 * wide screen, under it on a narrow one). For whoever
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
 * @param props.note - Who ticked it and when, or nothing.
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
      className="flex min-w-0 flex-1 flex-col gap-1 py-1.5"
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
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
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
            <div id={noteId} className="shrink-0 text-xs text-muted-foreground">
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
 * The dialog that edits what an item says, opened by its line's menu
 * (`open`), which sends the text it opened with too (`keptFields`, however
 * the page behind it changes), so a change someone made meanwhile isn't
 * overwritten, not even by a second Save after a refusal. Focus goes back
 * to `returnFocusTo` (the menu's button) when it closes.
 *
 * @param props - Component props.
 * @param props.task - The task's reference.
 * @param props.item - The item's ID.
 * @param props.text - What it says now.
 * @param props.open - Whether the dialog is open.
 * @param props.onOpenChange - Called when it asks to open or close.
 * @param props.returnFocusTo - What gets focus when it closes.
 */
export function EditChecklistItem({
  task,
  item,
  text,
  open,
  onOpenChange,
  returnFocusTo,
}: {
  task: string;
  item: string;
  text: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusTo: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations('tasks.detail.checklist');
  return (
    <ActionDialog
      action={editChecklistItemAction}
      fields={{ task, item }}
      keptFields={{ was: text }}
      open={open}
      onOpenChange={onOpenChange}
      returnFocusTo={returnFocusTo}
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
 * The "⋯" menu at the end of an item's line, named after the item: Edit
 * (which opens {@link EditChecklistItem}), Move up and Move down (each off
 * where the item can't go further) and Remove, which asks first. When the
 * item goes, focus moves to the section's heading (`RowMenu`).
 *
 * @param props - Component props.
 * @param props.task - The task's reference.
 * @param props.item - The item's ID.
 * @param props.text - What it says.
 * @param props.first - Whether it's the first item.
 * @param props.last - Whether it's the last item.
 */
export function ChecklistItemMenu({
  task,
  item,
  text,
  first,
  last,
}: {
  task: string;
  item: string;
  text: string;
  first: boolean;
  last: boolean;
}) {
  const t = useTranslations('tasks.detail.checklist');
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useTransientState(false);
  const fields = { task, item };
  /** Opens the dialog that edits the item. */
  const edit = () => setEditing(true);
  return (
    <>
      <RowMenu
        label={t('actionsFor', { text })}
        buttonRef={buttonRef}
        items={[
          { key: 'edit', label: t('edit'), onSelect: edit, opensDialog: true },
          {
            key: 'up',
            label: t('moveUp'),
            disabled: first,
            action: moveChecklistItemAction,
            fields: { ...fields, direction: 'up' },
          },
          {
            key: 'down',
            label: t('moveDown'),
            disabled: last,
            action: moveChecklistItemAction,
            fields: { ...fields, direction: 'down' },
          },
          {
            key: 'remove',
            label: t('remove'),
            tone: 'danger',
            action: removeChecklistItemAction,
            fields,
            confirm: {
              title: t('removeTitle'),
              description: t('removeDescription', { text }),
              confirmLabel: t('removeConfirm'),
            },
          },
        ]}
      />
      <EditChecklistItem
        task={task}
        item={item}
        text={text}
        open={editing}
        onOpenChange={setEditing}
        returnFocusTo={buttonRef}
      />
    </>
  );
}

/**
 * The form that adds an item at the end of the checklist, with Add, and
 * inside the Checklist section a quiet Cancel that closes it, focus back on
 * the control that opened it. A success is a toast and empties the field,
 * which keeps focus for the next one after Enter, so the form stays open
 * while items are added; a refusal shows above the field and as a toast,
 * and keeps what was typed. The item that fills the checklist takes the
 * form away, and focus then moves to the section's heading
 * (`useFocusAfterSuccess`).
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
  const cancel = useCancelSectionForm();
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
        {cancel && (
          <Button type="button" variant="quiet" onClick={cancel}>
            {t('cancel')}
          </Button>
        )}
      </div>
    </form>
  );
}
