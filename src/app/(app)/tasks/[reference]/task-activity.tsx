/**
 * @file A task's activity (decision 0088): its comments, and every change of
 * its status, priority, due date and title, newest first, as the service
 * gives them a chunk at a time. Each comment names who wrote it and when,
 * and each change is one sentence that names who made it. Creating the task
 * and editing a text leave no entry: the page says who created it, and an
 * edited text says so itself. Its text comes from the `tasks` namespace.
 */
import { CalendarClock, CircleDot, Flag, type LucideIcon, Pencil } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import RelativeTime from '@/components/ui/relative-time';
import ShowEarlierLink from '@/components/ui/show-earlier-link';
import TextLink from '@/components/ui/text-link';
import { isCalendarDay } from '@/lib/calendar';
import { formatCalendarDay } from '@/lib/format';
import { isTaskChangeKind, isTaskPriority, isTaskStatus, type TaskChangeKind } from '@/lib/tasks';
import type { TaskEntryView, TaskPerson, TaskView } from '@/server/tasks';

import TaskPersonLine, {
  TaskAvatar,
  taskPersonHref,
  useTaskPersonName,
} from '../../_tasks/task-person';
import TaskText from '../../_tasks/task-text';
import EditableTaskText from './editable-task-text';
import TaskEditedNote from './task-edited-note';

/** The icon of each kind of change. */
const CHANGE_ICONS: Record<TaskChangeKind, LucideIcon> = {
  status: CircleDot,
  priority: Flag,
  due: CalendarClock,
  title: Pencil,
};

/**
 * Makes the renderer of the `<person>` tag in a change's sentence: the name
 * of who made it, as a link to their user page for the readers who got
 * their ID, plain text for everyone else. Defined outside the component, so
 * React never sees a new component type on a render.
 *
 * @param person - Who made the change.
 * @returns The renderer `t.rich` takes for the tag.
 */
function personTag(person: TaskPerson) {
  const href = taskPersonHref(person);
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
 * A comment: the author's avatar, their name and when, "Edited" for an
 * edited one, and the text, with its Edit button for the author while they
 * may edit it (`body.edit`).
 *
 * @param props - Component props.
 * @param props.task - The task's reference.
 * @param props.entry - The comment.
 * @param props.address - The whole address of the task's page, for the note above copied code.
 */
function CommentEntry({
  task,
  entry,
  address,
}: {
  task: string;
  entry: TaskEntryView;
  address: string;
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
    <li className="flex gap-3">
      <TaskAvatar person={entry.author} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <TaskPersonLine person={entry.author}>
          <span className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
            <RelativeTime date={entry.createdAt} />
            {body && <TaskEditedNote text={body} id={entry.id} source={source} />}
          </span>
        </TaskPersonLine>
        {body?.edit ? (
          <EditableTaskText task={task} comment={entry.id} edit={body.edit}>
            {text}
          </EditableTaskText>
        ) : (
          text
        )}
      </div>
    </li>
  );
}

/**
 * A change: its icon, its sentence and when.
 *
 * @param props - Component props.
 * @param props.entry - The change.
 * @param props.kind - What it changed.
 */
function ChangeEntry({ entry, kind }: { entry: TaskEntryView; kind: TaskChangeKind }) {
  const Icon = CHANGE_ICONS[kind];
  return (
    <li className="flex gap-3">
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground">
        <Icon aria-hidden="true" className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-sm wrap-anywhere text-muted-foreground">
          <ChangeText entry={entry} kind={kind} />
        </p>
        <span className="text-sm text-muted-foreground">
          <RelativeTime date={entry.createdAt} />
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
 * @returns The list of entries, or a line saying there are none.
 */
export default function TaskActivity({
  task,
  address,
  earlierHref,
}: {
  task: TaskView;
  address: string;
  earlierHref: string | null;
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
            <CommentEntry key={entry.id} task={task.reference} entry={entry} address={address} />
          );
        }
        // Only the changes of the task's own values: who was assigned or removed isn't listed.
        return isTaskChangeKind(entry.kind) ? (
          <ChangeEntry key={entry.id} entry={entry} kind={entry.kind} />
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
