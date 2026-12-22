/**
 * @file Reading one task as its page shows it (decision 0088): what it is,
 * its description, who it's assigned to and who's subscribed, its parent or
 * its subtasks, its milestone and labels, its history a chunk at a time
 * (newest first), and what the reader may do with it, with the milestones
 * and labels they may choose from.
 * Everything on a task is for every reader of its project, but two things:
 * the earlier versions of an edited text, which only the staff who read the
 * project see (`maySeeTaskVersions`; at most the 20 newest of each,
 * `SHOWN_TASK_TEXT_VERSIONS`, with how many older ones there are), and a
 * person's ID, which only readers who may open a user's page get
 * (`users:view`), for the link. People are shown by name and picture, never
 * by address. A text's mentions come with it, by name, and, for a reader who
 * may write in the task, with each person's key, so a mention they copy into
 * a text stays one. Each text comes with its files, and the task with every
 * file on it for the Files card (`attachments.ts`, decision 0089), and with
 * its estimate and the time logged on it (`time.ts`, decision 0093).
 */
import { and, asc, count, desc, eq, inArray, isNull, lte, or, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { task, taskEntry, taskTextVersion, user } from '@/db/schema';
import type { ProjectPermission } from '@/lib/authz/projects';
import { firstRow } from '@/lib/defined';
import { visibleName } from '@/lib/display-name';
import type { RequestTextFormat } from '@/lib/requests';
import {
  formatTaskNumber,
  mayChangeMilestoneAndLabels,
  mayChangeTaskTime,
  mayCommentOnTask,
  mayEditTaskComment,
  mayEditTaskDescription,
  mayLogTaskTime,
  mayLogTaskTimeForOthers,
  maySeeTaskVersions,
  type TaskEntryKind,
  type TaskLinkKind,
  type TaskPriority,
  type TaskStatus,
} from '@/lib/tasks';

import { getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { loadPictures } from '../people/pictures';
import { byNameThenKey } from '../person-keys';
import { labelsByIds, labelsToChoose, milestonesByIds, milestonesToChoose } from '../projects';
import { getTaskAccess } from './access';
import {
  loadTaskFiles,
  shownTaskFiles,
  type TaskAttachmentView,
  type TaskFileView,
} from './attachments';
import { loadChecklist } from './checklist';
import { labelIdsOnTasks, labelOfProject, type TaskLabelView, labelView } from './labels';
import { loadLinkedTasks } from './links';
import { editableTaskText, loadTaskMentions, type TaskTextMention } from './mentions';
import { milestoneOfProject, milestoneView, type TaskMilestoneView } from './milestone';
import { loadAssignees, loadSubscribers } from './participants';
import personKey from './person-key';
import { loadParent, loadSubtasks, type RelatedTaskView } from './subtasks';
import { loadTaskTime, timeOfEntries } from './time';

/** The person an `assignees` entry is about, as the history joins their `user` row. */
const entryPerson = alias(user, 'entry_person');

/** The other task a `subtasks` or `parent` entry is about, as the history joins its row. */
const entryTask = alias(task, 'entry_task');

/** How many entries of a task's history are loaded at a time: the latest ones first. */
export const TASK_HISTORY_CHUNK = 50;

/** How many earlier chunks a reader can add to the latest one. */
export const MAX_EARLIER_TASK_CHUNKS = 19;

/**
 * How many of a text's earlier versions the staff are given, newest first.
 * The rest are counted, never loaded: every edit keeps one, and a comment's
 * author may edit it again and again, so a page never reads or renders more
 * than this many of one text's versions. Stored versions are kept, all of
 * them.
 */
export const SHOWN_TASK_TEXT_VERSIONS = 20;

/** Someone on a task, as its readers see them: their name and picture, never their address. */
export interface TaskPerson {
  /**
   * Their user ID, for readers who may open a user's page (`users:view`: the
   * staff), where their name links to; `null` for everyone else, and when
   * their account is gone.
   */
  userId: string | null;
  /** Their name, or `null` when they have none or their account is gone: the page says "Someone". */
  name: string | null;
  /** Whether they're on the staff, so their initials take the staff's colour. */
  staff: boolean;
  /** Whether they're the one reading. */
  isViewer: boolean;
  /** Their picture's address (`loadPictures`), or `null` for their initials. */
  picture: string | null;
}

/** Someone a task's text mentions, as its reader sees them: by name, never by picture. */
export interface TaskMentionedPerson extends Omit<TaskPerson, 'picture'> {
  /**
   * Their key in the task's project (`personKey`), the one a text that's
   * being written names them with, for a reader who may write in the task
   * now (`mayCommentOnTask`, the readers the list at "@" is for): a mention
   * they copy into a text stays one. `null` for every other reader, and for
   * someone without an account or a name to show. On its own a key says
   * nothing about who someone is; who a writer may mention is checked when
   * the text is sent.
   */
  key: string | null;
}

/** An earlier version of a task's text, as the staff read it. */
export interface TaskTextVersion {
  /** Its ID, which deleting it names it with. */
  id: string;
  /**
   * The text as it was before the edit; empty once a staff Admin deleted it
   * for good (`deleted`).
   */
  text: string;
  /** Whether its text was deleted for good (decision 0099): who edited it, and when, stays. */
  deleted: boolean;
  /** Its format. */
  format: RequestTextFormat;
  /** Who edited it away. */
  editedBy: TaskPerson;
  /** When. */
  at: Date;
}

/** A task's description or a comment, as its page shows it. */
export interface TaskTextView {
  /** The text. */
  text: string;
  /** Its format. */
  format: RequestTextFormat;
  /**
   * The people the text mentions, by the ID their marker in the text names
   * (`storedMentionId`). Only the text's own: a marker with another text's
   * ID names nobody. Left out for a text that mentions nobody.
   */
  mentions?: Record<string, TaskMentionedPerson>;
  /** When it was last edited; `null` while it's as it was written. */
  editedAt: Date | null;
  /**
   * For a reader who may edit it now: the text as the editor starts from it,
   * with its mentions as ones that are being written (`editableTaskText`),
   * and how many times it was edited, which the edit sends back so an edit
   * someone made meanwhile isn't overwritten.
   */
  edit?: { markdown: string; edits: number };
  /**
   * Its earlier versions, newest first, for the staff who read the project only: at most
   * {@link SHOWN_TASK_TEXT_VERSIONS} of them.
   */
  versions?: TaskTextVersion[];
  /** For the staff: how many older versions there are besides `versions`; left out for none. */
  olderVersions?: number;
  /** The files attached to it, oldest first; left out for a text without any. */
  attachments?: TaskAttachmentView[];
}

/** One entry of a task's history. */
export interface TaskEntryView {
  /** Its ID. */
  id: string;
  /** A comment, or a change of the status, priority, due date or title. */
  kind: TaskEntryKind;
  /** Who wrote or changed it. */
  author: TaskPerson;
  /** When. */
  createdAt: Date;
  /** A comment's text; `null` for a change. */
  body: TaskTextView | null;
  /** What a change replaced (`null` for no due date), or `null` for a comment. */
  from: string | null;
  /**
   * What a change set (`null` for no due date), or `null` for a comment. For
   * someone assigned or removed, which of the two (`TASK_ASSIGNMENT_CHANGES`).
   */
  to: string | null;
  /**
   * Who someone assigned or removed is (an `assignees` entry), by name; a
   * person without a name once their account is gone. `null` for every other
   * kind.
   */
  person: TaskPerson | null;
  /**
   * Whether an `assignees` entry is about who made it: they assigned or
   * removed themselves. Said apart from `person`, since a reader without
   * `users:view` gets no IDs to compare. `false` for every other kind, and
   * once either account is gone.
   */
  personIsAuthor: boolean;
  /**
   * Whether a `time` entry's time was worked by who logged, corrected or
   * removed it, said apart from `time.worker` as `personIsAuthor` is. `false`
   * for every other kind, and once either account is gone.
   */
  workerIsAuthor: boolean;
  /**
   * The other task a `subtasks` entry (the subtask), a `parent` entry (the
   * parent) or a `link` entry (the task linked or unlinked) is about, by its
   * number and its title as it is now: a task of the same project, which
   * every reader reads. `null` for every other kind.
   */
  otherTask: RelatedTaskView | null;
  /**
   * How a `link` entry's other task was linked, as seen from this task:
   * related to it, blocking it or blocked by it. `null` for every other kind.
   */
  linkKind: TaskLinkKind | null;
  /**
   * The milestone a `milestone` entry put the task in, as it is now; `null`
   * when it took the task out of one, and for every other kind. Only a
   * milestone of the task's project, which every reader reads.
   */
  milestone: TaskMilestoneView | null;
  /**
   * The milestone a `milestone` entry took the task out of, as it is now;
   * `null` when the task was in none, and for every other kind.
   */
  fromMilestone: TaskMilestoneView | null;
  /**
   * The label a `labels` entry put on the task or took off (`to` says which:
   * `TASK_LABEL_CHANGES`), with its name and tone as they are now; `null` for
   * every other kind. Only a label of the task's project.
   */
  label: TaskLabelView | null;
  /**
   * The time a `time` entry logged, corrected or removed (`to` says which:
   * `TASK_TIME_CHANGES`), as the change left it; `null` for every other kind.
   */
  time: TaskEntryTimeView | null;
}

/** Time on a task as a change left it, as its history shows it. */
export interface TaskEntryTimeView {
  /** Who worked it, by name; a person without a name once their account is gone. */
  worker: TaskPerson;
  /** The day it was worked, `YYYY-MM-DD`. */
  day: string;
  /** How long, in minutes. */
  minutes: number;
  /** What was done. */
  description: string;
}

/** An entry of time on a task, as its page lists it. */
export interface TaskTimeEntryView extends TaskEntryTimeView {
  /** Its ID, which the page sends back to change it. */
  id: string;
  /** Its version, which a correction or removal sends back. */
  version: number;
  /** Whether it was corrected since it was logged. */
  changed: boolean;
  /** Whether the reader may correct or remove it now. */
  mayChange: boolean;
}

/** The time logged on a task, as its page shows it (decision 0093). */
export interface TaskTimeView {
  /** The entries that aren't removed: the latest day first, then the latest logged. */
  entries: TaskTimeEntryView[];
  /** The minutes they add up to. */
  totalMinutes: number;
  /** Whether the reader may log their own time now. */
  mayLog: boolean;
  /** Whether the reader may log time for someone else who works on the project now. */
  mayLogForOthers: boolean;
}

/**
 * What a reader who may change a task's milestone and labels chooses from
 * (`mayChangeMilestoneAndLabels`).
 */
export interface TaskChoices {
  /**
   * The milestones the task may be put in: its project's open ones, and the
   * one it's in when that's closed, in the order the project lists them.
   */
  milestones: TaskMilestoneView[];
  /**
   * The labels that may be put on it or taken off: its project's labels in
   * use, and the archived ones it has, by name.
   */
  labels: TaskLabelView[];
}

/** A subtask, as its parent's page lists it. */
export interface TaskSubtaskView extends RelatedTaskView {
  /** Its status. */
  status: TaskStatus;
  /** Its priority. */
  priority: TaskPriority;
  /** Its due date (`YYYY-MM-DD`), or `null`. */
  dueOn: string | null;
  /** Who it's assigned to, by name: the people who still work on the project. */
  assignees: TaskPerson[];
}

/** A task linked to the one a page shows, with how, as seen from the shown task. */
export interface TaskLinkedView extends TaskSubtaskView {
  /** How it's linked: related to the shown task, blocking it, or blocked by it. */
  kind: TaskLinkKind;
}

/** An item of a task's checklist, as its page shows it. */
export interface TaskChecklistItemView {
  /** Its ID, which the page sends back to change it. */
  id: string;
  /** What it says. */
  text: string;
  /** When it was ticked, or `null` while it isn't. */
  checkedAt: Date | null;
  /**
   * Who ticked it, by name (a person without a name once their account is
   * gone); `null` while it isn't ticked.
   */
  checkedBy: TaskPerson | null;
}

/** One task, as its page shows it. */
export interface TaskView {
  /** Its number with its project's key, e.g. `ABC-12`. */
  reference: string;
  /** Its title. */
  title: string;
  /** Its status. */
  status: TaskStatus;
  /** Its priority. */
  priority: TaskPriority;
  /** Its due date (`YYYY-MM-DD`), or `null`. */
  dueOn: string | null;
  /** How long it's expected to take, in minutes, or `null` for no estimate. */
  estimateMinutes: number | null;
  /** The time logged on it, which every reader of the project reads. */
  time: TaskTimeView;
  /** The milestone of its project it's in, or `null` for none. */
  milestone: TaskMilestoneView | null;
  /** Its project's labels on it, by name: archived ones too, which it keeps. */
  labels: TaskLabelView[];
  /**
   * What the reader may choose from to change its milestone and labels, for
   * a reader who may change them now (`project:work`, not signed in as
   * someone, in a project that isn't archived); `null` for everyone else.
   */
  choices: TaskChoices | null;
  /** Its description; an empty text for none. */
  description: TaskTextView;
  /** Who created it. */
  createdBy: TaskPerson;
  /** Who it's assigned to, by name: the people who still work on its project. */
  assignees: TaskPerson[];
  /** Who's subscribed to it, by name: the people still in its project. */
  subscribers: TaskPerson[];
  /** The task it's a subtask of, by number and title; `null` for a task of its own. */
  parent: RelatedTaskView | null;
  /** Its subtasks in the order they were numbered; none for a subtask, which has none. */
  subtasks: TaskSubtaskView[];
  /** Its checklist, in its order: what every reader of the task reads. */
  checklist: TaskChecklistItemView[];
  /**
   * The tasks of its project linked to it: those blocking it, those it
   * blocks, then the related ones, each in the order they were numbered.
   */
  links: TaskLinkedView[];
  /** Whether the reader is subscribed to it. */
  subscribed: boolean;
  /** When it was created. */
  createdAt: Date;
  /** Its project. */
  project: { key: string; name: string; archived: boolean };
  /** What the reader may do in the project. */
  permissions: ProjectPermission[];
  /**
   * Every file on it that isn't removed, wherever its text is: the
   * description's first, then each comment's, newest first.
   */
  files: TaskFileView[];
  /** Its history, newest first: the latest chunk and as many earlier ones as asked for. */
  history: {
    /** The entries loaded. */
    entries: TaskEntryView[];
    /** How many entries there are in all. */
    total: number;
    /** How many earlier chunks are loaded besides the latest one. */
    earlierChunks: number;
  };
}

/** A person as a query joins their account. */
export interface PersonRow {
  /** Their user ID, or `null` when the account is gone. */
  id: string | null;
  /** Their name, or `null` when the account is gone. */
  name: string | null;
  /** Their staff role, or `null`. */
  platformRole: string | null;
}

/**
 * Describes someone on a task for its readers. A name with nothing to see in
 * it (`visibleName`) counts as no name.
 *
 * @param row - Their account, as joined.
 * @param actor - Whoever reads it.
 * @param pictures - The pictures of the people in what's read (`loadPictures`), by user ID.
 * @returns The person.
 */
export function taskPerson(
  row: PersonRow,
  actor: Actor,
  pictures: ReadonlyMap<string, string | null>,
): TaskPerson {
  return {
    userId: getGlobalPermissions(actor).has('users:view') ? row.id : null,
    name: visibleName(row.name),
    staff: row.platformRole !== null,
    isViewer: row.id !== null && row.id === actor.id,
    picture: row.id === null ? null : (pictures.get(row.id) ?? null),
  };
}

/**
 * Reads a task for its page.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param ref - The task, as its address names it (`ABC-12`, in any case).
 * @param options - What the page asks for.
 * @param options.earlier - How many earlier chunks of the history to add (`?earlier=n`).
 * @param options.window - For a copy of a company's data (decisions 0102 and 0103): a window of
 *   the history, the oldest first, instead of the newest chunks a page shows.
 * @param options.window.offset - How many entries to skip.
 * @param options.window.limit - How many to load.
 * @returns The task.
 * @throws {ServiceError} `not_found` if it doesn't exist, the reader can't see its project or
 *   projects are off.
 */
export async function getTask(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  options: { earlier?: number; window?: { offset: number; limit: number } } = {},
): Promise<TaskView> {
  const access = await getTaskAccess(ctx.db, actor, ref);
  const { task: found, project, permissions } = access;
  const earlier = Number.isSafeInteger(options.earlier)
    ? Math.min(Math.max(options.earlier ?? 0, 0), MAX_EARLIER_TASK_CHUNKS)
    : 0;
  const seesVersions = maySeeTaskVersions(actor.platformRole, permissions);
  // Read-only while signed in as someone: nothing to start an edit from.
  const edits = actor.signedInAs === null;
  // An archived project's permissions are only to read, so nothing is offered there either.
  const chooses = edits && mayChangeMilestoneAndLabels(permissions);

  /**
   * How many times a text was edited, read in the same statement as the text, so an edit
   * someone saves meanwhile never pairs the text from before it with the count from after it.
   *
   * @param entryId - The comment's ID column, or `null` for the description.
   * @returns The count, as a column.
   */
  const editCount = (entryId: SQL | null) =>
    sql<number>`(select count(*)::int from ${taskTextVersion} where ${taskTextVersion.taskId} = ${found.id} and ${entryId === null ? sql`${taskTextVersion.entryId} is null` : sql`${taskTextVersion.entryId} = ${entryId}`})`;
  const [
    creatorRows,
    counted,
    entries,
    descriptionRows,
    assignees,
    subscribers,
    parent,
    subtasks,
    checklist,
    links,
    fileRows,
    labelIds,
  ] = await Promise.all([
    found.createdBy === null
      ? []
      : ctx.db
          .select({ id: user.id, name: user.name, platformRole: user.platformRole })
          .from(user)
          .where(eq(user.id, found.createdBy)),
    ctx.db.select({ total: count() }).from(taskEntry).where(eq(taskEntry.taskId, found.id)),
    ctx.db
      .select({
        id: taskEntry.id,
        kind: taskEntry.kind,
        authorId: user.id,
        authorName: user.name,
        authorRole: user.platformRole,
        body: taskEntry.body,
        bodyFormat: taskEntry.bodyFormat,
        editedAt: taskEntry.editedAt,
        from: taskEntry.fromValue,
        to: taskEntry.toValue,
        personId: entryPerson.id,
        personName: entryPerson.name,
        personRole: entryPerson.platformRole,
        otherNumber: entryTask.number,
        otherTitle: entryTask.title,
        linkKind: taskEntry.linkKind,
        milestoneId: taskEntry.milestoneId,
        fromMilestoneId: taskEntry.fromMilestoneId,
        labelId: taskEntry.labelId,
        createdAt: taskEntry.createdAt,
        edits: editCount(sql`${taskEntry.id}`),
      })
      .from(taskEntry)
      .leftJoin(user, eq(user.id, taskEntry.authorId))
      .leftJoin(entryPerson, eq(entryPerson.id, taskEntry.personId))
      // Only a task of the same project, whatever a row says.
      .leftJoin(
        entryTask,
        and(eq(entryTask.id, taskEntry.otherTaskId), eq(entryTask.projectId, found.projectId)),
      )
      .where(eq(taskEntry.taskId, found.id))
      // A window is read oldest first, so entries added meanwhile come after it, never shift it.
      .orderBy(
        ...(options.window
          ? [asc(taskEntry.createdAt), asc(taskEntry.id)]
          : [desc(taskEntry.createdAt), desc(taskEntry.id)]),
      )
      .limit(options.window?.limit ?? TASK_HISTORY_CHUNK * (earlier + 1))
      .offset(options.window?.offset ?? 0),
    ctx.db
      .select({
        text: task.description,
        format: task.descriptionFormat,
        editedAt: task.descriptionEditedAt,
        edits: editCount(null),
      })
      .from(task)
      .where(eq(task.id, found.id)),
    loadAssignees(ctx.db, found),
    loadSubscribers(ctx.db, found),
    loadParent(ctx.db, found, project.key),
    loadSubtasks(ctx.db, found, project.key),
    loadChecklist(ctx.db, found.id),
    loadLinkedTasks(ctx.db, found, project.key),
    loadTaskFiles(ctx.db, found.id),
    labelIdsOnTasks(ctx.db, [found.id]),
  ]);
  const ownLabelIds = labelIds.get(found.id) ?? [];
  const description = firstRow(descriptionRows, 'the task');

  const commentIds = entries.flatMap(({ id, kind }) => (kind === 'comment' ? [id] : []));
  // Each version of the texts shown: its place among its text's, newest first, and how many
  // its text has.
  const ranked = ctx.db
    .select({
      id: taskTextVersion.id,
      place:
        sql<number>`row_number() over (partition by ${taskTextVersion.entryId} order by ${taskTextVersion.createdAt} desc, ${taskTextVersion.id} desc)`.as(
          'place',
        ),
      total: sql<number>`(count(*) over (partition by ${taskTextVersion.entryId}))::int`.as(
        'total',
      ),
    })
    .from(taskTextVersion)
    .where(
      and(
        eq(taskTextVersion.taskId, found.id),
        or(
          isNull(taskTextVersion.entryId),
          commentIds.length > 0 ? inArray(taskTextVersion.entryId, commentIds) : sql`false`,
        ),
      ),
    )
    .as('ranked');
  const [versions, mentionRows, milestones, labels, milestoneChoices, labelChoices] =
    await Promise.all([
      seesVersions
        ? ctx.db
            .select({
              id: taskTextVersion.id,
              entryId: taskTextVersion.entryId,
              body: taskTextVersion.body,
              deletedAt: taskTextVersion.deletedAt,
              format: taskTextVersion.bodyFormat,
              editorId: user.id,
              editorName: user.name,
              editorRole: user.platformRole,
              at: taskTextVersion.createdAt,
              total: ranked.total,
            })
            .from(ranked)
            .innerJoin(taskTextVersion, eq(taskTextVersion.id, ranked.id))
            .leftJoin(user, eq(user.id, taskTextVersion.editedBy))
            .where(lte(ranked.place, SHOWN_TASK_TEXT_VERSIONS))
            .orderBy(desc(taskTextVersion.createdAt), desc(taskTextVersion.id))
        : [],
      loadTaskMentions(ctx.db, found.id, commentIds),
      // The milestones and labels the task and its history name, each only its project's below.
      milestonesByIds(ctx.db, [
        ...(found.milestoneId === null ? [] : [found.milestoneId]),
        ...entries.flatMap(({ milestoneId, fromMilestoneId }) =>
          [milestoneId, fromMilestoneId].filter((id) => id !== null),
        ),
      ]),
      labelsByIds(ctx.db, [
        ...ownLabelIds,
        ...entries.flatMap(({ labelId }) => (labelId === null ? [] : [labelId])),
      ]),
      chooses ? milestonesToChoose(ctx.db, project.id, found.milestoneId) : [],
      chooses ? labelsToChoose(ctx.db, project.id, ownLabelIds) : [],
    ]);

  // The time on the task, and what each of the history's time entries set.
  const [timeRows, entryTimeRows] = await Promise.all([
    loadTaskTime(ctx.db, found.id),
    timeOfEntries(
      ctx.db,
      entries.flatMap(({ id, kind }) => (kind === 'time' ? [id] : [])),
    ),
  ]);

  const creator = creatorRows[0] ?? { id: null, name: null, platformRole: null };
  const pictures = await loadPictures(ctx.db, [
    creator.id,
    ...entries.flatMap(({ authorId, personId }) => [authorId, personId]),
    ...versions.map(({ editorId }) => editorId),
    ...assignees.map(({ id }) => id),
    ...subscribers.map(({ id }) => id),
    ...subtasks.flatMap((subtask) => subtask.assignees.map(({ id }) => id)),
    ...links.flatMap((link) => link.assignees.map(({ id }) => id)),
    ...checklist.map(({ checkedBy }) => checkedBy.id),
    ...timeRows.map(({ userId }) => userId),
    ...entryTimeRows.map(({ userId }) => userId),
  ]);
  /**
   * Someone on the task, as the reader sees them.
   *
   * @param row - Their account, as joined.
   * @returns The person.
   */
  const person = (row: PersonRow): TaskPerson => taskPerson(row, actor, pictures);
  /**
   * A text's earlier versions, newest first, and how many older ones there are besides, for
   * the staff who read the project.
   *
   * @param entryId - The comment, or `null` for the description.
   * @returns What the text's view adds: nothing for everyone else.
   */
  const versionsOf = (entryId: string | null): Pick<TaskTextView, 'versions' | 'olderVersions'> => {
    if (!seesVersions) {
      return {};
    }
    const ofText = versions.filter((row) => row.entryId === entryId);
    // Every row carries its text's total.
    const older = (ofText[0]?.total ?? 0) - ofText.length;
    return {
      versions: ofText.map((row) => ({
        id: row.id,
        deleted: row.deletedAt !== null,
        text: row.body,
        format: row.format,
        editedBy: person({
          id: row.editorId,
          name: row.editorName,
          platformRole: row.editorRole,
        }),
        at: row.at,
      })),
      ...(older > 0 ? { olderVersions: older } : {}),
    };
  };

  const files = shownTaskFiles(
    fileRows,
    { actor, permissions, changes: edits, person },
    { chunk: TASK_HISTORY_CHUNK, maxEarlier: MAX_EARLIER_TASK_CHUNKS },
  );
  /**
   * A text's files, as its view adds them.
   *
   * @param entryId - The comment, or `null` for the description.
   * @returns Its files, or nothing for a text without any.
   */
  const attachmentsOf = (entryId: string | null): Pick<TaskTextView, 'attachments'> => {
    const ofText = files.byText.get(entryId);
    return ofText ? { attachments: ofText } : {};
  };

  // A reader who may write in the task gets each mentioned person's key (nothing while signed in
  // as someone, or in an archived project, where nothing is written).
  const writes = edits && mayCommentOnTask(permissions);
  const mentions = new Map<string | null, TaskTextMention[]>();
  mentionRows.forEach(({ entryId, ...mention }) => {
    mentions.set(entryId, [...(mentions.get(entryId) ?? []), mention]);
  });
  /**
   * The people a text mentions, as the reader sees them.
   *
   * @param entryId - The comment, or `null` for the description.
   * @returns Them, by the ID their marker names, or nothing for a text that mentions nobody.
   */
  const mentionsOf = (entryId: string | null): Record<string, TaskMentionedPerson> | undefined => {
    const ofText = mentions.get(entryId);
    return ofText
      ? Object.fromEntries(
          ofText.map(({ id, person: row }) => {
            // A mention shows a name, never a picture.
            const { userId, name, staff, isViewer } = person({
              id: row?.id ?? null,
              name: row?.name ?? null,
              platformRole: row?.platformRole ?? null,
            });
            const key = writes && row?.id && name !== null ? personKey(project.id, row.id) : null;
            return [id, { userId, name, staff, isViewer, key }];
          }),
        )
      : undefined;
  };
  /**
   * A text as its editor starts from it.
   *
   * @param text - The text as it's stored.
   * @param entryId - The comment, or `null` for the description.
   * @returns The text to edit.
   */
  const editable = (text: string, entryId: string | null): string =>
    editableTaskText(text, mentions.get(entryId) ?? [], project.id);

  /**
   * Time on the task as a change left it, as the reader sees it.
   *
   * @param row - The time, with who worked it.
   * @param row.userId - Who worked it.
   * @param row.workerName - Their name.
   * @param row.workerRole - Their staff role.
   * @param row.workedOn - The day it was worked.
   * @param row.minutes - How long.
   * @param row.description - What was done.
   * @returns The time.
   */
  const timeView = ({
    userId,
    workerName,
    workerRole,
    workedOn,
    minutes,
    description: what,
  }: (typeof timeRows)[number] | (typeof entryTimeRows)[number]): TaskEntryTimeView => ({
    worker: person({ id: userId, name: workerName, platformRole: workerRole }),
    day: workedOn,
    minutes,
    description: what,
  });
  const entryTimes = new Map(entryTimeRows.map((row) => [row.entryId, timeView(row)]));
  const entryWorkers = new Map(entryTimeRows.map(({ entryId, userId }) => [entryId, userId]));

  return {
    reference: formatTaskNumber(project.key, found.number),
    title: found.title,
    status: found.status,
    priority: found.priority,
    dueOn: found.dueOn,
    estimateMinutes: found.estimateMinutes,
    time: {
      entries: timeRows.map((row) => ({
        ...timeView(row),
        id: row.id,
        version: row.version,
        changed: row.version > 1,
        mayChange:
          edits && mayChangeTaskTime(permissions, row.userId !== null && row.userId === actor.id),
      })),
      totalMinutes: timeRows.reduce((total, { minutes }) => total + minutes, 0),
      mayLog: edits && mayLogTaskTime(permissions),
      mayLogForOthers: edits && mayLogTaskTimeForOthers(permissions),
    },
    milestone: milestoneOfProject(milestones, project.id, found.milestoneId),
    labels: ownLabelIds
      .flatMap((id) => labelOfProject(labels, project.id, id) ?? [])
      .sort(byNameThenKey),
    choices: chooses
      ? { milestones: milestoneChoices.map(milestoneView), labels: labelChoices.map(labelView) }
      : null,
    description: {
      text: description.text,
      format: description.format,
      mentions: mentionsOf(null),
      editedAt: description.editedAt,
      ...(edits && mayEditTaskDescription(permissions, found.status)
        ? { edit: { markdown: editable(description.text, null), edits: description.edits } }
        : {}),
      ...versionsOf(null),
      ...attachmentsOf(null),
    },
    createdBy: person(creator),
    assignees: assignees.map(person),
    subscribers: subscribers.map(person),
    subscribed: subscribers.some(({ id }) => id === actor.id),
    parent,
    subtasks: subtasks.map((subtask) => ({ ...subtask, assignees: subtask.assignees.map(person) })),
    links: links.map((link) => ({ ...link, assignees: link.assignees.map(person) })),
    checklist: checklist.map(({ checkedBy, ...item }) => ({
      ...item,
      checkedBy: item.checkedAt === null ? null : person(checkedBy),
    })),
    createdAt: found.createdAt,
    project: { key: project.key, name: project.name, archived: project.archivedAt !== null },
    permissions: [...permissions],
    files: files.files,
    history: {
      entries: entries.map((row) => ({
        id: row.id,
        kind: row.kind,
        author: person({ id: row.authorId, name: row.authorName, platformRole: row.authorRole }),
        createdAt: row.createdAt,
        body:
          row.kind === 'comment' && row.body !== null
            ? {
                text: row.body,
                format: row.bodyFormat,
                mentions: mentionsOf(row.id),
                editedAt: row.editedAt,
                ...(edits &&
                mayEditTaskComment(
                  permissions,
                  found.status,
                  row.authorId !== null && row.authorId === actor.id,
                )
                  ? { edit: { markdown: editable(row.body, row.id), edits: row.edits } }
                  : {}),
                ...versionsOf(row.id),
                ...attachmentsOf(row.id),
              }
            : null,
        from: row.from,
        to: row.to,
        person:
          row.kind === 'assignees'
            ? person({ id: row.personId, name: row.personName, platformRole: row.personRole })
            : null,
        personIsAuthor:
          row.kind === 'assignees' && row.personId !== null && row.personId === row.authorId,
        workerIsAuthor:
          row.kind === 'time' && row.authorId !== null && entryWorkers.get(row.id) === row.authorId,
        otherTask:
          row.otherNumber !== null && row.otherTitle !== null
            ? { reference: formatTaskNumber(project.key, row.otherNumber), title: row.otherTitle }
            : null,
        linkKind: row.kind === 'link' ? row.linkKind : null,
        time: row.kind === 'time' ? (entryTimes.get(row.id) ?? null) : null,
        milestone:
          row.kind === 'milestone'
            ? milestoneOfProject(milestones, project.id, row.milestoneId)
            : null,
        fromMilestone:
          row.kind === 'milestone'
            ? milestoneOfProject(milestones, project.id, row.fromMilestoneId)
            : null,
        label: row.kind === 'labels' ? labelOfProject(labels, project.id, row.labelId) : null,
      })),
      total: firstRow(counted, 'the entry count').total,
      earlierChunks: earlier,
    },
  };
}
