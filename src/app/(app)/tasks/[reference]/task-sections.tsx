/**
 * @file What a task's page adds to and folds (decision 0088): the Add menu
 * in the page's header, and the sections of the Description card (the
 * checklist, the subtasks, the linked tasks) that it adds to. A section
 * shows once it has something, with a heading that folds it, a quiet button
 * that opens its form at the end of its list (or, for the linked tasks, the
 * dialog that links one), and nothing at all while it's empty and nobody
 * asked for it: an empty section is only its name and its form, opened from
 * the Add menu (or left when its last line was removed) and taken away
 * again by Cancel. The menu's text comes from `tasks.detail.add`, which the
 * page passes through `ClientMessages`.
 */
'use client';

import {
  ChevronDown,
  Clock,
  Hash,
  Link2,
  ListChecks,
  ListTree,
  Milestone,
  Plus,
  Tag,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import Button from '@/components/ui/button';
import CollapsibleSection from '@/components/ui/collapsible-section';
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from '@/components/ui/dropdown-menu';
import { focusIsLost, focusMainContent } from '@/components/ui/focus-fallback';
import { useTransientState } from '@/components/ui/use-transient-state';
import cn from '@/lib/cn';
import type { TaskLabelView } from '@/server/tasks';

import { AddExistingSubtask } from './add-subtask';
import { LinkTaskDialog } from './link-dialogs';
import { LogTaskTimeDialog } from './log-task-time-dialog';
import { ChangeLabelsDialog, useOpenMilestoneDialog } from './milestone-labels';
import { SectionFormContext } from './section-form';
import type { TaskTimeWorker } from './task-time-fields';

/** The sections of a task's Description card. */
export type TaskSectionName = 'checklist' | 'subtasks' | 'links' | 'time';

/** No form open: what a page starts with, and goes back to when it's hidden. */
const NO_FORMS: ReadonlySet<TaskSectionName> = new Set();

/**
 * What the Add menu and the sections share.
 */
interface TaskSectionsValue {
  /** The sections whose form is open. */
  openForms: ReadonlySet<TaskSectionName>;
  /** The latest request to put the cursor in a section's field; its number tells requests apart. */
  focusRequest: { name: TaskSectionName; number: number } | null;
  /** The Add menu's button, where focus goes when an empty section's form is cancelled. */
  addButtonRef: RefObject<HTMLButtonElement | null>;
  /**
   * Opens a section's form and asks for the cursor in its field.
   *
   * @param name - The section.
   * @param opener - The control that asked, where Cancel returns focus.
   */
  openForm: (name: TaskSectionName, opener: HTMLElement | null) => void;
  /**
   * Closes a section's form. Whoever calls it places focus first.
   *
   * @param name - The section.
   */
  closeForm: (name: TaskSectionName) => void;
  /**
   * The control that opened a section's form last.
   *
   * @param name - The section.
   * @returns The control, if one opened it.
   */
  openerOf: (name: TaskSectionName) => HTMLElement | null;
}

const TaskSectionsContext = createContext<TaskSectionsValue | null>(null);

/**
 * What the Add menu and the sections share, inside {@link TaskSections}.
 *
 * @returns The shared state.
 */
function useTaskSections(): TaskSectionsValue {
  const value = use(TaskSectionsContext);
  if (value === null) {
    throw new Error('A task section needs TaskSections around it.');
  }
  return value;
}

/**
 * Holds which sections' forms are open, around the task page's header and
 * cards, so the header's Add menu can open a form in the Description card.
 * An open form is forgotten when the page is hidden (`useTransientState`):
 * an empty section someone opened isn't still there when they come back.
 *
 * @param props - Component props.
 * @param props.children - The page's content.
 */
export function TaskSections({ children }: { children: ReactNode }) {
  const [openForms, setOpenForms] = useTransientState(NO_FORMS);
  const [focusRequest, setFocusRequest] = useState<TaskSectionsValue['focusRequest']>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const openers = useRef(new Map<TaskSectionName, HTMLElement>());

  const openForm = useCallback(
    (name: TaskSectionName, opener: HTMLElement | null) => {
      if (opener) {
        openers.current.set(name, opener);
      } else {
        openers.current.delete(name);
      }
      setOpenForms((before) => new Set(before).add(name));
      setFocusRequest((before) => ({ name, number: (before?.number ?? 0) + 1 }));
    },
    [setOpenForms],
  );
  const closeForm = useCallback(
    (name: TaskSectionName) => {
      setOpenForms((before) => {
        const after = new Set(before);
        after.delete(name);
        return after;
      });
    },
    [setOpenForms],
  );
  const openerOf = useCallback((name: TaskSectionName) => openers.current.get(name) ?? null, []);

  const value = useMemo(
    () => ({ openForms, focusRequest, addButtonRef, openForm, closeForm, openerOf }),
    [openForms, focusRequest, openForm, closeForm, openerOf],
  );
  return <TaskSectionsContext value={value}>{children}</TaskSectionsContext>;
}

/**
 * Props for {@link AddToTaskMenu}.
 */
interface AddToTaskMenuProps {
  /** Whether the reader may add a checklist item now (and the checklist isn't full). */
  checklist: boolean;
  /** Whether the reader may add a subtask now (and the task takes more). */
  subtask: boolean;
  /**
   * The task to put an existing one under and another task's number for the
   * dialog's hint ("WEB-12"), when the reader may; null otherwise.
   */
  existing: { task: string; example: string } | null;
  /**
   * The task to link another one to and another task's number for the
   * dialog's hint, when the reader may link one now (and the task takes
   * more links); null otherwise.
   */
  link: { task: string; example: string } | null;
  /**
   * Whether the reader may put the task in a milestone now and it's in none
   * (a task in one changes it from its row's menu): the dialog it opens is
   * `MilestoneDialogHost`'s, which outlives this entry. Left out for no.
   */
  milestone?: boolean;
  /**
   * The task, and the labels that may be put on it, when the reader may
   * label it now and it has none (a task with labels changes them from its
   * row's menu); null otherwise. Left out for none.
   */
  labels?: { task: string; choices: readonly TaskLabelView[] } | null;
  /**
   * The task to log time on and who the reader may log it for, themselves
   * among them (empty for someone who logs only their own), when the reader
   * may log time now; null otherwise. Left out for none.
   */
  time?: { task: string; workers: readonly TaskTimeWorker[] } | null;
}

/**
 * The Add button of a task's page, in its header: a menu of what the reader
 * may add to the task now. "Checklist item" and "Subtask" open that
 * section's form in the Description card (unfolding the section) with the
 * cursor in its field, so the menu doesn't give focus back to its button;
 * "Existing task as a subtask…", "Linked task…", "Milestone…", "Labels…" and
 * "Time…" open their dialogs, which return focus to the button when they
 * close (the milestone and labels only while the task has no milestone, or
 * no labels: once it has, its row's menu changes them; the milestone's
 * dialog is `MilestoneDialogHost`'s, so it stays open when a refused save
 * takes the entry away). Both happen once the menu has closed: until then
 * it keeps focus inside itself. With nothing to add there's no button. The
 * menu's open state is transient, so it isn't still open when the reader
 * comes back to the page.
 *
 * @returns The button with its menu and dialogs, or nothing.
 */
export function AddToTaskMenu({
  checklist,
  subtask,
  existing,
  link,
  milestone = false,
  labels = null,
  time = null,
}: AddToTaskMenuProps) {
  const t = useTranslations('tasks.detail.add');
  const { addButtonRef, openForm } = useTaskSections();
  const openMilestoneDialog = useOpenMilestoneDialog();
  const [open, setOpen] = useTransientState(false);
  const [addingExisting, setAddingExisting] = useTransientState(false);
  const [linking, setLinking] = useTransientState(false);
  const [loggingTime, setLoggingTime] = useTransientState(false);
  const [labelling, setLabelling] = useTransientState(false);
  // The entry picked, answered once the menu has closed: while it's open it keeps focus inside
  // itself, so a field or a dialog that took focus before then would lose it again.
  const chosen = useRef<
    'checklist' | 'subtasks' | 'existing' | 'link' | 'milestone' | 'labels' | 'time' | null
  >(null);

  if (
    !checklist &&
    !subtask &&
    existing === null &&
    link === null &&
    !milestone &&
    !labels &&
    time === null
  ) {
    return null;
  }

  return (
    <>
      <MenuRoot open={open} onOpenChange={setOpen}>
        <MenuTrigger asChild>
          <Button ref={addButtonRef} variant="secondary" size="sm">
            <Plus aria-hidden="true" />
            {t('label')}
            <ChevronDown aria-hidden="true" />
          </Button>
        </MenuTrigger>
        <MenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            const picked = chosen.current;
            if (picked === null) {
              return;
            }
            // The form's field or the dialog takes focus, not the menu's button.
            chosen.current = null;
            event.preventDefault();
            if (picked === 'existing') {
              setAddingExisting(true);
            } else if (picked === 'link') {
              setLinking(true);
            } else if (picked === 'milestone') {
              openMilestoneDialog(addButtonRef);
            } else if (picked === 'labels') {
              setLabelling(true);
            } else if (picked === 'time') {
              setLoggingTime(true);
            } else {
              openForm(picked, addButtonRef.current);
            }
          }}
        >
          {checklist && (
            <MenuItem
              onSelect={() => {
                chosen.current = 'checklist';
              }}
            >
              <ListChecks aria-hidden="true" />
              {t('checklistItem')}
            </MenuItem>
          )}
          {subtask && (
            <MenuItem
              onSelect={() => {
                chosen.current = 'subtasks';
              }}
            >
              <ListTree aria-hidden="true" />
              {t('subtask')}
            </MenuItem>
          )}
          {existing && (
            <MenuItem
              onSelect={() => {
                chosen.current = 'existing';
              }}
            >
              <Hash aria-hidden="true" />
              {t('existing')}
            </MenuItem>
          )}
          {link && (
            <MenuItem
              onSelect={() => {
                chosen.current = 'link';
              }}
            >
              <Link2 aria-hidden="true" />
              {t('linkedTask')}
            </MenuItem>
          )}
          {milestone && (
            <MenuItem
              onSelect={() => {
                chosen.current = 'milestone';
              }}
            >
              <Milestone aria-hidden="true" />
              {t('milestone')}
            </MenuItem>
          )}
          {labels && (
            <MenuItem
              onSelect={() => {
                chosen.current = 'labels';
              }}
            >
              <Tag aria-hidden="true" />
              {t('labels')}
            </MenuItem>
          )}
          {time && (
            <MenuItem
              onSelect={() => {
                chosen.current = 'time';
              }}
            >
              <Clock aria-hidden="true" />
              {t('time')}
            </MenuItem>
          )}
        </MenuContent>
      </MenuRoot>
      {existing && (
        <AddExistingSubtask
          task={existing.task}
          example={existing.example}
          open={addingExisting}
          onOpenChange={setAddingExisting}
          returnFocusTo={addButtonRef}
        />
      )}
      {link && (
        <LinkTaskDialog
          task={link.task}
          example={link.example}
          open={linking}
          onOpenChange={setLinking}
          returnFocusTo={addButtonRef}
        />
      )}
      {labels && (
        <ChangeLabelsDialog
          task={labels.task}
          current={[]}
          choices={labels.choices}
          open={labelling}
          onOpenChange={setLabelling}
          returnFocusTo={addButtonRef}
        />
      )}
      {time && (
        <LogTaskTimeDialog
          task={time.task}
          workers={time.workers}
          open={loggingTime}
          onOpenChange={setLoggingTime}
          returnFocusTo={addButtonRef}
        />
      )}
    </>
  );
}

