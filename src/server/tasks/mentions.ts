/**
 * @file Mentions in a task's text (decision 0088, as decision 0023 has them
 * for requests): who may be mentioned, and the rows that say who a stored
 * text mentions (`task_mention`). A task's texts are its description and its
 * comments, and every reader of the project reads them all.
 *
 * - **Who may be mentioned:** the people in the task's project, the same
 *   people others may subscribe to it (`subscribableIn`: its staff members
 *   and everyone at its active companies), with a name to show. Nobody
 *   mentions themselves, and the staff who only read the project because
 *   they manage every project aren't offered, so nobody learns of staff the
 *   project doesn't show them.
 * - **While a text is written** it names a person by their key in the
 *   project (`personKey`), never a user ID. A key from a request, from
 *   another project or from anywhere else names nobody here: its marker
 *   stays as it was written, which shows as the text of its link.
 * - **Once it's stored** a marker holds the ID of its `task_mention` row
 *   and no name: who is mentioned, and what they're called by now, is read
 *   whenever the text is shown, so a mention follows a renamed account and
 *   forgets a deleted one.
 *
 * Mentions are stored with their text, in its transaction, and a mention
 * subscribes the person to the task. An edit gives a text's mentions back to
 * its editor as ones that are being written ({@link editableTaskText}) and
 * stores them afresh with the new text, also those of people a new text
 * couldn't mention (the editor themselves, or someone who has left the
 * project): the text mentioned them already, so it still does, and nobody
 * it mentioned already is subscribed again. The version it keeps names them
 * as plain "@Name" text. A mention row stays when its person loses their
 * access to the project: it's part of the text.
 */
