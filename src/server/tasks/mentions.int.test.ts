/**
 * @file Integration tests for mentions in a task's texts (decision 0088, as
 * decision 0023 has them for requests): who the list at "@" offers, and to
 * whom; a mention stored with its text (a new task's description, a comment,
 * an edit) as a row its marker points at, without a name or a user ID,
 * subscribing the person; a key from another project, from a request or for
 * someone who may not be mentioned staying as text; how `getTask` gives the
 * mentions back to its readers, with keys only for those who may write; a
 * mention staying when its person loses their access; and an edit keeping a
 * mention of its editor, or of someone who has left the project, without
 * subscribing them again.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { projectCompany, task, taskEntry, taskMention, taskParticipant, user } from '@/db/schema';
import {
  MAX_MENTIONS_PER_TEXT,
  storedMentionMarker,
  writtenMentionKeys,
  writtenMentionMarker,
} from '@/lib/requests';

import {
  atTheSameMoment,
  memberActor,
  signedInAs,
  staffActor,
  storeTask,
  storeTaskEntry,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { listMentionable } from '../requests';
import { commentOnTask } from './comments';
import { createTask } from './create';
import { getTask } from './detail';
import { editTaskComment, editTaskDescription } from './edits';
import { listTaskMentionable } from './mentions';
import personKey from './person-key';
import { unsubscribeFromTask } from './subscribers';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

let world: TaskProject;
let ref: string;
let taskId: string;

beforeEach(async () => {
  world = await storeTaskProject();
  taskId = (await storeTask(db, world.project.id, { description: 'The old one.' })).id;
  ref = `${world.key}-1`;
});

/**
 * Someone's key in the world's project.
 *
 * @param actor - The person.
 * @returns Their key.
 */
function keyOf(actor: Actor): string {
  return personKey(world.project.id, actor.id);
}

/**
 * A mention of someone in a text that's being written, as the editor writes it.
 *
 * @param actor - The person.
 * @param key - Their key; their key in the world's project when left out.
 * @returns The marker.
 */
function mentionOf(actor: Actor, key = keyOf(actor)): string {
  return writtenMentionMarker(actor.name, key);
}

/**
 * How a call ends.
 *
 * @param run - The call.
 * @returns `done`, or the service error's code.
 */
async function outcome(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return 'done';
  } catch (error) {
    if (error instanceof ServiceError) {
      return error.code;
    }
    throw error;
  }
}

/**
 * The mention rows of a text.
 *
 * @param entryId - The comment, or `null` for the description.
 * @returns Each row's ID and person.
 */
async function mentionRows(entryId: string | null) {
  return db
    .select({ id: taskMention.id, userId: taskMention.userId })
    .from(taskMention)
    .where(
      and(
        eq(taskMention.taskId, taskId),
        entryId === null ? isNull(taskMention.entryId) : eq(taskMention.entryId, entryId),
      ),
    );
}

/**
 * The IDs of the people subscribed to the task, sorted.
 *
 * @returns Them.
 */
async function subscriberIds(): Promise<string[]> {
  const rows = await db
    .select({ userId: taskParticipant.userId })
    .from(taskParticipant)
    .where(and(eq(taskParticipant.taskId, taskId), eq(taskParticipant.role, 'subscriber')));
  return rows.map(({ userId }) => userId).sort();
}

/**
 * A comment's stored text.
 *
 * @param id - The comment.
 * @returns Its text.
 */
async function bodyOf(id: string): Promise<string | null | undefined> {
  const [found] = await db
    .select({ body: taskEntry.body })
    .from(taskEntry)
    .where(eq(taskEntry.id, id));
  return found?.body;
}

