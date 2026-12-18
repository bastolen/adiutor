/**
 * @file The controls of a task's page that change its milestone and its
 * labels (decision 0088), for whoever works on the project: the dialogs
 * (a select of the milestones it may be put in, a searchable multi-select of
 * the labels), opened from the header's Add menu while the task has none, and
 * from the "⋯" menu of the Details card's Milestone and Labels rows once it
 * has. A milestone is changed from the one the dialog opened with (or, to
 * take the task out of it, the one the page showed), and a label change
 * sends the labels ticked and those the task had when the dialog opened, so
 * only what its user changed is saved. The milestone dialog is held by
 * {@link MilestoneDialogHost}, around the page's header and cards, so it
 * outlives the control that opened it. Their text comes from
 * `tasks.detail.milestone` and `tasks.detail.labels`, which the page passes
 * through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import {
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useCallback,
  useRef,
  useState,
} from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import restoreFocusIfLost from '@/components/ui/focus-fallback';
import MultiSelectField, { type MultiSelectOption } from '@/components/ui/multi-select-field';
import RowMenu from '@/components/ui/row-menu';
import SelectField from '@/components/ui/select-field';
import { useTransientState } from '@/components/ui/use-transient-state';
import { MAX_LABELS_PER_TASK } from '@/lib/input-rules';
import type { TaskLabelView, TaskMilestoneView } from '@/server/tasks';

import LabelBadge from '../../_projects/label-badge';
import {
  changeTaskLabelsAction,
  removeTaskMilestoneAction,
  setTaskMilestoneAction,
} from './actions';

/**
 * Opens the milestone dialog.
 *
 * @param opener - The control that opened it, which gets focus back when it closes.
 */
type OpenMilestoneDialog = (opener: RefObject<HTMLElement | null>) => void;

const MilestoneDialogContext = createContext<OpenMilestoneDialog | null>(null);

/**
 * What opens the milestone dialog, inside {@link MilestoneDialogHost}: the
 * Add menu's "Milestone…" and the Milestone row's "Change milestone…".
 *
 * @returns The function that opens it.
 */
export function useOpenMilestoneDialog(): OpenMilestoneDialog {
  const open = use(MilestoneDialogContext);
  if (open === null) {
    throw new Error('The milestone dialog needs MilestoneDialogHost around it.');
  }
  return open;
}

/**
 * The milestone dialog's field: a select of the milestones the task may be
 * put in, the one it's in chosen, and the milestone it's in going with it
 * (`from`), so a change that a colleague's came before is refused rather
 * than overwritten. Both are what the dialog opened with, kept while it's
 * open, also when the page behind it is refreshed: after a refusal, saving
 * again is refused again, until the dialog is closed and opened on the
 * milestone as it is.
 *
 * @param props - Component props.
 * @param props.current - The milestone the task is in, or `null` for none.
 * @param props.milestones - The milestones to choose from (`TaskChoices.milestones`).
 */
function MilestoneFields({
  current,
  milestones,
}: {
  current: TaskMilestoneView | null;
  milestones: readonly TaskMilestoneView[];
}) {
  const t = useTranslations('tasks.detail.milestone');
  const [started] = useState(() => ({
    from: current?.id ?? '',
    options: milestones.map(({ id, name, closed }) => ({
      value: id,
      label: t('option', { name, closed: closed ? 'yes' : 'no' }),
    })),
  }));

  return (
    <>
      <input type="hidden" name="from" value={started.from} />
      <SelectField
        label={t('selectLabel')}
        name="milestone"
        options={started.options}
        defaultValue={started.from}
        placeholder={t('placeholder')}
      />
    </>
  );
}

/**
 * Holds the dialog that puts a task in a milestone or moves it to another,
 * around the page's header and cards, so it outlives what opened it: the Add
 * menu's "Milestone…" goes once the task is in a milestone, and the
 * Milestone row with its menu once it's in none. When a colleague changed
 * the milestone meanwhile, a save is refused and the page behind the dialog
 * refreshes, which may take either away; the dialog stays open with its
 * refusal (`errors.tasks.milestones.changed`) and the milestone it opened
 * with, like Edit details. It opens from {@link useOpenMilestoneDialog}, and
 * when it closes focus goes back to what opened it, or, once that's gone, to
 * its card's heading (or the main content, `restoreFocusIfLost`). Whether
 * it's open is transient, so it isn't when the reader comes back to the
 * page.
 *
 * @param props - Component props.
 * @param props.task - The task's reference, e.g. `WEB-12`.
 * @param props.current - The milestone the task is in, or `null` for none.
 * @param props.milestones - The milestones it may be put in (`TaskChoices.milestones`); none for a
 *   reader who may not, for whom nothing opens it and no dialog is drawn.
 * @param props.children - The page's header and cards.
 */
export function MilestoneDialogHost({
  task,
  current,
  milestones,
  children,
}: {
  task: string;
  current: TaskMilestoneView | null;
  milestones: readonly TaskMilestoneView[];
  children: ReactNode;
}) {
  const t = useTranslations('tasks.detail.milestone');
  const [open, setOpen] = useTransientState(false);
  // The control that opened it (a ref, as the page may draw it anew), and its card.
  const opener = useRef<RefObject<HTMLElement | null> | null>(null);
  const openerCard = useRef<Element | null>(null);
  // Where focus goes back when it closes: the opener, while it's still there.
  const returnFocusTo = useRef<HTMLElement | null>(null);

  const openDialog = useCallback<OpenMilestoneDialog>(
    (from) => {
      opener.current = from;
      openerCard.current = from.current?.closest('[data-card]') ?? null;
      setOpen(true);
    },
    [setOpen],
  );

  const onOpenChange = useCallback(
    (next: boolean) => {
      if (!next) {
        const target = opener.current?.current ?? null;
        returnFocusTo.current = target?.isConnected ? target : null;
        // Watches focus once the dialog has closed: should it fall to <body>, because the opener
        // is gone or the refresh after a save takes it away, its card's heading takes it.
        restoreFocusIfLost(returnFocusTo.current ?? openerCard.current);
      }
      setOpen(next);
    },
    [setOpen],
  );

  return (
    <MilestoneDialogContext value={openDialog}>
      {children}
      {/* Only for a reader who may choose a milestone, and while it's open, whatever the page says. */}
      {(open || milestones.length > 0) && (
        <ActionDialog
          action={setTaskMilestoneAction}
          fields={{ task }}
          open={open}
          onOpenChange={onOpenChange}
          returnFocusTo={returnFocusTo}
          title={t('title')}
          description={t('description')}
          confirmLabel={t('save')}
          tone="primary"
        >
          <MilestoneFields current={current} milestones={milestones} />
        </ActionDialog>
      )}
    </MilestoneDialogContext>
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
 * (opens the dialog of {@link MilestoneDialogHost}, which gives focus back
 * to the menu's button, or to the card's heading once the row is gone) and
 * "Remove from milestone", which takes the task out of it from the
 * milestone the page showed.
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
  const openDialog = useOpenMilestoneDialog();
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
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
          onSelect: () => openDialog(buttonRef),
        },
        {
          key: 'remove',
          label: t('remove'),
          action: removeTaskMilestoneAction,
          fields: { task, from: milestone.id },
        },
      ]}
    />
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