import { and, eq, inArray, isNull, or, type SQL, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { task, taskEntry, taskMention, user } from '@/db/schema';
import type { PlatformRole } from '@/lib/authz/roles';
import { visibleName } from '@/lib/display-name';
import {
  editStoredMentions,
  MAX_MENTIONS_PER_TEXT,
  nameStoredMentions,
  storeWrittenMentions,
  writtenMentionKeys,
  writtenMentionMarker,
} from '@/lib/requests';
import { mayCommentOnTask, mayCreateTask } from '@/lib/tasks';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { forbiddenError } from '../errors';
import { getProjectAccess } from '../projects';
import { getTaskAccess } from './access';
import { TASK_CHANGE_MOMENT } from './change';
import { subscribableIn, subscribeAutomatically } from './participants';
import personKey, { byNameThenKey } from './person-key';

/** Someone who can be mentioned in a task's text, as the list at "@" shows them. */
export interface MentionableTaskPerson {
  /**
   * What stands for them in a text that's being written (`personKey`): only
   * valid in the task's project, and it says nothing about who they are.
   * Never a user ID.
   */
  key: string;
  /** Their name. */
  name: string;
  /** Whether they're on the staff; the list gives them the staff's label. */
  staff: boolean;
}

/** Someone who may be mentioned, as the services know them. */
interface Mentionable {
  /** Their user ID, which never leaves the server. */
  id: string;
  /** Their name, as it's shown. */
  name: string;
  /** Whether they're on the staff. */
  staff: boolean;
}

/** Someone a stored text mentions, as its mention row names them. */
export interface TaskTextMention {
  /** The mention row's ID, which the text's marker names. */
  id: string;
  /** Their account, while it exists. */
  person: { id: string | null; name: string | null; platformRole: PlatformRole | null } | null;
}

/** Where a task's text is: the description (no comment), or one of its comments. */
export interface TaskTextPlace {
  /** The task's project, which the keys are made for. */
  projectId: string;
  /** The task. */
  taskId: string;
  /** The comment; `null` for the task's description. */
  entryId: string | null;
}

/**
 * Finds who someone may mention in a project's tasks now (see the file
 * comment). Also runs inside a change's transaction, on the rows it locked.
 *
 * @param db - Database client, or the change's transaction.
 * @param writerId - Whoever writes, who isn't offered.
 * @param projectId - The project.
 * @returns The people, in no order.
 */
async function mentionableIn(
  db: DatabaseOrTransaction,
  writerId: string,
  projectId: string,
): Promise<Mentionable[]> {
  return (await subscribableIn(db, projectId)).flatMap(({ id, name, platformRole }) => {
    const shown = visibleName(name);
    return shown === null || id === writerId
      ? []
      : [{ id, name: shown, staff: platformRole !== null }];
  });
}

/**
 * Finds the people a text that's being written mentions: those of its
 * markers whose key stands for someone the writer may mention in the
 * project, or for someone an edited text mentioned already (`already`: the
 * writer too, or someone who has left the project, whom the editor got back
 * as a mention of the text), each once, in the order they first appear, and
 * at most {@link MAX_MENTIONS_PER_TEXT} of them. Every other marker names
 * nobody. A change calls it before its transaction, to lock them with the
 * writer (`alsoLock`), and {@link storeTaskMentions} again on the locked
 * rows.
 *
 * @param db - Database client, or the change's transaction.
 * @param writerId - Whoever writes.
 * @param projectId - The task's project.
 * @param written - The text, as the writer sent it.
 * @param already - The user IDs of the people an edited text mentions now
 *   ({@link peopleMentionedIn}); nobody for a new text.
 * @returns Their user IDs.
 */
export async function mentionedInText(
  db: DatabaseOrTransaction,
  writerId: string,
  projectId: string,
  written: string,
  already: readonly string[] = [],
): Promise<string[]> {
  const keys = writtenMentionKeys(written);
  if (keys.length === 0) {
    return [];
  }
  const mentionable = (await mentionableIn(db, writerId, projectId)).map(({ id }) => id);
  const byKey = new Map(
    [...mentionable, ...already].map((id) => [personKey(projectId, id), id] as const),
  );
  return keys.flatMap((key) => byKey.get(key) ?? []).slice(0, MAX_MENTIONS_PER_TEXT);
}

/**
 * Lists who the actor can mention in a task's text, for the list at "@":
 * names, whether each is on the staff and a key each, by name; never an ID
 * or an address. In a task, for a reader who may comment on it (and so
 * write a text there: the description takes more, `project:work`); in a
 * project, for its new task's description, for whoever may create one.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:comment` in the task's project, or
 *   `project:work` in the project a task is created in.
 * @param where - The task the text is in (its reference, e.g. `ABC-12`), or the project a new
 *   task is created in (its key).
 * @returns The people.
 * @throws {ServiceError} `not_found` when the actor may not see the task or the project (or
 *   projects are off), `forbidden` when they may not write there (an archived project too).
 */
export async function listTaskMentionable(
  ctx: ServiceContext,
  actor: Actor,
  where: { task: string } | { project: string },
): Promise<MentionableTaskPerson[]> {
  let projectId: string;
  if ('task' in where) {
    const { project, permissions } = await getTaskAccess(ctx.db, actor, where.task);
    if (!mayCommentOnTask(permissions)) {
      throw forbiddenError();
    }
    projectId = project.id;
  } else {
    const { project, permissions } = await getProjectAccess(ctx.db, actor, where.project);
    if (!mayCreateTask(permissions)) {
      throw forbiddenError();
    }
    projectId = project.id;
  }
  return (await mentionableIn(ctx.db, actor.id, projectId))
    .map(({ id, name, staff }) => ({ key: personKey(projectId, id), name, staff }))
    .sort(byNameThenKey);
}

/**
 * The condition that keeps the mention rows of one text.
 *
 * @param place - The text.
 * @returns The condition on `task_mention`.
 */
function mentionsOfText(place: Pick<TaskTextPlace, 'taskId' | 'entryId'>): SQL | undefined {
  return and(
    eq(taskMention.taskId, place.taskId),
    place.entryId === null ? isNull(taskMention.entryId) : eq(taskMention.entryId, place.entryId),
  );
}

/** The columns a {@link TaskTextMention} is read from, with `user` left joined. */
const MENTION_COLUMNS = {
  id: taskMention.id,
  person: { id: user.id, name: user.name, platformRole: user.platformRole },
};

/**
 * Loads the mentions of a task's texts: its description and the comments
 * given, each mention with the text it's in (`entryId`, `null` for the
 * description).
 *
 * @param db - Database client.
 * @param taskId - The task.
 * @param commentIds - The comments whose mentions are wanted.
 * @returns The mentions.
 */
export async function loadTaskMentions(
  db: DatabaseOrTransaction,
  taskId: string,
  commentIds: readonly string[],
): Promise<(TaskTextMention & { entryId: string | null })[]> {
  return db
    .select({ ...MENTION_COLUMNS, entryId: taskMention.entryId })
    .from(taskMention)
    .leftJoin(user, eq(user.id, taskMention.userId))
    .where(
      and(
        eq(taskMention.taskId, taskId),
        or(
          isNull(taskMention.entryId),
          commentIds.length > 0 ? inArray(taskMention.entryId, [...commentIds]) : sql`false`,
        ),
      ),
    );
}

/**
 * Finds who a stored text mentions: the user IDs of its mention rows whose
 * account is still there. An edit reads them before its transaction, to
 * find and lock the people its new text may still mention
 * ({@link mentionedInText}).
 *
 * @param db - Database client, or the change's transaction.
 * @param place - The text.
 * @returns Their user IDs.
 */
export async function peopleMentionedIn(
  db: DatabaseOrTransaction,
  place: Pick<TaskTextPlace, 'taskId' | 'entryId'>,
): Promise<string[]> {
  const rows = await db
    .select({ userId: taskMention.userId })
    .from(taskMention)
    .where(mentionsOfText(place));
  return rows.flatMap(({ userId }) => (userId === null ? [] : [userId]));
}

/**
 * Loads the mentions of one text, inside the change that edits it.
 *
 * @param tx - The change's transaction.
 * @param place - The text.
 * @returns Its mentions.
 */
export async function loadTextMentions(
  tx: DatabaseTransaction,
  place: Pick<TaskTextPlace, 'taskId' | 'entryId'>,
): Promise<TaskTextMention[]> {
  return tx
    .select(MENTION_COLUMNS)
    .from(taskMention)
    .leftJoin(user, eq(user.id, taskMention.userId))
    .where(mentionsOfText(place));
}

/**
 * The name a mention shows as plain text: the person's own, or nothing for
 * someone without a name to show or whose account is gone (the "@" stays).
 * A stored text never holds a word in a reader's language.
 *
 * @param mention - The mention.
 * @returns The name, or an empty text.
 */
function plainName(mention: TaskTextMention): string {
  return visibleName(mention.person?.name) ?? '';
}

/**
 * A stored text as it's given to its editor: each of its mentions as one
 * that's being written (the person's name and key in the project), so the
 * editor shows them and they're stored afresh with the new text. A mention
 * of someone without a name to show, or whose account is gone, becomes a
 * plain "@": nobody can be mentioned without a name.
 *
 * @param stored - The text as it's stored.
 * @param mentions - The text's own mentions.
 * @param projectId - The task's project, which the keys are for.
 * @returns The text to edit.
 */
export function editableTaskText(
  stored: string,
  mentions: readonly TaskTextMention[],
  projectId: string,
): string {
  const byId = new Map(mentions.map((mention) => [mention.id, mention]));
  return editStoredMentions(stored, (id) => {
    const mention = byId.get(id);
    if (!mention) {
      return null;
    }
    const name = plainName(mention);
    const userId = mention.person?.id ?? null;
    return userId !== null && name !== ''
      ? writtenMentionMarker(name, personKey(projectId, userId))
      : '@';
  });
}

/**
 * A stored text as an edit keeps it as a version: each of its mentions as
 * plain "@Name" text, since their rows go with the text as it was.
 *
 * @param stored - The text as it's stored.
 * @param mentions - The text's own mentions.
 * @returns The version's text.
 */
export function versionText(stored: string, mentions: readonly TaskTextMention[]): string {
  const byId = new Map(mentions.map((mention) => [mention.id, mention]));
  return nameStoredMentions(stored, (id) => {
    const mention = byId.get(id);
    return mention ? plainName(mention) : null;
  });
}

/**
 * Forgets the mentions of a text an edit replaces, in its transaction,
 * before the new text's are stored ({@link storeTaskMentions}).
 *
 * @param tx - The edit's transaction.
 * @param place - The text.
 */
export async function forgetTextMentions(
  tx: DatabaseTransaction,
  place: Pick<TaskTextPlace, 'taskId' | 'entryId'>,
): Promise<void> {
  await tx.delete(taskMention).where(mentionsOfText(place));
}

/**
 * Stores who a text that was just written mentions, and points the text's
 * markers at those rows. Called in the transaction that stored the text,
 * right after it: the text's row comes first, since a mention belongs to
 * it. Who may be mentioned is read again there, on the rows the change
 * locked ({@link mentionedInText}), with whoever the text mentioned before
 * an edit (`before`), who may still be mentioned by it.
 *
 * Whoever is mentioned is subscribed to the task (`subscribeAutomatically`),
 * unless the text mentioned them already before an edit (`before`): editing
 * a text doesn't put back someone who unsubscribed since. A text without a
 * marker that names someone isn't touched.
 *
 * @param tx - The transaction that stored the text.
 * @param actor - Whoever wrote it.
 * @param place - Where the text is.
 * @param written - The text as it was stored, its mentions as the writer sent them.
 * @param before - The user IDs of the people the text mentioned before it was edited; nobody
 *   for a new text.
 * @returns The user IDs of the people the text mentions now.
 */
export async function storeTaskMentions(
  tx: DatabaseTransaction,
  actor: Pick<Actor, 'id'>,
  place: TaskTextPlace,
  written: string,
  before: readonly string[] = [],
): Promise<string[]> {
  const { projectId, taskId, entryId } = place;
  const mentioned = await mentionedInText(tx, actor.id, projectId, written, before);
  if (mentioned.length === 0) {
    return [];
  }
  const rows = await tx
    .insert(taskMention)
    .values(mentioned.map((userId) => ({ taskId, entryId, userId, createdAt: TASK_CHANGE_MOMENT })))
    .returning({ id: taskMention.id, userId: taskMention.userId });
  const rowOf = new Map(
    rows.flatMap(({ id, userId }) =>
      userId === null ? [] : [[personKey(projectId, userId), id] as const],
    ),
  );
  // Someone who is mentioned follows the task from then on.
  const already = new Set(before);
  await subscribeAutomatically(
    tx,
    taskId,
    mentioned.filter((userId) => !already.has(userId)),
  );
  const stored = storeWrittenMentions(written, (key) => rowOf.get(key) ?? null);
  if (entryId === null) {
    await tx.update(task).set({ description: stored }).where(eq(task.id, taskId));
  } else {
    await tx.update(taskEntry).set({ body: stored }).where(eq(taskEntry.id, entryId));
  }
  return mentioned;
}
