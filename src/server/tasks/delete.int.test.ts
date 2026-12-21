/**
 * @file Integration tests for deleting a task for good (decision 0100):
 * nothing that was written on it is left anywhere in the database, its
 * number and the audit event aside; its files are noted for the job; its
 * subtasks, the requests linked to it and other tasks stay; the number typed
 * must be its own; it asks for a recent confirmation; and it takes turns with
 * the other changes to the project's tasks. Which roles may do it is in the
 * authorization matrix.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { deletedFile, project as projectTable, task, taskRequestLink } from '@/db/schema';

import {
  actorFor,
  atTheSameMoment,
  auditEvents,
  createCompany,
  enableTwoFactor,
  fillRateLimitBucket,
  minutesAgo,
  staffActor,
  storeAttachment,
  storeRequest,
  storeTask,
  tablesWith,
} from '../../../tests/integration/helpers';
import { RATE_LIMITS } from '../rate-limit';
import { addChecklistItem } from './checklist';
import { commentOnTask } from './comments';
import { createTask } from './create';
import deleteTask from './delete';
import { getTask } from './detail';
import { editTaskDescription } from './edits';
import { linkTask } from './links';
import { addSubtask } from './subtasks';
import { ctx, db, sent, storage, storeTaskProject } from './test-helpers';
import { logTaskTime } from './time';

/** What's written everywhere on the task that's deleted, to look for afterwards. */
const SECRET = 'swordfish';

/** An hour of work, as the form sends it. */
const HOUR = { worker: '', day: '2026-12-10', hours: '1', minutes: '0' };

/**
 * Whether a task is still there.
 *
 * @param id - The task.
 * @returns Its parent and number, or `undefined`.
 */
async function storedTask(id: string) {
  const [found] = await db
    .select({ number: task.number, parentId: task.parentId })
    .from(task)
    .where(eq(task.id, id));
  return found;
}

