/**
 * @file A task's activity (decision 0088): its comments, every change of
 * its status, priority, due date and title, everyone assigned to it or
 * removed, every subtask added or removed (or, on a subtask, its parent
 * taken or left), every change of its milestone and every label put on it or
 * taken off, newest first, as the service gives them a chunk at a
 * time. Each comment names who wrote it and when, and each change is one
 * sentence that names who made it (and whom they assigned or removed, or
 * which task they added or removed, a link to its page). Creating the task,
 * editing a text and subscribing leave no entry: the page says who created
 * it, an edited text says so itself, and who's subscribed is in its details.
 * Its text comes from the `tasks` namespace.
 */
import {
  CalendarClock,
  CircleDot,
  CornerLeftUp,
  Flag,
  Link2,
  Link2Off,
  ListMinus,
  ListPlus,
  type LucideIcon,
  Milestone,
  Pencil,
  Tag,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import RelativeTime from '@/components/ui/relative-time';
import ShowEarlierLink from '@/components/ui/show-earlier-link';
import { focusRing } from '@/components/ui/styles';
import TextLink from '@/components/ui/text-link';
import { isCalendarDay } from '@/lib/calendar';
import cn from '@/lib/cn';
import { formatCalendarDay } from '@/lib/format';
import {
  isTaskChangeKind,
  isTaskPriority,
  isTaskRelationKind,
  isTaskStatus,
  taskCommentAnchor,
  type TaskChangeKind,
  type TaskRelationKind,
  taskPath,
} from '@/lib/tasks';
import type { TaskEntryView, TaskPerson, TaskView } from '@/server/tasks';

import { attachedCount } from '../../_attachments/attachment-list';
import type { Attaching } from '../../_attachments/attachment-picker';
import LabelBadge from '../../_projects/label-badge';
import TaskPersonLine, {
  TaskAvatar,
  taskPersonHref,
  useTaskPersonName,
} from '../../_tasks/task-person';
import TaskText from '../../_tasks/task-text';
import EditableTaskText from './editable-task-text';
import TaskAttachmentList from './task-attachment-list';
import TaskEditedNote from './task-edited-note';

/** The icon of each kind of change. */
const CHANGE_ICONS: Record<TaskChangeKind, LucideIcon> = {
  status: CircleDot,
  priority: Flag,
  due: CalendarClock,
  title: Pencil,
};

/**
 * Makes the renderer of a person's tag in a change's sentence (`<person>`
 * for who made it, `<assignee>` for whom they assigned or removed): their
 * name, as a link to their user page for the readers who got their ID,
 * plain text for everyone else. Defined outside the component, so React
 * never sees a new component type on a render.
 *
 * @param person - The person; `null` for nobody the reader can be told of.
 * @returns The renderer `t.rich` takes for the tag.
 */
function personTag(person: TaskPerson | null) {
  const href = person && taskPersonHref(person);
  return function PersonName(chunks: ReactNode) {
    return href ? (
      <TextLink href={href}>{chunks}</TextLink>
    ) : (
      <span className="font-medium text-foreground">{chunks}</span>
    );
  };
}

/**
 * What a change did, as one sentence that names who made it ("Ann changed
 * the status from To do to In progress.", "You removed the due date."). A
 * title is said as it was written, never as a link. A value this version
 * doesn't know is shown as it was stored.
 *
 * @param props - Component props.
 * @param props.entry - The change.
 * @param props.kind - What it changed.
 */
function ChangeText({ entry, kind }: { entry: TaskEntryView; kind: TaskChangeKind }) {
  const t = useTranslations('tasks');
  const locale = useLocale();
  const nameOf = useTaskPersonName();
  const who = {
    self: entry.author.isViewer ? 'yes' : 'no',
    name: nameOf(entry.author),
    person: personTag(entry.author),
  };
  const from = entry.from ?? '';
  const to = entry.to ?? '';
  switch (kind) {
    case 'status': {
      /**
       * A status in the reader's words.
       *
       * @param status - The stored status.
       * @returns Its label.
       */
      const label = (status: string) =>
        isTaskStatus(status) ? t('status.label', { status }) : status;
      return t.rich('detail.entry.status', { ...who, from: label(from), to: label(to) });
    }
    case 'priority': {
      /**
       * A priority in the reader's words.
       *
       * @param priority - The stored priority.
       * @returns Its label.
       */
      const label = (priority: string) =>
        isTaskPriority(priority) ? t('priority.label', { priority }) : priority;
      return t.rich('detail.entry.priority', { ...who, from: label(from), to: label(to) });
    }
    case 'due': {
      /**
       * A due date as the reader's language writes a day.
       *
       * @param stored - The stored day, `YYYY-MM-DD`.
       * @returns The day.
       */
      const day = (stored: string) =>
        isCalendarDay(stored) ? formatCalendarDay(stored, locale) : stored;
      let change: 'set' | 'removed' | 'changed' = 'changed';
      if (entry.from === null) {
        change = 'set';
      } else if (entry.to === null) {
        change = 'removed';
      }
      return t.rich('detail.entry.due', { ...who, change, from: day(from), to: day(to) });
    }
    default:
      return t.rich('detail.entry.title', { ...who, from, to });
  }
}

/**
 * Whom an `assignees` entry is about, as its sentence says it: the one who
 * made it (themselves), the reader (you), someone by name, or someone whose
 * name the reader can't be given.
 *
 * @param entry - The entry.
 * @returns The choice its sentence takes (`whom`).
 */
function whomOf(entry: TaskEntryView): 'themselves' | 'you' | 'named' | 'someone' {
  if (entry.personIsAuthor) {
    return 'themselves';
  }
  if (entry.person?.isViewer) {
    return 'you';
  }
  return entry.person?.name ? 'named' : 'someone';
}

/**
 * Someone assigned to the task or removed from it: one sentence that names
 * who did it and whom ("Ann assigned Pat to this task.", "You removed
 * yourself from this task."), each name a link to their user page for the
 * readers who got their ID.
 *
 * @param props - Component props.
 * @param props.entry - The entry.
 */
function AssigneeText({ entry }: { entry: TaskEntryView }) {
  const t = useTranslations('tasks.detail.entry');
  const nameOf = useTaskPersonName();
  const { person } = entry;
  return t.rich('assignees', {
    change: entry.to === 'assigned' ? 'assigned' : 'unassigned',
    self: entry.author.isViewer ? 'yes' : 'no',
    whom: whomOf(entry),
    name: nameOf(entry.author),
    person: personTag(entry.author),
    assigneeName: person ? nameOf(person) : '',
    assignee: personTag(person),
  });
}

/**
 * Makes the renderer of the other task's tag (`<task>`) in a subtask's or a
 * parent's sentence: its number, as a link to its page. Defined outside the
 * component, so React never sees a new component type on a render.
 *
 * @param reference - The other task's number with its key.
 * @returns The renderer `t.rich` takes for the tag.
 */
function taskTag(reference: string) {
  return function TaskNumber(chunks: ReactNode) {
    return (
      <TextLink href={taskPath(reference)} className="font-mono">
        {chunks}
      </TextLink>
    );
  };
}

/**
 * A subtask added or removed (`subtasks`, on its parent), the task put under
 * a parent or taken off one (`parent`, on the subtask), or another task
 * linked or unlinked (`link`, on both, saying how as seen from this task):
 * one sentence that names who did it and the other task, by its number (a
 * link to its page) and its title as it is now. A task the reader can't be
 * told of is left unnamed.
 *
 * @param props - Component props.
 * @param props.entry - The entry.
 * @param props.kind - Which side it's on.
 */
function RelationText({ entry, kind }: { entry: TaskEntryView; kind: TaskRelationKind }) {
  const t = useTranslations('tasks.detail.entry');
  const nameOf = useTaskPersonName();
  const other = entry.otherTask;
  return t.rich(kind, {
    change: entry.to === 'added' ? 'added' : 'removed',
    link: entry.linkKind ?? 'related',
    self: entry.author.isViewer ? 'yes' : 'no',
    known: other ? 'yes' : 'no',
    name: nameOf(entry.author),
    person: personTag(entry.author),
    reference: other?.reference ?? '',
    title: other?.title ?? '',
    task: taskTag(other?.reference ?? ''),
  });
}

/**
 * A change of the task's milestone: put in one, moved to another or taken
 * out, naming the milestones as they are now. A milestone the reader can't
 * be told of (none of the project's) is left unnamed.
 *
 * @param props - Component props.
 * @param props.entry - The entry.
 */
function MilestoneText({ entry }: { entry: TaskEntryView }) {
  const t = useTranslations('tasks.detail.entry');
  const nameOf = useTaskPersonName();
  const to = entry.milestone;
  const from = entry.fromMilestone;
  let change = 'other';
  if (to && from) {
    change = 'moved';
  } else if (to) {
    change = 'put';
  } else if (from) {
    change = 'removed';
  }
  return t.rich('milestone', {
    change,
    self: entry.author.isViewer ? 'yes' : 'no',
    name: nameOf(entry.author),
    person: personTag(entry.author),
    from: from?.name ?? '',
    to: to?.name ?? '',
  });
}

/**
 * Makes the renderer of a label's tag (`<label>`) in a sentence: its name in
 * a badge of its tone. Defined outside the component, so React never sees a
 * new component type on a render.
 *
 * @param label - The label.
 * @returns The renderer `t.rich` takes for the tag.
 */
function labelTag(label: NonNullable<TaskEntryView['label']>) {
  return function LabelName(chunks: ReactNode) {
    return <LabelBadge name={chunks} tone={label.tone} wrap />;
  };
}

/**
 * A label put on the task or taken off, naming it as it is now, in a badge
 * of its tone.
 *
 * @param props - Component props.
 * @param props.entry - The entry.
 */
function LabelText({ entry }: { entry: TaskEntryView }) {
  const t = useTranslations('tasks.detail.entry');
  const nameOf = useTaskPersonName();
  const { label } = entry;
  return t.rich('labels', {
    change: entry.to === 'added' ? 'added' : 'removed',
    self: entry.author.isViewer ? 'yes' : 'no',
    known: label ? 'yes' : 'no',
    name: nameOf(entry.author),
    person: personTag(entry.author),
    labelName: label?.name ?? '',
    label: label ? labelTag(label) : () => null,
  });
}

/**
 * The icon of an entry about another task: what happened to the list of
 * subtasks, the parent, or the links.
 */
const RELATION_ICONS: Record<TaskRelationKind, Record<'added' | 'removed', LucideIcon>> = {
  subtasks: { added: ListPlus, removed: ListMinus },
  parent: { added: CornerLeftUp, removed: CornerLeftUp },
  link: { added: Link2, removed: Link2Off },
};

/**
 * A comment: the author's avatar, their name and when, "Edited" for an
 * edited one, and the text, with its Edit button for the author while they
 * may edit it (`body.edit`), then its files. Its anchor
 * (`taskCommentAnchor`) is where the Files card links to; the link focuses
 * it, though it's never in the tab order.
 *
 * @param props - Component props.
 * @param props.task - The task's reference.
 * @param props.entry - The comment.
 * @param props.address - The whole address of the task's page, for the note above copied code.
 * @param props.attaching - What attaching needs, while people can attach files.
 */
function CommentEntry({
  task,
  entry,
  address,
  attaching,
}: {
  task: string;
  entry: TaskEntryView;
  address: string;
  attaching: Attaching | null;
}) {
  const nameOf = useTaskPersonName();
  const { body } = entry;
  const source = { url: address, writer: nameOf(entry.author), at: entry.createdAt };
  const text = body && (
    <TaskText
      text={body}
      id={entry.id}
      className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground"
      source={source}
    />
  );
  return (
    <li
      id={taskCommentAnchor(entry.id)}
      // Focused only when a link brings the reader to it; never in the tab order.
      tabIndex={-1}
      className={cn(
        'flex scroll-mt-4 gap-3 rounded-lg lg:scroll-mt-6',
        'target:outline-2 target:outline-offset-[6px] target:outline-border-strong',
        focusRing,
      )}
    >
      <TaskAvatar person={entry.author} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <TaskPersonLine person={entry.author}>
          <span className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
            <RelativeTime date={entry.createdAt} />
            {body && <TaskEditedNote text={body} id={entry.id} source={source} />}
          </span>
        </TaskPersonLine>
        {body?.edit ? (
          <EditableTaskText
            task={task}
            comment={entry.id}
            edit={body.edit}
            attaching={attaching}
            attached={attachedCount(body.attachments)}
          >
            {text}
          </EditableTaskText>
        ) : (
          text
        )}
        <TaskAttachmentList task={task} attachments={body?.attachments} />
      </div>
    </li>
  );
}

/**
 * An entry told in one sentence: its icon, the sentence and when.
 *
 * @param props - Component props.
 * @param props.icon - What kind of entry it is, at a glance.
 * @param props.at - When it happened.
 * @param props.children - The sentence.
 */
function SentenceEntry({
  icon: Icon,
  at,
  children,
}: {
  icon: LucideIcon;
  at: Date;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground">
        <Icon aria-hidden="true" className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-sm wrap-anywhere text-muted-foreground">{children}</p>
        <span className="text-sm text-muted-foreground">
          <RelativeTime date={at} />
        </span>
      </div>
    </li>
  );
}

/**
 * The task's activity, newest first. When there's more than is loaded, a
 * link after the oldest entry shown loads earlier ones (`?earlier=n`);
 * without any entry yet, it says so.
 *
 * @param props - Component props.
 * @param props.task - The task, as its reader gets it.
 * @param props.address - The whole address of the task's page, for the note above code copied
 *   from a comment.
 * @param props.earlierHref - The page with earlier entries, or `null` when all are shown (or as
 *   many as a page may).
 * @param props.attaching - What attaching needs, while people can attach files.
 * @returns The list of entries, or a line saying there are none.
 */
export default function TaskActivity({
  task,
  address,
  earlierHref,
  attaching = null,
}: {
  task: TaskView;
  address: string;
  earlierHref: string | null;
  attaching?: Attaching | null;
}) {
  const t = useTranslations('tasks.detail');
  const { entries, total } = task.history;
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('noActivity')}</p>;
  }
  return (
    <ol className="flex flex-col gap-5">
      {entries.map((entry) => {
        if (entry.kind === 'comment') {
          return (
            <CommentEntry
              key={entry.id}
              task={task.reference}
              entry={entry}
              address={address}
              attaching={attaching}
            />
          );
        }
        if (entry.kind === 'assignees') {
          // Someone assigned or removed: a person with a plus or a minus.
          return (
            <SentenceEntry
              key={entry.id}
              icon={entry.to === 'assigned' ? UserPlus : UserMinus}
              at={entry.createdAt}
            >
              <AssigneeText entry={entry} />
            </SentenceEntry>
          );
        }
        if (isTaskRelationKind(entry.kind)) {
          return (
            <SentenceEntry
              key={entry.id}
              icon={RELATION_ICONS[entry.kind][entry.to === 'added' ? 'added' : 'removed']}
              at={entry.createdAt}
            >
              <RelationText entry={entry} kind={entry.kind} />
            </SentenceEntry>
          );
        }
        if (entry.kind === 'milestone') {
          return (
            <SentenceEntry key={entry.id} icon={Milestone} at={entry.createdAt}>
              <MilestoneText entry={entry} />
            </SentenceEntry>
          );
        }
        if (entry.kind === 'labels') {
          return (
            <SentenceEntry key={entry.id} icon={Tag} at={entry.createdAt}>
              <LabelText entry={entry} />
            </SentenceEntry>
          );
        }
        // A change of one of the task's own values; a kind this version doesn't know isn't listed.
        return isTaskChangeKind(entry.kind) ? (
          <SentenceEntry key={entry.id} icon={CHANGE_ICONS[entry.kind]} at={entry.createdAt}>
            <ChangeText entry={entry} kind={entry.kind} />
          </SentenceEntry>
        ) : null;
      })}
      {earlierHref && (
        <li>
          <ShowEarlierLink href={earlierHref}>
            {t('showEarlier', { count: total - entries.length })}
          </ShowEarlierLink>
        </li>
      )}
    </ol>
  );
}