describe('listTaskMentionable', () => {
  it('offers the people in the project by key and name, never the writer or staff it does not show', async () => {
    const listed = await listTaskMentionable(ctx, world.worker, { task: ref });

    const offered = [world.watcher, world.follower, world.staff, world.finance].map((person) => ({
      key: keyOf(person),
      name: person.name,
      staff: person.platformRole !== null,
    }));
    expect(listed).toEqual(
      [...offered].sort(
        (a, b) =>
          a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.key.localeCompare(b.key),
      ),
    );
    expect(JSON.stringify(listed)).not.toContain(world.watcher.id);
  });

  it('leaves out deactivated accounts and people without a name to show', async () => {
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, world.watcher.id));
    await db.update(user).set({ name: '  ' }).where(eq(user.id, world.finance.id));
    const keys = (await listTaskMentionable(ctx, world.staff, { task: ref })).map(({ key }) => key);
    expect(keys.sort()).toEqual([keyOf(world.worker), keyOf(world.follower)].sort());
  });

  it('is for whoever may write in the task, or create one in the project', async () => {
    /**
     * How listing ends for someone in the task.
     *
     * @param actor - Who asks.
     * @returns `done`, or the service error's code.
     */
    const inTask = (actor: Actor) => outcome(() => listTaskMentionable(ctx, actor, { task: ref }));
    expect(await inTask(world.worker)).toBe('done');
    expect(await inTask(world.follower)).toBe('done');
    expect(await inTask(world.staff)).toBe('done');
    expect(await inTask(world.finance)).toBe('done');
    expect(await inTask(world.watcher)).toBe('forbidden');
    expect(await inTask(world.manager)).toBe('forbidden');
    expect(await inTask(world.otherStaff)).toBe('not_found');
    expect(await inTask(world.outsider)).toBe('not_found');

    /**
     * How listing ends for someone writing a new task in the project.
     *
     * @param actor - Who asks.
     * @returns `done`, or the service error's code.
     */
    const inProject = (actor: Actor) =>
      outcome(() => listTaskMentionable(ctx, actor, { project: world.key }));
    expect(await inProject(world.worker)).toBe('done');
    expect(await inProject(world.staff)).toBe('done');
    expect(await inProject(world.follower)).toBe('forbidden');
    expect(await inProject(world.outsider)).toBe('not_found');

    // Nothing is written in an archived project.
    const archived = await storeTaskProject({ archived: true });
    await storeTask(db, archived.project.id);
    expect(
      await outcome(() => listTaskMentionable(ctx, archived.worker, { task: `${archived.key}-1` })),
    ).toBe('forbidden');
  });
});

