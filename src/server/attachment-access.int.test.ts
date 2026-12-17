/**
 * @file Integration tests for who may upload a file to attach
 * (`uploadAttachment`): whoever may write requests somewhere, the staff who
 * work on them included, also for their internal requests alone. Who may
 * upload for a project's tasks is tested with the tasks
 * (`tasks/attachments.int.test.ts`), what the upload checks and stores with
 * the attachments (`attachments/upload.int.test.ts`).
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { company as companyTable } from '@/db/schema';

import {
  createCompany,
  createStaffSettings,
  memberActor,
  saveSettings,
  setupTestContext,
  staffActor,
} from '../../tests/integration/helpers';
import type { Actor } from './actor';
import { uploadAttachment } from './attachment-access';
import type { ServiceContext } from './context';
import { ServiceError } from './errors';

const { ctx, db } = setupTestContext();

/** A PNG's signature and a little more, as a screenshot starts. */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

/** Someone at a company who may raise requests. */
let client: Actor;

beforeEach(async () => {
  await createStaffSettings(db);
  await saveSettings(db, { 'attachments.enabled': true });
  const company = await createCompany(db);
  client = await memberActor(db, company.id, 'client');
});

/**
 * Uploads a file as the route does: announced with its size, then read.
 *
 * @param context - Service context.
 * @param actor - Who uploads it.
 * @param name - Its name.
 * @param bytes - Its bytes.
 * @returns The uploaded file.
 */
function upload(
  context: ServiceContext,
  actor: Actor,
  name: string,
  bytes: Uint8Array<ArrayBuffer>,
) {
  return uploadAttachment(context, actor, {
    name,
    size: bytes.byteLength,
    /**
     * Reads the file's bytes.
     *
     * @returns The bytes.
     */
    read: async () => bytes,
  });
}

/**
 * The service error a call fails with.
 *
 * @param work - The call.
 * @returns The error.
 */
async function refusal(work: () => Promise<unknown>): Promise<ServiceError> {
  const error = await work().then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof ServiceError)) {
    throw new Error(`Expected a service error, got ${String(error)}.`);
  }
  return error;
}

describe('uploadAttachment', () => {
  it('is for whoever may write requests somewhere, staff who work on them included', async () => {
    const company = await createCompany(db, { name: 'Adiutor Tests B' });
    const watcher = await memberActor(db, company.id, 'watcher');
    const finance = await staffActor(db, 'finance');
    const support = await staffActor(db, 'support');
    const refusals = await Promise.all(
      [watcher, finance].map((actor) => refusal(() => upload(ctx, actor, 'a.png', PNG))),
    );
    expect(refusals.map((error) => error.code)).toEqual(['forbidden', 'forbidden']);
    await expect(upload(ctx, support, 'a.png', PNG)).resolves.toMatchObject({
      name: 'a.png',
    });
  });

  it('lets the staff upload for their internal requests without a company to raise one in', async () => {
    // No company the staff could raise a request in, only their internal requests.
    await db.update(companyTable).set({ deactivatedAt: new Date() });
    const support = await staffActor(db, 'support');
    await expect(upload(ctx, support, 'a.png', PNG)).resolves.toBeTruthy();
    expect((await refusal(() => upload(ctx, client, 'a.png', PNG))).code).toBe('forbidden');
  });
});