/**
 * Props for {@link TaskSection}.
 */
interface TaskSectionProps {
  /** Which section it is. */
  name: TaskSectionName;
  /** Its name, e.g. "Checklist". */
  title: string;
  /** How far it is, beside its name, e.g. "1 of 3 done"; empty for nothing to count. */
  note: string;
  /** How many lines it has. */
  count: number;
  /** Whether nothing in it is left to do, so it starts folded. */
  startsFolded: boolean;
  /** The text of the button that opens its form ("Add item"); null when the reader may not add. */
  addLabel?: string | null;
  /** Its form, for a reader who may add to it now; null otherwise. */
  form?: ReactNode;
  /**
   * A control of its own beside the heading for a section without a form,
   * e.g. the button that opens the dialog that links a task; null for none.
   */
  action?: ReactNode;
  /** Its lines. */
  children: ReactNode;
}

/**
 * A section of a task's Description card. With lines, its heading folds it
 * (open at first, unless nothing in it is left to do; a fold lasts while
 * the page is kept), and for whoever may add to it a quiet button beside
 * the heading opens its form at the end of the list, the cursor in its
 * field; the button, pressed again, closes it, and so does the form's
 * Cancel, which returns focus to the control that opened it. Without lines
 * it shows only while its form is open (from the Add menu, or because its
 * last line was just removed, when focus moves to its name), as its name
 * and the form, and nothing otherwise; a section without a form goes when
 * its last line does, and focus moves to its card's heading. The form keeps
 * its place and what was typed when the first line arrives.
 *
 * @returns The section, or nothing.
 */
