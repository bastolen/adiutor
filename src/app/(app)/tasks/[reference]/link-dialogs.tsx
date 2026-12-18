/**
 * @file The dialogs of a task's page that link something to it (decisions
 * 0088 and 0090): another task of the project, by its number and the way
 * they're linked, opened from the page's Add menu or the Linked tasks
 * section's "Link task" button; a request, by its number, from the Requests
 * card. Their text comes from `tasks.detail.links` and
 * `tasks.detail.requests`, which the page passes through `ClientMessages`.
 */
'use client';

import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type RefObject, useRef } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import Button from '@/components/ui/button';
import SelectField from '@/components/ui/select-field';
import TextField from '@/components/ui/text-field';
import { useTransientState } from '@/components/ui/use-transient-state';
import { REQUEST_REFERENCE_MAX_LENGTH, TASK_REFERENCE_MAX_LENGTH } from '@/lib/input-rules';
import { TASK_LINK_KINDS } from '@/lib/tasks';

import { linkRequestAction, linkTaskAction } from './link-actions';

/**
 * The dialog that links another task of the project to this one: how
 * they're linked, as seen from this task (Related first), and the other's
 * number with or without the key. Its caller opens it (`open`), and focus
 * goes back to `returnFocusTo` when it closes.
 *
 * @param props - Component props.
 * @param props.task - This task's reference, e.g. `WEB-1`.
 * @param props.example - Another task's number as it's shown, e.g. "WEB-12", for the hint.
 * @param props.open - Whether the dialog is open.
 * @param props.onOpenChange - Called when it asks to open or close.
 * @param props.returnFocusTo - What gets focus when it closes, e.g. the Add menu's button.
 */
export function LinkTaskDialog({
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
  const t = useTranslations('tasks.detail.links');
  return (
    <ActionDialog
      action={linkTaskAction}
      fields={{ task }}
      open={open}
      onOpenChange={onOpenChange}
      returnFocusTo={returnFocusTo}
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
 * The Linked tasks section's quiet "Link task" button, beside its heading,
 * which opens {@link LinkTaskDialog} and gets focus back when it closes. Its
 * open state is transient, so the dialog isn't still open when the reader
 * comes back to the page.
 *
 * @param props - Component props.
 * @param props.task - This task's reference, e.g. `WEB-1`.
 * @param props.example - Another task's number as it's shown, e.g. "WEB-12", for the hint.
 */
export function LinkTaskButton({ task, example }: { task: string; example: string }) {
  const t = useTranslations('tasks.detail.links');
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
        {t('add')}
      </Button>
      <LinkTaskDialog
        task={task}
        example={example}
        open={open}
        onOpenChange={setOpen}
        returnFocusTo={buttonRef}
      />
    </>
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
