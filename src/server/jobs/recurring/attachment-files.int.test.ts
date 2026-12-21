/**
 * @file Integration tests for the job that purges unsent attachments: after
 * 25 hours, once the uploader's account is gone, and unfinished uploads
 * after an hour; a sent file, or one uploaded lately, stays; the files of
 * removed attachments that are still in storage are deleted; nothing
 * happens without a storage, or in a folder that isn't set up. A file's
 * preview goes with it. The files of a request deleted for good go too, a
 * few minutes after it.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { deletedFile, heldMail, heldMailFile, requestAttachment, request } from '@/db/schema';

import {
  createCompany,
  createStaffSettings,
  createUser,
  memberActor,
  minutesAgo,
  setupTestContext,
  storeAttachment,
  storeProject,
  storeRequest,
  storeTask,
} from '../../../../tests/integration/helpers';
import { attachmentKey, heldFileKey, pageKey, previewKey, storageFor } from '../../storage';
import attachmentFiles from './attachment-files';

const { ctx, db, storage } = setupTestContext();

/** Someone at a company. */
let uploader: string;

/** A request of that company. */
let requestId: string;

beforeEach(async () => {
  await createStaffSettings(db);
  const company = await createCompany(db);
  uploader = (await memberActor(db, company.id, 'client')).id;
  requestId = (await storeRequest(db, company.id)).id;
});

/**
 * A storage that isn't there: none is chosen.
 *
 * @returns Nothing.
 */
async function noStorage() {
  return null;
}

/**
 * Runs the job with time to spare.
 *
 * @param context - The service context; the test's own unless given.
 * @returns Its summary.
 */
async function run(context = ctx) {
  return attachmentFiles.run(context, { deadline: new Date(Date.now() + 30_000) });
}

/**
 * The IDs of the attachments left.
 *
 * @returns Their IDs.
 */
async function left(): Promise<string[]> {
  return (await db.select({ id: requestAttachment.id }).from(requestAttachment)).map(
    (row) => row.id,
  );
}

