/**
 * @file The controls of a task's page that change its milestone and its
 * labels (decision 0088), for whoever works on the project: the dialogs
 * (a select of the milestones it may be put in, a searchable multi-select of
 * the labels), opened from the header's Add menu while the task has none, and
 * from the "⋯" menu of the Details card's Milestone and Labels rows once it
 * has. A milestone is changed from the one the page showed, and a label
 * change sends the labels ticked and those the task had when the dialog
 * opened, so only what its user changed is saved. Their text comes from
 * `tasks.detail.milestone` and `tasks.detail.labels`, which the page passes
 * through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { type RefObject, useRef, useState } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import MultiSelectField, { type MultiSelectOption } from '@/components/ui/multi-select-field';
import RowMenu from '@/components/ui/row-menu';
import SelectField from '@/components/ui/select-field';
import { useTransientState } from '@/components/ui/use-transient-state';
import { MAX_LABELS_PER_TASK } from '@/lib/input-rules';
import type { TaskLabelView, TaskMilestoneView } from '@/server/tasks';

import LabelBadge from '../../_projects/label-badge';
import { changeTaskLabelsAction, setTaskMilestoneAction } from './actions';

/**
 * The dialog that puts a task in a milestone or moves it to another: a
 * select of the milestones it may be put in, the one it's in chosen. It
 * sends the milestone the page showed (`from`), so a change that a
 * colleague's came before is refused. Its caller opens it (`open`), and
 * focus goes back to `returnFocusTo` when it closes.
 *
 * @param props - Component props.
 * @param props.task - The task's reference, e.g. `WEB-12`.
 * @param props.current - The milestone the task is in, or `null` for none.
 * @param props.milestones - The milestones to choose from (`TaskChoices.milestones`).
 * @param props.open - Whether the dialog is open.
 * @param props.onOpenChange - Called when it asks to open or close.
 * @param props.returnFocusTo - What gets focus when it closes.
 */