export function TaskSection({
  name,
  title,
  note,
  count,
  startsFolded,
  addLabel = null,
  form = null,
  action = null,
  children,
}: TaskSectionProps) {
  const { openForms, focusRequest, addButtonRef, openForm, closeForm, openerOf } =
    useTaskSections();
  const rootRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  // Around the form, apart from the lines (a checklist's boxes are forms too).
  const formRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(!startsFolded);
  // Whether its last line went while the page was open: the section stays, with its form, also
  // once a new first line is added there, until the form is closed.
  const [emptied, setEmptied] = useTransientState(false);
  const [countBefore, setCountBefore] = useState(count);
  if (countBefore !== count) {
    setCountBefore(count);
    if (count === 0 && countBefore > 0) {
      setEmptied(true);
    }
  }

  const filled = count > 0;
  const formShown = form !== null && (openForms.has(name) || emptied);
  // A form that opens unfolds its section.
  if (formShown && !open) {
    setOpen(true);
  }

  // The cursor goes in the field of a form that was just asked for; a page shown again runs
  // this once more, so it remembers which request it answered.
  const answered = useRef(0);
  useEffect(() => {
    if (focusRequest?.name === name && focusRequest.number !== answered.current) {
      answered.current = focusRequest.number;
      formRef.current?.querySelector<HTMLInputElement>('input:not([type="hidden"])')?.focus();
    }
  }, [focusRequest, name]);

  // The last line went with the control that had focus: its heading changed with it, so the
  // section's name takes focus here, before anything else looks for a place; a section that went
  // with it (no form to keep it) hands focus to its card's heading instead.
  const countSeen = useRef(count);
  const cardRef = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (countSeen.current > 0 && count === 0 && focusIsLost()) {
      const place = rootRef.current ?? cardRef.current;
      place?.querySelector<HTMLElement>('[data-card-heading]')?.focus();
    }
    countSeen.current = count;
    cardRef.current = rootRef.current?.parentElement?.closest('[data-card]') ?? cardRef.current;
  }, [count]);

  /** Closes the form where it is: focus stays on the control that was pressed. */
  const close = useCallback(() => {
    closeForm(name);
    setEmptied(false);
  }, [closeForm, name, setEmptied]);

  /** Cancel: focus goes back to the control that opened the form, then the form closes. */
  const cancel = useCallback(() => {
    const opener = openerOf(name);
    const target = opener?.isConnected ? opener : addButtonRef.current;
    if (target?.isConnected) {
      target.focus();
    } else {
      focusMainContent();
    }
    close();
  }, [openerOf, name, addButtonRef, close]);

  if (!filled && !formShown) {
    return null;
  }

  // Beside the heading of a section with lines: the button that opens its form, else its own action.
  const formButton =
    form !== null && addLabel !== null ? (
      <Button
        ref={addRef}
        type="button"
        variant="quiet"
        size="sm"
        aria-expanded={formShown}
        onClick={() => {
          if (formShown) {
            close();
          } else {
            openForm(name, addRef.current);
          }
        }}
      >
        <Plus aria-hidden="true" />
        {addLabel}
      </Button>
    ) : null;

  return (
    <div ref={rootRef}>
      <CollapsibleSection
        title={title}
        note={filled && note !== '' ? note : undefined}
        collapsible={filled}
        open={!filled || open}
        onOpenChange={(next) => {
          if (!next) {
            close();
          }
          setOpen(next);
        }}
        actions={filled ? (formButton ?? action) : null}
      >
        {filled ? children : null}
        {formShown ? (
          <SectionFormContext value={cancel}>
            <div ref={formRef} className={cn(filled && 'pt-3')}>
              {form}
            </div>
          </SectionFormContext>
        ) : null}
      </CollapsibleSection>
    </div>
  );
}