describe('attachment-files', () => {
  it('purges unsent files after 25 hours, and unfinished uploads after an hour, file and row', async () => {
    const old = await storeAttachment(db, storage, {
      uploadedBy: uploader,
      createdAt: minutesAgo(26 * 60),
      preview: 'drawn',
    });
    const unfinished = await storeAttachment(db, storage, {
      uploadedBy: uploader,
      createdAt: minutesAgo(61),
      uploadedAt: null,
    });
    const recent = await storeAttachment(db, storage, {
      uploadedBy: uploader,
      createdAt: minutesAgo(23 * 60),
    });
    const uploading = await storeAttachment(db, storage, {
      uploadedBy: uploader,
      createdAt: minutesAgo(5),
      uploadedAt: null,
    });
    const sent = await storeAttachment(db, storage, {
      uploadedBy: uploader,
      requestId,
      createdAt: minutesAgo(30 * 24 * 60),
    });
    const onTask = await storeAttachment(db, storage, {
      uploadedBy: uploader,
      taskId: (await storeTask(db, (await storeProject(db)).id)).id,
      createdAt: minutesAgo(30 * 24 * 60),
    });

    expect(await run()).toEqual({
      summary: { unsentFiles: 2, removedFiles: 0, heldFiles: 0, deletedFiles: 0 },
    });

    expect((await left()).sort()).toEqual([recent, uploading, sent, onTask].sort());
    expect(await storage.get(attachmentKey(old))).toBeNull();
    expect(await storage.get(previewKey(old))).toBeNull();
    expect(await storage.get(attachmentKey(unfinished))).toBeNull();
    expect(await storage.get(attachmentKey(recent))).not.toBeNull();
    expect(await storage.get(attachmentKey(sent))).not.toBeNull();
    expect(await storage.get(attachmentKey(onTask))).not.toBeNull();
  });

  it('purges an unsent file at once when its uploader’s account is gone', async () => {
    const gone = await createUser(db, 'gone@adiutor.test');
    const orphan = await storeAttachment(db, storage, { uploadedBy: null });
    await storeAttachment(db, storage, { uploadedBy: gone });

    expect(await run()).toEqual({
      summary: { unsentFiles: 1, removedFiles: 0, heldFiles: 0, deletedFiles: 0 },
    });
    expect(await left()).not.toContain(orphan);
  });

  it('deletes the files of held mails once confirmed, expired, deleted or left unfinished an hour, and keeps those still waiting or being held', async () => {
    const files = new Map<string, string>();
    const kept = ['waiting', 'being held', 'being held, its link ended'];
    for (const [state, usedAt, expiresAt, heldAt, createdAt] of [
      ['waiting', null, minutesAgo(-60), minutesAgo(5), minutesAgo(5)],
      ['used', minutesAgo(5), minutesAgo(-60), minutesAgo(10), minutesAgo(10)],
      ['expired', null, minutesAgo(5), minutesAgo(10), minutesAgo(10)],
      ['deleted', null, minutesAgo(-60), minutesAgo(5), minutesAgo(5)],
      // Its run stopped before its files were all written, or it's being held right now.
      ['unfinished', null, minutesAgo(-60), null, minutesAgo(61)],
      ['being held', null, minutesAgo(-60), null, minutesAgo(1)],
      // Its person signed out everywhere meanwhile: its run is still writing its files.
      ['being held, its link ended', null, minutesAgo(1), null, minutesAgo(1)],
    ] as const) {
      // One after another, each with its file.
      // eslint-disable-next-line no-await-in-loop -- See above.
      const [held] = await db
        .insert(heldMail)
        .values({
          userId: uploader,
          kind: 'request',
          title: 'The printer jams',
          body: 'Every second page.',
          expiresAt,
          usedAt,
          heldAt,
          createdAt,
        })
        .returning({ id: heldMail.id });
      // eslint-disable-next-line no-await-in-loop -- See above.
      const [file] = await db
        .insert(heldMailFile)
        .values({ heldMailId: held?.id, name: 'jam.png', size: 3, position: 0 })
        .returning({ id: heldMailFile.id });
      const id = file?.id ?? '';
      // eslint-disable-next-line no-await-in-loop -- See above.
      await storage.put(heldFileKey(id), new Uint8Array([1, 2, 3]), 'image/png');
      files.set(state, id);
      if (state === 'deleted' && held) {
        // eslint-disable-next-line no-await-in-loop -- See above.
        await db.delete(heldMail).where(eq(heldMail.id, held.id));
      }
    }

    expect(await run()).toEqual({
      summary: { unsentFiles: 0, removedFiles: 0, heldFiles: 4, deletedFiles: 0 },
    });

    const rows = await db.select({ id: heldMailFile.id }).from(heldMailFile);
    expect(rows.map(({ id }) => id).sort()).toEqual(kept.map((state) => files.get(state)).sort());
    for (const [state, id] of files) {
      // eslint-disable-next-line no-await-in-loop -- one file at a time
      const stored = await storage.get(heldFileKey(id));
      expect(stored === null, state).toBe(!kept.includes(state));
    }
  });

  it('deletes the files of removed attachments still in storage, and notes they’re gone', async () => {
    const removed = await storeAttachment(db, storage, {
      uploadedBy: uploader,
      requestId,
      name: 'invoice.pdf',
      contentType: 'application/pdf',
      preview: 'drawn',
    });
    const deletedAlready = await storeAttachment(db, storage, { uploadedBy: uploader, requestId });
    await db
      .update(requestAttachment)
      .set({ removedAt: minutesAgo(5) })
      .where(eq(requestAttachment.id, removed));
    await db
      .update(requestAttachment)
      .set({ removedAt: minutesAgo(5), fileDeletedAt: minutesAgo(5) })
      .where(eq(requestAttachment.id, deletedAlready));

    expect(await run()).toEqual({
      summary: { unsentFiles: 0, removedFiles: 1, heldFiles: 0, deletedFiles: 0 },
    });

    expect(await storage.get(attachmentKey(removed))).toBeNull();
    expect(await storage.get(previewKey(removed))).toBeNull();
    expect(await storage.get(pageKey(removed))).toBeNull();
    const [row] = await db
      .select({ fileDeletedAt: requestAttachment.fileDeletedAt })
      .from(requestAttachment)
      .where(eq(requestAttachment.id, removed));
    expect(row?.fileDeletedAt).toBeInstanceOf(Date);
    // Its row stays: it's the mark that says who removed it.
    expect(await left()).toContain(removed);
    expect(await run()).toEqual({
      summary: { unsentFiles: 0, removedFiles: 0, heldFiles: 0, deletedFiles: 0 },
    });
  });

  it('deletes the files of a request that was deleted for good, ten minutes after it', async () => {
    const early = await storeAttachment(db, storage, { requestId, preview: 'drawn' });
    const late = await storeAttachment(db, storage, { requestId, preview: 'drawn' });
    await db.insert(deletedFile).values([
      { attachmentId: early, createdAt: minutesAgo(11) },
      { attachmentId: late, createdAt: minutesAgo(9) },
    ]);
    await db.delete(request).where(eq(request.id, requestId));

    expect(await run()).toEqual({
      summary: { unsentFiles: 0, removedFiles: 0, heldFiles: 0, deletedFiles: 1 },
    });

    expect(await storage.get(attachmentKey(early))).toBeNull();
    expect(await storage.get(previewKey(early))).toBeNull();
    expect(await storage.get(attachmentKey(late))).not.toBeNull();
    // What's still to delete is still noted.
    expect(await db.select({ id: deletedFile.attachmentId }).from(deletedFile)).toEqual([
      { id: late },
    ]);
  });

  it('does nothing in a folder that isn’t set up as Adiutor’s', async () => {
    const old = await storeAttachment(db, storage, {
      uploadedBy: uploader,
      createdAt: minutesAgo(26 * 60),
    });
    // A server started without its volume: an empty folder, without the marker.
    const empty = await mkdtemp(join(tmpdir(), 'adiutor-unmarked-'));
    try {
      const unmarked = storageFor({ driver: 'local', dir: empty });
      expect(
        await run({
          ...ctx,
          /**
           * The folder without its marker.
           *
           * @returns Its storage.
           */
          storage: async () => unmarked,
        }),
      ).toEqual({ summary: { unsentFiles: 0, removedFiles: 0, heldFiles: 0, deletedFiles: 0 } });
      expect(await left()).toEqual([old]);
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });

  it('does nothing while no storage is chosen', async () => {
    await storeAttachment(db, storage, { uploadedBy: uploader, createdAt: minutesAgo(26 * 60) });
    expect(await run({ ...ctx, storage: noStorage })).toEqual({
      summary: { unsentFiles: 0, removedFiles: 0, heldFiles: 0, deletedFiles: 0 },
    });
    expect(await left()).toHaveLength(1);
  });
});
