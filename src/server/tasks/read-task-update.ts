/**
 * @file What one person's email about a task may show, read when it's sent
 * (decision 0091), as `readRequestUpdate` does for requests: the job holds
 * only IDs, so the names, the texts and whether the news is still true and
 * still theirs are read here, by the rules the task's page uses.
 */
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';

import { requestAttachment, task, taskEntry, user } from '@/db/schema';
import type {
  TaskUpdateEmailItem,
  TaskUpdateEmailText,
  TaskUpdateRole,
} from '@/emails/task-update';
import { visibleName } from '@/lib/display-name';
import type { RequestTextFormat } from '@/lib/requests';
import {
  formatTaskNumber,
  isClosedTaskStatus,
  isTaskStatus,
  TASK_DESCRIPTION_ANCHOR,
  taskCommentAnchor,
  type TaskStatus,
} from '@/lib/tasks';

import { loadActor } from '../actor';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { getProjectAccessById } from '../projects';
import type { TaskUpdatePayload } from '../queue';
import { MAX_EARLIER_TASK_CHUNKS, TASK_HISTORY_CHUNK } from './detail';
import { loadTaskMentions } from './mentions';
import { loadAssignees, loadSubscribers } from './participants';

/** A piece of queued news about a task, with its job's ID. */
export interface QueuedTaskNews extends TaskUpdatePayload {
  /** The job's ID: the news is told in the order it was queued, and skipped by it. */
  jobId: string;
}

/** Where the email's link opens the task: at a text, or at the top. */
export interface TaskUpdateAnchor {
  /** The anchor on the task's page (`TASK_DESCRIPTION_ANCHOR`, `taskCommentAnchor`). */
  anchor: string;
  /** The comment it's at, which the link names so the page shows it; `null` for the description. */
  entryId: string | null;
  /** How many earlier chunks of the history the page adds to show it (`?earlier=`). */
  earlier: number;
}

/** What one person's email about a task shows. */
export interface TaskUpdate {
  /** Whom it goes to. */
  recipient: {
    /** Their address. */
    email: string;
    /** Their saved language, if any (`recipientLocale` decides). */
    locale: string | null;
  };
  /** What they're on the task as. */
  role: TaskUpdateRole;
  /** The task. */
  task: {
    /** Its number with its project's key, e.g. "WEB-12". */
    reference: string;
    /** Its title. */
    title: string;
    /** Its project's name. */
    projectName: string;
  };
  /** What happened, in the order it was queued. */
  items: TaskUpdateEmailItem[];
  /** Where the link opens the task: at the first news that has a place there; `null` for the top. */
  anchor: TaskUpdateAnchor | null;
  /** The jobs of the news left out because it's no longer true. */
  skipped: string[];
}

/** An entry of the task's history the news is about, with its place on the page. */
interface NewsEntry {
  id: string;
  kind: string;
  authorName: string | null;
  body: string | null;
  bodyFormat: RequestTextFormat | null;
  fromValue: string | null;
  toValue: string | null;
  personId: string | null;
  /** Its place in the history, 1 for the newest entry, as the page reads it. */
  place: number;
}

/** What the items are read from. */
interface NewsContext {
  /** The reader. */
  readerId: string;
  /** The task, as it is now. */
  task: {
    status: TaskStatus;
    dueOn: string | null;
    description: string;
    descriptionFormat: RequestTextFormat;
  };
  /** Whether the reader is still assigned to it. */
  assigned: boolean;
  /** Whether the reader is still subscribed to it. */
  subscribed: boolean;
  /** The entries the news is about, by ID. */
  entries: ReadonlyMap<string, NewsEntry>;
  /** The mentions of the description and those comments. */
  mentions: readonly {
    id: string;
    entryId: string | null;
    userId: string | null;
    name: string | null;
  }[];
  /** The files of the description and those comments that weren't removed. */
  files: readonly { entryId: string | null; name: string; size: number }[];
  /** The names of the people who did what no entry records, by user ID. */
  doers: ReadonlyMap<string, string | null>;
}

/**
 * A text of the task with the people it mentions by name, and its files.
 *
 * @param context - What the email is read from.
 * @param text - The text, as it's stored.
 * @param format - The format it's stored in.
 * @param entryId - The comment the text is; `null` for the description.
 * @returns The text for the email.
 */
