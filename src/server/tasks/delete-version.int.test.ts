/**
 * @file Integration tests for deleting an earlier version of a task's text
 * for good (decision 0099): its text goes and the version keeps its place,
 * so an edit is still checked against how many there are; it's of this task
 * only, once, also in an archived project, and with a recent confirmation.
 * Which roles may do it is in the authorization matrix.
 */
import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { project as projectTable, taskTextVersion } from '@/db/schema';
import { defined } from '@/lib/defined';

import {
  actorFor,
  auditEvents,
  enableTwoFactor,
  minutesAgo,
  staffActor,
  storeTask,
} from '../../../tests/integration/helpers';
import deleteTaskTextVersion from './delete-version';
import { getTask } from './detail';
import { editTaskDescription } from './edits';
import { ctx, db, storeTaskProject } from './test-helpers';

/**
 * A task whose description was edited once, from one that holds a password.
 *
 * @returns Its project with its readers, the task's reference and its ID, and the version's ID.
 */
async function editedTask() {
  const readers = await storeTaskProject();
  const { id, number } = await storeTask(db, readers.project.id, {
    description: 'The password is swordfish.',
  });
  const reference = `${readers.key}-${String(number)}`;
  await editTaskDescription(ctx, readers.worker, { task: reference, text: 'Hero.', edits: 0 });
  const [version] = await db
    .select({ id: taskTextVersion.id, body: taskTextVersion.body })
    .from(taskTextVersion)
    .where(eq(taskTextVersion.taskId, id))
    .orderBy(asc(taskTextVersion.id));
  expect(version?.body).toContain('swordfish');
  return { readers, reference, version: defined(version, 'the version').id };
}

describe('deleteTaskTextVersion', () => {
  it('empties the version, keeps its place, and leaves the text as it is', async () => {
    const { readers, reference, version } = await editedTask();
    const admin = await staffActor(db, 'platform_admin');

    await deleteTaskTextVersion(ctx, admin, { task: reference, version });

    const task = await getTask(ctx, admin, reference);
    expect(task.description).toMatchObject({
      text: 'Hero.',
      versions: [{ id: version, text: '', deleted: true }],
    });
    expect(await auditEvents(db, { action: 'text_version_deleted' })).toEqual([
      expect.objectContaining({ actorUserId: admin.id, details: { task: reference } }),
    ]);
    // An edit is still checked against how often the text was edited.
    await expect(
      editTaskDescription(ctx, readers.worker, { task: reference, text: 'No.', edits: 0 }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await editTaskDescription(ctx, readers.worker, { task: reference, text: 'Yes.', edits: 1 });
  });

  it('works in an archived project', async () => {
    const { readers, reference, version } = await editedTask();
    const admin = await staffActor(db, 'platform_admin');
    await db
      .update(projectTable)
      .set({ archivedAt: new Date() })
      .where(eq(projectTable.id, readers.project.id));

    await deleteTaskTextVersion(ctx, admin, { task: reference, version });

    const [row] = await db.select({ body: taskTextVersion.body }).from(taskTextVersion);
    expect(row?.body).toBe('');
  });

  it('refuses one that was deleted already, another task’s, and what isn’t a version', async () => {
    const { readers, reference, version } = await editedTask();
    const admin = await staffActor(db, 'platform_admin');
    const other = await storeTask(db, readers.project.id);

    await expect(
      deleteTaskTextVersion(ctx, admin, {
        task: `${readers.key}-${String(other.number)}`,
        version,
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      deleteTaskTextVersion(ctx, admin, { task: reference, version: 'first' }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await deleteTaskTextVersion(ctx, admin, { task: reference, version });
    await expect(
      deleteTaskTextVersion(ctx, admin, { task: reference, version }),
    ).rejects.toMatchObject({ code: 'conflict', key: 'errors.deletion.versionGone' });
  });

  it('asks for a confirmation with the second step from the last 15 minutes', async () => {
    const { reference, version } = await editedTask();
    const { id } = await staffActor(db, 'platform_admin');
    await enableTwoFactor(db, id);

    await expect(
      deleteTaskTextVersion(ctx, await actorFor(db, id, { confirmedAt: minutesAgo(16) }), {
        task: reference,
        version,
      }),
    ).rejects.toMatchObject({ code: 'confirmation_required' });
  });
});