describe('storing mentions', () => {
  it('stores a comment’s mentions as rows its markers point at, and subscribes the people', async () => {
    const { id } = await commentOnTask(ctx, world.worker, {
      task: ref,
      text: `Ask ${mentionOf(world.follower)} and ${mentionOf(world.staff)}, ${mentionOf(world.follower)} first.`,
    });

    const rows = await mentionRows(id);
    expect(rows.map(({ userId }) => userId).sort()).toEqual(
      [world.follower.id, world.staff.id].sort(),
    );
    /**
     * The mention row of someone.
     *
     * @param actor - The person.
     * @returns Its ID.
     */
    const rowOf = (actor: Actor) => rows.find(({ userId }) => userId === actor.id)?.id ?? '';
    const body = await bodyOf(id);
    expect(body).toBe(
      `Ask ${storedMentionMarker(rowOf(world.follower))} and ${storedMentionMarker(rowOf(world.staff))}, ${storedMentionMarker(rowOf(world.follower))} first.`,
    );
    expect(body).not.toContain(world.follower.name);
    expect(body).not.toContain(world.follower.id);
    expect(await subscriberIds()).toEqual(
      [world.worker.id, world.follower.id, world.staff.id].sort(),
    );
  });

  it('stores a new task’s description with its mentions', async () => {
    const { reference } = await createTask(ctx, world.staff, {
      project: world.key,
      title: 'Check the colours',
      description: `${mentionOf(world.worker)} has the palette.`,
      priority: 'normal',
      due: '',
    });
    const [created] = await db
      .select({ id: task.id, description: task.description })
      .from(task)
      .where(and(eq(task.projectId, world.project.id), eq(task.number, 2)));
    expect(reference).toBe(`${world.key}-2`);
    const [row] = await db
      .select({ id: taskMention.id, userId: taskMention.userId, entryId: taskMention.entryId })
      .from(taskMention)
      .where(eq(taskMention.taskId, created?.id ?? ''));
    expect(row).toMatchObject({ userId: world.worker.id, entryId: null });
    expect(created?.description).toBe(`${storedMentionMarker(row?.id ?? '')} has the palette.`);
    const subscribed = await db
      .select({ userId: taskParticipant.userId })
      .from(taskParticipant)
      .where(eq(taskParticipant.taskId, created?.id ?? ''));
    expect(subscribed.map(({ userId }) => userId).sort()).toEqual(
      [world.staff.id, world.worker.id].sort(),
    );
  });

  it('keeps as text a key from another project or a request, and anyone who may not be mentioned', async () => {
    const other = await storeTaskProject();
    // The follower's company key in a request, as its list at "@" gives it to a colleague.
    const colleague = await memberActor(db, world.followCompanyId, 'client');
    const [requestKey] = (await listMentionable(ctx, colleague, { company: world.followCompanyId }))
      .filter(({ name }) => name === world.follower.name)
      .map(({ key }) => key);
    expect(requestKey).toBeDefined();
    const text = [
      mentionOf(world.follower, personKey(other.project.id, world.follower.id)),
      mentionOf(world.follower, requestKey),
      // The writer, a staff member the project doesn't show, someone outside it.
      mentionOf(world.worker),
      mentionOf(world.manager),
      mentionOf(world.outsider),
    ].join(' ');

    const { id } = await commentOnTask(ctx, world.worker, { task: ref, text });

    expect(await mentionRows(id)).toEqual([]);
    expect(await bodyOf(id)).toBe(text);
    expect(await subscriberIds()).toEqual([world.worker.id]);
  });

  it('stores at most the first people a text mentions', async () => {
    const people = await Promise.all(
      Array.from({ length: MAX_MENTIONS_PER_TEXT + 1 }, () =>
        memberActor(db, world.workCompanyId, 'watcher'),
      ),
    );
    const text = people.map((person) => mentionOf(person)).join(' ');
    const { id } = await commentOnTask(ctx, world.worker, { task: ref, text });

    const rows = await mentionRows(id);
    expect(rows).toHaveLength(MAX_MENTIONS_PER_TEXT);
    const last = people.at(-1);
    expect(rows.map(({ userId }) => userId)).not.toContain(last?.id);
    // The one too many stays as it was written.
    expect(writtenMentionKeys((await bodyOf(id)) ?? '')).toEqual(last ? [keyOf(last)] : []);
  });
});