describe('deleteTask', () => {
  it('leaves nothing of what was written on it, anywhere', async () => {
    const { key, project, worker, staff } = await storeTaskProject();
    const doomed = await storeTask(db, project.id, {
      title: `The ${SECRET} page`,
      description: `The password is ${SECRET}.`,
    });
    const ref = `${key}-${String(doomed.number)}`;
    await editTaskDescription(ctx, worker, { task: ref, text: `Now ${SECRET}2.`, edits: 0 });
    await commentOnTask(ctx, staff, { task: ref, text: `Use ${SECRET}.` });
    await addChecklistItem(ctx, worker, { task: ref, text: `Try ${SECRET}` });
    await logTaskTime(ctx, staff, { ...HOUR, task: ref, description: `Typed ${SECRET}` });
    const file = await storeAttachment(db, storage, { taskId: doomed.id, name: `${SECRET}.txt` });
    expect(await tablesWith(db, SECRET)).not.toEqual([]);
    const mailed = sent.length;

    const admin = await staffActor(db, 'platform_admin');
    expect(await deleteTask(ctx, admin, { task: ref, confirmNumber: ref })).toEqual({
      project: key,
      reference: ref,
    });

    expect(await tablesWith(db, SECRET)).toEqual([]);
    // Its ID stands nowhere either, so no row that names it was forgotten.
    expect(await tablesWith(db, doomed.id)).toEqual([]);
    expect(await db.select({ id: deletedFile.attachmentId }).from(deletedFile)).toEqual([
      { id: file },
    ]);
    expect(await auditEvents(db, { action: 'task_deleted' })).toEqual([
      expect.objectContaining({ actorUserId: admin.id, details: { task: ref } }),
    ]);
    expect(sent).toHaveLength(mailed);
    await expect(getTask(ctx, admin, ref)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('keeps its subtasks, the tasks and requests linked to it, and never gives its number again', async () => {
    const { key, project, worker } = await storeTaskProject();
    const doomed = await storeTask(db, project.id);
    const linked = await storeTask(db, project.id);
    const child = await storeTask(db, project.id);
    const ref = `${key}-${String(doomed.number)}`;
    const linkedRef = `${key}-${String(linked.number)}`;
    await addSubtask(ctx, worker, { task: ref, subtask: `${key}-${String(child.number)}` });
    await linkTask(ctx, worker, { task: linkedRef, other: ref, kind: 'related' });
    const company = await createCompany(db);
    const request = await storeRequest(db, company.id);
    await db.insert(taskRequestLink).values({ taskId: doomed.id, requestId: request.id });

    const admin = await staffActor(db, 'platform_admin');
    // Without the key is fine too, as when a task is linked.
    await deleteTask(ctx, admin, { task: ref, confirmNumber: String(doomed.number) });

    expect(await storedTask(child.id)).toEqual({ number: child.number, parentId: null });
    const other = await getTask(ctx, worker, linkedRef);
    expect(other.links).toEqual([]);
    expect(other.history.entries.filter(({ kind }) => kind === 'link')).toEqual([
      expect.objectContaining({ otherTask: null }),
    ]);
    expect(await tablesWith(db, request.id)).toEqual(['request']);
    const { reference } = await createTask(ctx, worker, {
      project: key,
      title: 'Next',
      description: '',
      priority: 'normal',
      due: '',
    });
    expect(reference).toBe(`${key}-4`);
  });

  it('works in an archived project', async () => {
    const { key, project } = await storeTaskProject({ archived: true });
    const doomed = await storeTask(db, project.id);
    const admin = await staffActor(db, 'platform_admin');
    await deleteTask(ctx, admin, {
      task: `${key}-${String(doomed.number)}`,
      confirmNumber: `#${String(doomed.number)}`,
    });
    expect(await storedTask(doomed.id)).toBeUndefined();
  });

  it('refuses another number than its own, and deletes nothing', async () => {
    const { key, project } = await storeTaskProject();
    const doomed = await storeTask(db, project.id);
    const admin = await staffActor(db, 'platform_admin');
    const ref = `${key}-${String(doomed.number)}`;
    for (const confirmNumber of [`${key}-9`, `ZZZ-${String(doomed.number)}`, 'delete']) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      await expect(deleteTask(ctx, admin, { task: ref, confirmNumber })).rejects.toMatchObject({
        code: 'invalid',
        key: 'errors.deletion.wrongTaskNumber',
      });
    }
    await expect(deleteTask(ctx, admin, { task: ref, confirmNumber: ' ' })).rejects.toThrow();
    expect(await storedTask(doomed.id)).toBeDefined();
  });

  it('asks for a confirmation from the last 15 minutes, and stops past the limit', async () => {
    const { key, project } = await storeTaskProject();
    const doomed = await storeTask(db, project.id);
    const { id } = await staffActor(db, 'platform_admin');
    await enableTwoFactor(db, id);
    const ref = `${key}-${String(doomed.number)}`;
    const input = { task: ref, confirmNumber: ref };

    await expect(
      deleteTask(ctx, await actorFor(db, id, { confirmedAt: minutesAgo(16) }), input),
    ).rejects.toMatchObject({ code: 'confirmation_required' });
    const confirmed = await actorFor(db, id, { confirmedAt: minutesAgo(1) });
    await fillRateLimitBucket(db, `deletion:user:${id}`, RATE_LIMITS.deletionsPerUser.limit);
    await expect(deleteTask(ctx, confirmed, input)).rejects.toMatchObject({ code: 'rate_limited' });
    expect(await storedTask(doomed.id)).toBeDefined();
  });

  it('makes a comment, logged time or a subtask that waited for it find nothing', async () => {
    const { key, project, staff } = await storeTaskProject();
    const otherRef = `${key}-${String((await storeTask(db, project.id)).number)}`;
    // Named in the form as the subtask, it's a number that no task has (`invalid`).
    const changes: [code: string, change: (ref: string) => Promise<unknown>][] = [
      ['not_found', (ref) => commentOnTask(ctx, staff, { task: ref, text: 'Still on it.' })],
      ['not_found', (ref) => logTaskTime(ctx, staff, { ...HOUR, task: ref, description: 'Drew' })],
      ['not_found', (ref) => addSubtask(ctx, staff, { task: ref, subtask: otherRef })],
      ['invalid', (ref) => addSubtask(ctx, staff, { task: otherRef, subtask: ref })],
    ];
    for (const [code, change] of changes) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      const doomed = await storeTask(db, project.id);
      // eslint-disable-next-line no-await-in-loop -- one after the other
      const { second } = await atTheSameMoment(
        db,
        // As the deletion does it: the project's row first, then the task.
        async (tx) => {
          await tx
            .select({ id: projectTable.id })
            .from(projectTable)
            .where(eq(projectTable.id, project.id))
            .for('no key update');
          await tx.delete(task).where(eq(task.id, doomed.id));
        },
        () => change(`${key}-${String(doomed.number)}`),
      );
      expect(second).toMatchObject({ status: 'rejected', reason: { code } });
    }
  });

  it('waits for a change to another task of the project, and then goes on', async () => {
    const { key, project } = await storeTaskProject();
    const doomed = await storeTask(db, project.id);
    const admin = await staffActor(db, 'platform_admin');
    const ref = `${key}-${String(doomed.number)}`;
    const { second } = await atTheSameMoment(
      db,
      // Any change to a task holds the project's row like this.
      (tx) =>
        tx
          .select({ id: projectTable.id })
          .from(projectTable)
          .where(eq(projectTable.id, project.id))
          .for('share'),
      () => deleteTask(ctx, admin, { task: ref, confirmNumber: ref }),
    );
    expect(second.status).toBe('fulfilled');
    expect(await storedTask(doomed.id)).toBeUndefined();
  });
});
