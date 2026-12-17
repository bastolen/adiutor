/**
 * @file Integration tests for what a project's Assignee filter offers
 * (decision 0088): "Me" only to whoever works on the project, and by name
 * the people its tasks are assigned to who still work on it, each by their
 * key in the project, never a user ID; never the reader among them, someone
 * who may be assigned but isn't, or someone who stopped working on it. A
 * project the reader can't see, or any while projects are off, is not found.
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { projectCompany, user } from '@/db/schema';

import {
  inSequence,
  saveSettings,
  signedInAs,
  storeTask,
  storeTaskParticipant,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { listTaskAssigneeChoices } from './assignee-filter';
import personKey from './person-key';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

let world: TaskProject;

beforeEach(async () => {
  world = await storeTaskProject();
  const names: [Actor, string][] = [
    [world.staff, 'Ann Support'],
    [world.worker, 'Zoe Client'],
    [world.watcher, 'Wes Watcher'],
  ];
  await inSequence(names, ([person, name]) =>
    db.update(user).set({ name }).where(eq(user.id, person.id)),
  );
  const first = await storeTask(db, world.project.id);
  const second = await storeTask(db, world.project.id, { status: 'done' });
  await inSequence(
    [
      [first.id, world.staff],
      [first.id, world.worker],
      // On two tasks, named once.
      [second.id, world.worker],
      // A Watcher doesn't work on the project, so their row doesn't count.
      [second.id, world.watcher],
    ] as const,
    ([taskId, person]) => storeTaskParticipant(db, taskId, person.id, 'assignee'),
  );
  // A subscriber isn't an assignee.
  await storeTaskParticipant(db, first.id, world.follower.id, 'subscriber');
});

/**
 * The person's key in the project.
 *
 * @param person - Them.
 * @returns The key.
 */
const keyOf = (person: Actor) => personKey(world.project.id, person.id);

describe('listTaskAssigneeChoices', () => {
  it('offers "Me" to whoever works on the project, and the others its tasks are assigned to by name', async () => {
    expect(await listTaskAssigneeChoices(ctx, world.worker, world.key)).toEqual({
      mayBeAssigned: true,
      people: [{ key: keyOf(world.staff), name: 'Ann Support' }],
    });
    expect(await listTaskAssigneeChoices(ctx, world.staff, world.key)).toEqual({
      mayBeAssigned: true,
      people: [{ key: keyOf(world.worker), name: 'Zoe Client' }],
    });
  });

  it('offers no "Me" to whoever only reads the project, and the same names', async () => {
    const everyone = [
      { key: keyOf(world.staff), name: 'Ann Support' },
      { key: keyOf(world.worker), name: 'Zoe Client' },
    ];
    // Someone at a company that follows it, a Watcher, and staff who only manage every project.
    await inSequence([world.follower, world.watcher, world.manager], async (reader) =>
      expect(await listTaskAssigneeChoices(ctx, reader, world.key)).toEqual({
        mayBeAssigned: false,
        people: everyone,
      }),
    );
  });

  it('leaves out whoever stopped working on the project, whatever their rows say', async () => {
    await db
      .update(projectCompany)
      .set({ level: 'follow' })
      .where(eq(projectCompany.companyId, world.workCompanyId));
    expect(await listTaskAssigneeChoices(ctx, world.worker, world.key)).toEqual({
      mayBeAssigned: false,
      people: [{ key: keyOf(world.staff), name: 'Ann Support' }],
    });
  });

  it('reads while signed in as someone, as them', async () => {
    expect(
      await listTaskAssigneeChoices(ctx, signedInAs(world.worker, world.manager), world.key),
    ).toEqual({
      mayBeAssigned: true,
      people: [{ key: keyOf(world.staff), name: 'Ann Support' }],
    });
  });

  it('finds no project the reader can’t see, and none while projects are off', async () => {
    /**
     * The code the reader's list is refused with.
     *
     * @param reader - Who asks.
     * @returns The error's code.
     */
    const refusal = (reader: Actor) =>
      listTaskAssigneeChoices(ctx, reader, world.key).catch((error: unknown) =>
        error instanceof ServiceError ? error.code : error,
      );
    expect(await refusal(world.outsider)).toBe('not_found');
    expect(await refusal(world.otherStaff)).toBe('not_found');
    await saveSettings(db, { 'projects.enabled': false });
    expect(await refusal(world.staff)).toBe('not_found');
  });
});