describe('editing a text with mentions', () => {
  it('keeps an unchanged text as it was, its mentions given back as ones being written', async () => {
    await editTaskDescription(ctx, world.worker, {
      task: ref,
      text: `For ${mentionOf(world.follower)}.`,
      edits: 0,
    });
    const before = await mentionRows(null);
    const read = await getTask(ctx, world.worker, ref);
    expect(read.description.edit?.markdown).toBe(`For ${mentionOf(world.follower)}.`);

    const result = await editTaskDescription(ctx, world.worker, {
      task: ref,
      text: read.description.edit?.markdown ?? '',
      edits: read.description.edit?.edits ?? 0,
    });
    expect(result).toEqual({ changed: false });
    expect(await mentionRows(null)).toEqual(before);
  });

  it('keeps the old text as a version with names, and stores the new mentions afresh', async () => {
    await editTaskDescription(ctx, world.worker, {
      task: ref,
      text: `For ${mentionOf(world.follower)}.`,
      edits: 0,
    });
    // The follower unsubscribes; an edit that still mentions them doesn't put them back.
    await db
      .delete(taskParticipant)
      .where(
        and(eq(taskParticipant.taskId, taskId), eq(taskParticipant.userId, world.follower.id)),
      );

    await editTaskDescription(ctx, world.worker, {
      task: ref,
      text: `For ${mentionOf(world.follower)} and ${mentionOf(world.finance)}.`,
      edits: 1,
    });

    const rows = await mentionRows(null);
    expect(rows.map(({ userId }) => userId).sort()).toEqual(
      [world.follower.id, world.finance.id].sort(),
    );
    const [stored] = await db
      .select({ description: task.description })
      .from(task)
      .where(eq(task.id, taskId));
    expect(stored?.description).not.toContain(world.finance.name);
    const read = await getTask(ctx, world.staff, ref);
    expect(read.description.versions?.[0]?.text).toBe(`For @${world.follower.name}.`);
    expect(await subscriberIds()).toEqual([world.finance.id]);
  });

  it('keeps a mention of the editor as one, and no later edit subscribes them again', async () => {
    await editTaskDescription(ctx, world.staff, {
      task: ref,
      text: `For ${mentionOf(world.worker)}.`,
      edits: 0,
    });
    // The worker, mentioned and so subscribed, unsubscribes.
    await unsubscribeFromTask(ctx, world.worker, { task: ref });

    /**
     * Edits the description as someone, from the text its editor starts from.
     *
     * @param editor - Who edits it.
     * @param more - What they add at its end.
     */
    const editAs = async (editor: Actor, more: string) => {
      const read = await getTask(ctx, editor, ref);
      await editTaskDescription(ctx, editor, {
        task: ref,
        text: `${read.description.edit?.markdown ?? ''}${more}`,
        edits: read.description.edit?.edits ?? 0,
      });
    };
    /**
     * Checks that the description mentions the worker through a row its marker points at, and no
     * key is left in it.
     */
    const stillMentioned = async () => {
      const rows = await mentionRows(null);
      expect(rows.map(({ userId }) => userId)).toEqual([world.worker.id]);
      const [stored] = await db
        .select({ description: task.description })
        .from(task)
        .where(eq(task.id, taskId));
      expect(stored?.description).toContain(storedMentionMarker(rows[0]?.id ?? ''));
      expect(writtenMentionKeys(stored?.description ?? '')).toEqual([]);
    };

    // The worker edits the text that mentions them: their mention stays one.
    await editAs(world.worker, ' Done.');
    await stillMentioned();
    // Someone else edits it later: the worker isn't subscribed again.
    await editAs(world.staff, ' Thanks.');
    await stillMentioned();
    expect(await subscriberIds()).not.toContain(world.worker.id);
  });

  it('keeps a mention of someone who has left the project when the text is edited', async () => {
    await editTaskDescription(ctx, world.staff, {
      task: ref,
      text: `For ${mentionOf(world.follower)}.`,
      edits: 0,
    });
    await db.delete(projectCompany).where(eq(projectCompany.companyId, world.followCompanyId));

    const read = await getTask(ctx, world.worker, ref);
    expect(read.description.edit?.markdown).toBe(`For ${mentionOf(world.follower)}.`);
    await editTaskDescription(ctx, world.worker, {
      task: ref,
      text: `For ${mentionOf(world.follower)}, who has left.`,
      edits: 1,
    });

    expect((await mentionRows(null)).map(({ userId }) => userId)).toEqual([world.follower.id]);
    // A new text still can't mention them.
    const { id } = await commentOnTask(ctx, world.worker, {
      task: ref,
      text: `Ask ${mentionOf(world.follower)}.`,
    });
    expect(await mentionRows(id)).toEqual([]);
  });

  it('stores a comment’s new mentions when its author edits it', async () => {
    const { id } = await commentOnTask(ctx, world.follower, { task: ref, text: 'Who has it?' });
    await editTaskComment(ctx, world.follower, {
      task: ref,
      comment: id,
      text: `Who has it, ${mentionOf(world.staff)}?`,
      edits: 0,
    });
    const rows = await mentionRows(id);
    expect(rows.map(({ userId }) => userId)).toEqual([world.staff.id]);
    expect(await bodyOf(id)).toBe(`Who has it, ${storedMentionMarker(rows[0]?.id ?? '')}?`);
    expect(await subscriberIds()).toContain(world.staff.id);
  });
});