function newsText(
  context: NewsContext,
  text: string,
  format: RequestTextFormat,
  entryId: string | null,
): TaskUpdateEmailText {
  return {
    text,
    format,
    // A mention of an account that's gone names nobody: it shows as its link's text.
    mentions: Object.fromEntries(
      context.mentions.flatMap((mention) =>
        mention.entryId === entryId && mention.name !== null ? [[mention.id, mention.name]] : [],
      ),
    ),
    attachments: context.files
      .filter((file) => file.entryId === entryId)
      .map(({ name, size }) => ({ name, size })),
  };
}

/**
 * Whether a text still mentions the reader: an edit may have taken the mention out.
 *
 * @param context - What the email is read from.
 * @param entryId - The comment the text is; `null` for the description.
 * @returns Whether it does.
 */
function mentionsReader(context: NewsContext, entryId: string | null): boolean {
  return context.mentions.some(
    (mention) => mention.entryId === entryId && mention.userId === context.readerId,
  );
}

/**
 * The comment a piece of news is about, while it's still there.
 *
 * @param context - What the email is read from.
 * @param entryId - The entry.
 * @returns The comment, or `null`.
 */
function commentOf(context: NewsContext, entryId: string | null): NewsEntry | null {
  const entry = entryId === null ? undefined : context.entries.get(entryId);
  return entry?.kind === 'comment' && entry.body !== null && entry.bodyFormat !== null
    ? entry
    : null;
}

/**
 * What one piece of news tells, as it is by now.
 *
 * @param context - What the email is read from.
 * @param piece - The news.
 * @returns The item for the email, or `null` when it's no longer true.
 */
function itemOf(context: NewsContext, piece: QueuedTaskNews): TaskUpdateEmailItem | null {
  const comment = commentOf(context, piece.entryId);
  switch (piece.event) {
    case 'comment':
      return comment?.body && comment.bodyFormat
        ? {
            event: 'comment',
            by: comment.authorName,
            text: newsText(context, comment.body, comment.bodyFormat, comment.id),
          }
        : null;
    case 'mentioned': {
      if (piece.entryId === null) {
        return mentionsReader(context, null)
          ? {
              event: 'mentioned',
              by: context.doers.get(piece.byUserId ?? '') ?? null,
              where: 'description',
              text: newsText(
                context,
                context.task.description,
                context.task.descriptionFormat,
                null,
              ),
            }
          : null;
      }
      if (!comment?.body || !comment.bodyFormat) {
        return null;
      }
      const text = newsText(context, comment.body, comment.bodyFormat, comment.id);
      // An edit that took the mention out leaves the comment, which is still news.
      return mentionsReader(context, comment.id)
        ? { event: 'mentioned', by: comment.authorName, where: 'comment', text }
        : { event: 'comment', by: comment.authorName, text };
    }
    case 'status': {
      const entry = piece.entryId === null ? undefined : context.entries.get(piece.entryId);
      return entry?.kind === 'status' &&
        entry.fromValue !== null &&
        entry.toValue !== null &&
        isTaskStatus(entry.fromValue) &&
        isTaskStatus(entry.toValue)
        ? { event: 'status', by: entry.authorName, from: entry.fromValue, to: entry.toValue }
        : null;
    }
    case 'assigned': {
      const entry = piece.entryId === null ? undefined : context.entries.get(piece.entryId);
      // Told only while they're still assigned: an assignment taken back is no news.
      return entry?.kind === 'assignees' &&
        entry.personId === context.readerId &&
        entry.toValue === 'assigned' &&
        context.assigned
        ? { event: 'assigned', by: entry.authorName }
        : null;
    }
    case 'subscribed':
      return context.subscribed
        ? { event: 'subscribed', by: context.doers.get(piece.byUserId ?? '') ?? null }
        : null;
    case 'dueSoon':
    case 'overdue':
      // A reminder holds while the task is open and still due that day.
      return piece.dueOn !== null &&
        context.task.dueOn === piece.dueOn &&
        !isClosedTaskStatus(context.task.status)
        ? { event: piece.event, due: piece.dueOn }
        : null;
    default:
      return null;
  }
}

/**
 * Where on the task's page an item is: its comment or the description.
 *
 * @param context - What the email is read from.
 * @param piece - The news.
 * @param item - What it tells.
 * @returns The anchor, or `null` for news that has no place there.
 */