export function ChangeMilestoneDialog({
  task,
  current,
  milestones,
  open,
  onOpenChange,
  returnFocusTo,
}: {
  task: string;
  current: TaskMilestoneView | null;
  milestones: readonly TaskMilestoneView[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusTo: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations('tasks.detail.milestone');
  return (
    <ActionDialog
      action={setTaskMilestoneAction}
      fields={{ task, from: current?.id ?? '' }}
      open={open}
      onOpenChange={onOpenChange}
      returnFocusTo={returnFocusTo}
      title={t('title')}
      description={t('description')}
      confirmLabel={t('save')}
      tone="primary"
    >
      <SelectField
        label={t('selectLabel')}
        name="milestone"
        options={milestones.map(({ id, name, closed }) => ({
          value: id,
          label: t('option', { name, closed: closed ? 'yes' : 'no' }),
        }))}
        defaultValue={current?.id ?? ''}
        placeholder={t('placeholder')}
      />
    </ActionDialog>
  );
}

/**
 * The dialog's field of labels: the project's labels in use, and an archived
 * one only while the task has it (shown, and removable, but not to be added
 * again; the service sends only those). The labels the task had when the
 * dialog opened go with it (`was_label`), so a label a colleague added or
 * removed since the page loaded, which this user left alone, stays as the
 * colleague left it. Both are kept while the dialog is open, also when the
 * page behind it is refreshed.
 *
 * @param props - Component props.
 * @param props.choices - The labels to offer.
 * @param props.current - The task's labels.
 */
function LabelFields({
  choices,
  current,
}: {
  choices: readonly TaskLabelView[];
  current: readonly TaskLabelView[];
}) {
  const t = useTranslations('tasks.detail.labels');
  const [started] = useState(() => ({
    options: choices.map(({ key, name, tone, archived }): MultiSelectOption => ({
      value: key,
      label: name,
      disabled: archived,
      /**
       * Draws the label as it's shown everywhere: its name in a badge of its tone.
       *
       * @param label - The name, with what matched the search marked.
       * @returns The label's badge.
       */
      render: (label) => <LabelBadge name={label} tone={tone} wrap />,
    })),
    current: current.map(({ key }) => key),
  }));

  return (
    <>
      {started.current.map((key) => (
        <input key={key} type="hidden" name="was_label" value={key} />
      ))}
      <MultiSelectField
        label={t('selectLabel')}
        name="label"
        options={started.options}
        defaultValue={started.current}
        max={MAX_LABELS_PER_TASK}
        placeholder={t('placeholder')}
        emptyText={t('empty')}
      />
    </>
  );
}

/**
 * The dialog that changes a task's labels. Each label put on or taken off
 * shows in the task's activity. Its caller opens it (`open`), and focus goes
 * back to `returnFocusTo` when it closes.
 *
 * @param props - Component props.
 * @param props.task - The task's reference, e.g. `WEB-12`.
 * @param props.current - The task's labels.
 * @param props.choices - The labels to choose from (`TaskChoices.labels`).
 * @param props.open - Whether the dialog is open.
 * @param props.onOpenChange - Called when it asks to open or close.
 * @param props.returnFocusTo - What gets focus when it closes.
 */
export function ChangeLabelsDialog({
  task,
  current,
  choices,
  open,
  onOpenChange,
  returnFocusTo,
}: {
  task: string;
  current: readonly TaskLabelView[];
  choices: readonly TaskLabelView[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusTo: RefObject<HTMLElement | null>;
}) {
  const t = useTranslations('tasks.detail.labels');
  return (
    <ActionDialog
      action={changeTaskLabelsAction}
      fields={{ task }}
      open={open}
      onOpenChange={onOpenChange}
      returnFocusTo={returnFocusTo}
      title={t('title')}
      description={t('description', { maximum: MAX_LABELS_PER_TASK })}
      confirmLabel={t('save')}
      tone="primary"
    >
      <LabelFields choices={choices} current={current} />
    </ActionDialog>
  );
}

/**
 * The "⋯" menu of the Details card's Milestone row: "Change milestone…"
 * (opens {@link ChangeMilestoneDialog}, which gives focus back to the menu's
 * button) and "Remove from milestone", which takes the task out of it from
 * the milestone the page showed. The dialog's open state is transient, so
 * it isn't still open when the reader comes back to the page.
 *
 * @param props - Component props.
 * @param props.task - The task's reference.
 * @param props.milestone - The milestone it's in.
 * @param props.milestones - The milestones to choose from.
 */
export function MilestoneMenu({
  task,
  milestone,
  milestones,
}: {
  task: string;
  milestone: TaskMilestoneView;
  milestones: readonly TaskMilestoneView[];
}) {
  const t = useTranslations('tasks.detail.milestone');
  const [open, setOpen] = useTransientState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <RowMenu
        label={t('menuLabel')}
        buttonRef={buttonRef}
        items={[
          {
            key: 'change',
            label: t('change'),
            opensDialog: true,
            // Nothing else to choose: only the milestone it's in.
            disabled: milestones.every(({ id }) => id === milestone.id),
            /** Opens the dialog that changes the milestone. */
            onSelect: () => setOpen(true),
          },
          {
            key: 'remove',
            label: t('remove'),
            action: setTaskMilestoneAction,
            fields: { task, milestone: '', from: milestone.id },
          },
        ]}
      />
      <ChangeMilestoneDialog
        task={task}
        current={milestone}
        milestones={milestones}
        open={open}
        onOpenChange={setOpen}
        returnFocusTo={buttonRef}
      />
    </>
  );
}

/**
 * The "⋯" menu of the Details card's Labels row: "Change labels…", which
 * opens {@link ChangeLabelsDialog} and gets focus back when it closes.
 *
 * @param props - Component props.
 * @param props.task - The task's reference.
 * @param props.labels - The task's labels.
 * @param props.choices - The labels to choose from.
 */
export function LabelsMenu({
  task,
  labels,
  choices,
}: {
  task: string;
  labels: readonly TaskLabelView[];
  choices: readonly TaskLabelView[];
}) {
  const t = useTranslations('tasks.detail.labels');
  const [open, setOpen] = useTransientState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <RowMenu
        label={t('menuLabel')}
        buttonRef={buttonRef}
        items={[
          {
            key: 'change',
            label: t('change'),
            opensDialog: true,
            /** Opens the dialog that changes the labels. */
            onSelect: () => setOpen(true),
          },
        ]}
      />
      <ChangeLabelsDialog
        task={task}
        current={labels}
        choices={choices}
        open={open}
        onOpenChange={setOpen}
        returnFocusTo={buttonRef}
      />
    </>
  );
}
