/**
 * @file Integration tests for claiming uploads for a task's text (decision
 * 0089): the files go on the task's description or on a comment, each text
 * counts its own files against the limit, and a file that's on a request's
 * text already can't move to a task's. A request's texts are tested with
 * their services (`src/server/requests/attachment-claims.int.test.ts`).
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { requestAttachment } from '@/db/schema';
import { MAX_ATTACHMENTS_PER_TEXT } from '@/lib/requests';

import {
  createCompany,
  setupTestContext,
  staffActor,
  storeAttachment,
  storeProject,
  storeRequest,
  storeTask,
  storeTaskEntry,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { type AttachmentPlace, claimAttachments } from './claims';

const { db, storage } = setupTestContext();

/** A staff member who writes on tasks and uploads files. */
let writer: Actor;
/** Their task. */
let taskId: string;

beforeEach(async () => {
  writer = await staffActor(db, 'manager');
  taskId = (await storeTask(db, (await storeProject(db)).id)).id;
});

/**
 * A file the writer uploaded, not sent yet.
 *
 * @returns Its ID.
 */
function upload(): Promise<string> {
  return storeAttachment(db, storage, { uploadedBy: writer.id });
}

/**
 * Files the writer uploaded, not sent yet.
 *
 * @param count - How many.
 * @returns Their IDs.
 */
async function uploads(count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let index = 0; index < count; index += 1) {
    // One after another, each with its file.
    // eslint-disable-next-line no-await-in-loop -- See above.
    ids.push(await upload());
  }
  return ids;
}

/**
 * Claims files for a text, in a transaction of its own.
 *
 * @param place - The text.
 * @param ids - The files.
 * @returns How many were sent.
 */
function claim(place: AttachmentPlace, ids: readonly string[]) {
  return db.transaction((tx) => claimAttachments(tx, writer, place, ids));
}

/**
 * Where a file is now.
 *
 * @param id - The file.
 * @returns Its request, task and their texts.
 */
async function placeOf(id: string) {
  const [row] = await db
    .select({
      requestId: requestAttachment.requestId,
      entryId: requestAttachment.entryId,
      taskId: requestAttachment.taskId,
      taskEntryId: requestAttachment.taskEntryId,
    })
    .from(requestAttachment)
    .where(eq(requestAttachment.id, id));
  return row;
}

describe('claiming files for a task’s text', () => {
  it('puts them on the task’s description, or on a comment', async () => {
    const comment = await storeTaskEntry(db, taskId, { authorId: writer.id });
    const onDescription = await upload();
    const onComment = await upload();

    expect(await claim({ taskId, taskEntryId: null }, [onDescription])).toBe(1);
    expect(await claim({ taskId, taskEntryId: comment.id }, [onComment])).toBe(1);

    expect(await placeOf(onDescription)).toEqual({
      requestId: null,
      entryId: null,
      taskId,
      taskEntryId: null,
    });
    expect(await placeOf(onComment)).toEqual({
      requestId: null,
      entryId: null,
      taskId,
      taskEntryId: comment.id,
    });
  });

  it(`counts each text’s own files against ${MAX_ATTACHMENTS_PER_TEXT}`, async () => {
    const comment = await storeTaskEntry(db, taskId, { authorId: writer.id });
    const first = await uploads(MAX_ATTACHMENTS_PER_TEXT - 1);
    await claim({ taskId, taskEntryId: comment.id }, first);

    // The description has none yet, so it takes as many as a text may have.
    expect(
      await claim({ taskId, taskEntryId: null }, await uploads(MAX_ATTACHMENTS_PER_TEXT)),
    ).toBe(MAX_ATTACHMENTS_PER_TEXT);
    const last = await upload();
    const tooMany = await upload();
    await expect(claim({ taskId, taskEntryId: comment.id }, [last, tooMany])).rejects.toMatchObject(
      { code: 'invalid', key: 'errors.attachments.tooMany' },
    );
    expect(await claim({ taskId, taskEntryId: comment.id }, [last])).toBe(1);
  });

  it('refuses a file a request’s text has, naming it, and moves nothing', async () => {
    const requestId = (await storeRequest(db, (await createCompany(db)).id)).id;
    const onRequest = await upload();
    const fresh = await upload();
    await claim({ requestId, entryId: null }, [onRequest]);

    const refused = claim({ taskId, taskEntryId: null }, [fresh, onRequest]);
    await expect(refused).rejects.toBeInstanceOf(ServiceError);
    await expect(refused).rejects.toMatchObject({
      code: 'conflict',
      key: 'errors.attachments.unavailable',
    });
    expect(await placeOf(onRequest)).toMatchObject({ requestId, taskId: null });
    expect(await placeOf(fresh)).toMatchObject({ requestId: null, taskId: null });
  });
});