function anchorOf(
  context: NewsContext,
  piece: QueuedTaskNews,
  item: TaskUpdateEmailItem,
): TaskUpdateAnchor | null {
  if (item.event === 'mentioned' && item.where === 'description') {
    return { anchor: TASK_DESCRIPTION_ANCHOR, entryId: null, earlier: 0 };
  }
  const comment = commentOf(context, piece.entryId);
  if ((item.event === 'comment' || item.event === 'mentioned') && comment) {
    return {
      anchor: taskCommentAnchor(comment.id),
      entryId: comment.id,
      earlier: Math.min(
        Math.floor((comment.place - 1) / TASK_HISTORY_CHUNK),
        MAX_EARLIER_TASK_CHUNKS,
      ),
    };
  }
  return null;
}

/**
 * Turns the queued news into the email's items, in the order it was queued.
 * The same news queued twice is told once, a comment told as a mention of
 * the reader isn't told again on its own, and news that's no longer true is
 * left out.
 *
 * @param context - What the email is read from.
 * @param news - The queued news.
 * @returns The items, the anchor of the first that has a place on the page, and the jobs of
 *   the news left out.
 */
function tellNews(
  context: NewsContext,
  news: readonly QueuedTaskNews[],
): Pick<TaskUpdate, 'items' | 'anchor' | 'skipped'> {
  const mentionedIn = new Set(
    news.flatMap(({ event, entryId }) => (event === 'mentioned' && entryId ? [entryId] : [])),
  );
  const told = new Set<string>();
  const skipped: string[] = [];
  const items: TaskUpdateEmailItem[] = [];
  let anchor: TaskUpdateAnchor | null = null;
  // Job IDs are in the order the news was queued.
  [...news]
    .sort((a, b) => a.jobId.localeCompare(b.jobId))
    .forEach((piece) => {
      const key = `${piece.event}:${piece.entryId ?? ''}:${piece.dueOn ?? ''}`;
      if (
        told.has(key) ||
        (piece.event === 'comment' && piece.entryId !== null && mentionedIn.has(piece.entryId))
      ) {
        return;
      }
      const item = itemOf(context, piece);
      if (item === null) {
        skipped.push(piece.jobId);
        return;
      }
      told.add(key);
      items.push(item);
      anchor ??= anchorOf(context, piece, item);
    });
  return { items, anchor, skipped };
}

/**
 * Whether someone reads a task's project now, by the rules its page uses
 * (`getProjectAccessById`): projects are on, they see the project, and it
 * isn't archived (an archived project's tasks are news for nobody).
 *
 * @param ctx - Service context.
 * @param userId - The person.
 * @param projectId - The project.
 * @returns The project's key and name, or `null` when they don't read it.
 */
async function projectReadBy(
  ctx: Pick<ServiceContext, 'db'>,
  userId: string,
  projectId: string,
): Promise<{ key: string; name: string } | null> {
  const actor = await loadActor(ctx.db, userId);
  if (!actor) {
    return null;
  }
  try {
    const { project } = await getProjectAccessById(ctx.db, actor, projectId);
    return project.archivedAt === null ? { key: project.key, name: project.name } : null;
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') {
      return null;
    }
    throw error;
  }
}

/**
 * Loads the entries the news is about, each with its author's name and its
 * place in the history.
 *
 * @param ctx - Service context.
 * @param taskId - The task.
 * @param entryIds - The entries.
 * @returns The entries.
 */
async function loadNewsEntries(
  ctx: Pick<ServiceContext, 'db'>,
  taskId: string,
  entryIds: readonly string[],
): Promise<NewsEntry[]> {
  if (entryIds.length === 0) {
    return [];
  }
  const placed = ctx.db
    .select({
      id: taskEntry.id,
      place:
        sql<number>`(row_number() over (order by ${desc(taskEntry.createdAt)}, ${desc(taskEntry.id)}))::int`.as(
          'place',
        ),
    })
    .from(taskEntry)
    .where(eq(taskEntry.taskId, taskId))
    .as('placed');
  const rows = await ctx.db
    .select({
      id: taskEntry.id,
      kind: taskEntry.kind,
      authorName: user.name,
      body: taskEntry.body,
      bodyFormat: taskEntry.bodyFormat,
      fromValue: taskEntry.fromValue,
      toValue: taskEntry.toValue,
      personId: taskEntry.personId,
      place: placed.place,
    })
    .from(taskEntry)
    .innerJoin(placed, eq(placed.id, taskEntry.id))
    .leftJoin(user, eq(user.id, taskEntry.authorId))
    .where(and(eq(taskEntry.taskId, taskId), inArray(taskEntry.id, [...entryIds])));
  return rows.map((row) => ({ ...row, authorName: visibleName(row.authorName) }));
}