describe('reading mentions', () => {
  let commentId: string;

  beforeEach(async () => {
    commentId = (
      await commentOnTask(ctx, world.staff, {
        task: ref,
        text: `${mentionOf(world.follower)} and ${mentionOf(world.worker)}, have a look.`,
      })
    ).id;
  });

  /**
   * The mentions of the comment as someone reads them, in the order the
   * people are given.
   *
   * @param reader - Who reads.
   * @param people - Whom to look up.
   * @returns Each one's mention, as read.
   */
  async function mentionsAs(reader: Actor, people: Actor[]) {
    const read = await getTask(ctx, reader, ref);
    const comment = read.history.entries.find(({ id }) => id === commentId);
    const rows = await mentionRows(commentId);
    return people.map((person) => {
      const rowId = rows.find(({ userId }) => userId === person.id)?.id ?? '';
      return comment?.body?.mentions?.[rowId];
    });
  }

  it('gives every reader the people by name, and keys only to those who may write', async () => {
    const [asWorker] = await mentionsAs(world.worker, [world.follower]);
    expect(asWorker).toEqual({
      userId: null,
      name: world.follower.name,
      staff: false,
      isViewer: false,
      key: keyOf(world.follower),
    });
    const [asWatcher] = await mentionsAs(world.watcher, [world.follower]);
    expect(asWatcher).toMatchObject({ name: world.follower.name, key: null });
    // The staff who may open a user's page get the ID, for the link.
    const admin = await staffActor(db, 'platform_admin');
    const [asAdmin] = await mentionsAs(admin, [world.follower]);
    expect(asAdmin).toMatchObject({ userId: world.follower.id, key: null });
    // The one mentioned sees it's them.
    const [own] = await mentionsAs(world.worker, [world.worker]);
    expect(own).toMatchObject({ isViewer: true, key: keyOf(world.worker) });
    // Nothing is written while signed in as someone.
    const [signedIn] = await mentionsAs(signedInAs(world.worker, admin), [world.follower]);
    expect(signedIn).toMatchObject({ name: world.follower.name, key: null });
  });

  it('keeps a mention when its person loses access, and forgets a deleted account', async () => {
    await db.delete(projectCompany).where(eq(projectCompany.companyId, world.followCompanyId));
    await db.delete(user).where(eq(user.id, world.worker.id));

    const [follower] = await mentionsAs(world.staff, [world.follower]);
    expect(follower).toMatchObject({ name: world.follower.name, key: keyOf(world.follower) });
    const read = await getTask(ctx, world.staff, ref);
    const comment = read.history.entries.find(({ id }) => id === commentId);
    const gone = Object.values(comment?.body?.mentions ?? {}).find(
      ({ name }) => name !== world.follower.name,
    );
    expect(gone).toEqual({ userId: null, name: null, staff: false, isViewer: false, key: null });
    expect(await mentionRows(commentId)).toHaveLength(2);
    // Its author edits it from a text with the deleted account's mention as a plain "@".
    expect(comment?.body?.edit?.markdown).toBe(`${mentionOf(world.follower)} and @, have a look.`);
  });

  it('names nobody for a marker of another text’s mention', async () => {
    const [row] = await mentionRows(commentId);
    const other = await storeTaskEntry(db, taskId, {
      authorId: world.staff.id,
      body: `Copied: ${storedMentionMarker(row?.id ?? '')}`,
    });
    const read = await getTask(ctx, world.worker, ref);
    expect(read.history.entries.find(({ id }) => id === other.id)?.body?.mentions).toBeUndefined();
    expect(read.description.mentions).toBeUndefined();
  });
});

describe('locking', () => {
  it('locks the people a comment mentions, so a deactivation at that moment takes turns', async () => {
    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        // The deactivation, holding the follower's row until the comment waits for it.
        await tx.select().from(user).where(eq(user.id, world.follower.id)).for('update');
        await tx
          .update(user)
          .set({ deactivatedAt: new Date() })
          .where(eq(user.id, world.follower.id));
      },
      () =>
        commentOnTask(ctx, world.worker, {
          task: ref,
          text: `Thanks ${mentionOf(world.follower)}.`,
        }),
    );
    expect(second.status).toBe('fulfilled');
    const id = second.status === 'fulfilled' ? second.value.id : '';
    // Read again once the row was locked: nobody to mention by then.
    expect(await mentionRows(id)).toEqual([]);
    expect(await subscriberIds()).toEqual([world.worker.id]);
  });
});