/**
 * Reads what one person's email about a task may show, when it's sent.
 * They get nothing when their account is gone or deactivated, they turned
 * emails about tasks off in their account, they no longer read the task's
 * project (or it's archived, or projects are off), or they're no longer on
 * the task (unassigned and unsubscribed; an assignee who no longer works on
 * the project, or a subscriber who left it, no longer counts).
 *
 * People are named as the task's page names them, never by an address or an
 * ID. News that's no longer true is left out: an entry that's gone, an
 * assignment taken back, a subscription ended, a mention an edit removed
 * (the comment is still told), a reminder for a task that's closed or whose
 * due date moved. A comment that mentions the reader is told once, as the
 * mention, and the same news queued twice is told once.
 *
 * @param ctx - Service context.
 * @param about - Whose email, about which task.
 * @param about.taskId - The task.
 * @param about.userId - The person.
 * @param news - Their queued news about it.
 * @returns What to show, or `null` when they get no email.
 */
export async function readTaskUpdate(
  ctx: Pick<ServiceContext, 'db'>,
  about: { taskId: string; userId: string },
  news: readonly QueuedTaskNews[],
): Promise<TaskUpdate | null> {
  const { db } = ctx;
  const [found] = await db
    .select({
      id: task.id,
      projectId: task.projectId,
      number: task.number,
      title: task.title,
      status: task.status,
      dueOn: task.dueOn,
      description: task.description,
      descriptionFormat: task.descriptionFormat,
    })
    .from(task)
    .where(eq(task.id, about.taskId));
  const [reader] = await db
    .select({
      email: user.email,
      locale: user.locale,
      deactivatedAt: user.deactivatedAt,
      taskEmails: user.taskEmails,
    })
    .from(user)
    .where(eq(user.id, about.userId));
  if (!found || !reader || reader.deactivatedAt !== null || !reader.taskEmails) {
    return null;
  }
  const project = await projectReadBy(ctx, about.userId, found.projectId);
  if (!project) {
    return null;
  }
  const [assignees, subscribers] = await Promise.all([
    loadAssignees(db, found),
    loadSubscribers(db, found),
  ]);
  const assigned = assignees.some(({ id }) => id === about.userId);
  const subscribed = subscribers.some(({ id }) => id === about.userId);
  if (!assigned && !subscribed) {
    return null;
  }
  const entryIds = [...new Set(news.flatMap(({ entryId }) => (entryId ? [entryId] : [])))];
  const doerIds = [...new Set(news.flatMap(({ byUserId }) => (byUserId ? [byUserId] : [])))];
  const [entries, mentions, files, doers] = await Promise.all([
    loadNewsEntries(ctx, found.id, entryIds),
    loadTaskMentions(db, found.id, entryIds),
    db
      .select({
        entryId: requestAttachment.taskEntryId,
        name: requestAttachment.name,
        size: requestAttachment.size,
      })
      .from(requestAttachment)
      .where(
        // A file waiting to be sent with a text has no task yet.
        and(eq(requestAttachment.taskId, found.id), isNull(requestAttachment.removedAt)),
      )
      .orderBy(requestAttachment.createdAt, requestAttachment.id),
    doerIds.length === 0
      ? []
      : db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, doerIds)),
  ]);
  const { items, anchor, skipped } = tellNews(
    {
      readerId: about.userId,
      task: found,
      assigned,
      subscribed,
      entries: new Map(entries.map((entry) => [entry.id, entry])),
      mentions: mentions.map((mention) => ({
        id: mention.id,
        entryId: mention.entryId,
        userId: mention.person?.id ?? null,
        name: visibleName(mention.person?.name),
      })),
      files: files.filter(({ entryId }) => entryId === null || entryIds.includes(entryId)),
      doers: new Map(doers.map(({ id, name }) => [id, visibleName(name)])),
    },
    news,
  );
  if (items.length === 0) {
    return null;
  }
  return {
    recipient: { email: reader.email, locale: reader.locale },
    role: assigned ? 'assignee' : 'subscriber',
    task: {
      reference: formatTaskNumber(project.key, found.number),
      title: found.title,
      projectName: project.name,
    },
    items,
    anchor,
    skipped,
  };
}
