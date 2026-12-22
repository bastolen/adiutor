/**
 * @file Integration tests for copies and what's deleted for good (decisions
 * 0099 and 0102): deleting a request, an earlier version of a text or an
 * account throws the copies that could hold it away, also one that's being
 * made at that moment, so nothing deleted can still be downloaded.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  companyCopy,
  companyCopyEntry,
  request as requestTable,
  requestTextVersion,
} from '@/db/schema';
import { defined } from '@/lib/defined';

import {
  atTheSameMoment,
  createCompany,
  createUser,
  memberActor,
  storeAttachment,
  storeRequest,
} from '../../../tests/integration/helpers';
import { forgetCompanyCopies, lockCompanyCopies } from '../forget-company-copies';
import { deleteUser } from '../people/user-admin';
import { deleteRequest, deleteRequestTextVersion, editRequestDescription } from '../requests';
import { startCompanyCopy } from './copies';
import makeCompanyCopy from './make';
import {
  ctx,
  db,
  downloaded,
  latestCopy,
  madeCopy,
  readingWith,
  runJobs,
  staffAdmin,
  storage,
} from './test-helpers';

/**
 * Two companies with a request and a finished copy each.
 *
 * @returns The companies, a staff Admin and the first company's request.
 */
async function twoCopies() {
  const company = await createCompany(db);
  const other = await createCompany(db, { slug: 'adiutor-tests-other' });
  const staff = await staffAdmin();
  const client = await memberActor(db, company.id, 'client');
  const request = await storeRequest(db, company.id, { createdBy: client.id });
  await storeAttachment(db, storage, { requestId: request.id });
  await storeRequest(db, other.id);
  return { company, other, staff, client, request };
}

describe('deleting for good', () => {
  it('throws away the company’s copies with a request, and no other company’s', async () => {
    const { company, other, staff, request } = await twoCopies();
    const copy = await madeCopy(staff, company.id);
    await madeCopy(staff, other.id);
    await deleteRequest(ctx, staff, { request: request.id, confirmNumber: String(request.number) });
    expect(await latestCopy(company.id)).toBeUndefined();
    expect(
      await db.select().from(companyCopyEntry).where(eq(companyCopyEntry.copyId, copy.id)),
    ).toEqual([]);
    expect(await latestCopy(other.id)).toMatchObject({ state: 'ready' });
    // A new one can be made at once, without the request.
    const again = await madeCopy(staff, company.id);
    expect(again).toMatchObject({ requests: 0 });
  });

  it('throws them away with an earlier version of a text', async () => {
    const { company, other, staff, client, request } = await twoCopies();
    await editRequestDescription(ctx, client, { request: request.id, text: 'New.', edits: 0 });
    await madeCopy(staff, company.id);
    await madeCopy(staff, other.id);
    const [version] = await db.select({ id: requestTextVersion.id }).from(requestTextVersion);
    await deleteRequestTextVersion(ctx, staff, {
      request: request.id,
      version: defined(version, 'the version').id,
    });
    expect(await latestCopy(company.id)).toBeUndefined();
    expect(await latestCopy(other.id)).toMatchObject({ state: 'ready' });
  });

  it('throws every copy away with an account', async () => {
    const { company, other, staff } = await twoCopies();
    await madeCopy(staff, company.id);
    await madeCopy(staff, other.id);
    const gone = await createUser(db, 'gone@adiutor.test');
    await deleteUser(ctx, staff, gone, 'gone@adiutor.test');
    expect(await db.select().from(companyCopy)).toEqual([]);
  });

  it('stops a copy that’s being made: what was read already is never stored', async () => {
    const { company, staff, request } = await twoCopies();
    await startCompanyCopy(ctx, staff, { company: company.id });
    const { id = '' } = (await latestCopy(company.id)) ?? {};
    // The deletion holds the copy's row when the step, which has read the request, comes to store.
    const { second } = await atTheSameMoment(
      db,
      (tx) => forgetCompanyCopies(tx, company.id),
      () => makeCompanyCopy(ctx, id),
    );
    expect(second).toEqual({ status: 'fulfilled', value: false });
    expect(await db.select().from(companyCopyEntry)).toEqual([]);
    await deleteRequest(ctx, staff, { request: request.id, confirmNumber: String(request.number) });
    await runJobs();
    expect(await latestCopy(company.id)).toBeUndefined();
  });

  it('holds up a new copy until the deletion is done', async () => {
    const { company, staff } = await twoCopies();
    const { second } = await atTheSameMoment(
      db,
      (tx) => forgetCompanyCopies(tx, company.id),
      () => startCompanyCopy(ctx, staff, { company: company.id }),
    );
    expect(second.status).toBe('fulfilled');
  });

  it('takes turns with the deletion of an account, which reaches the requests its person raised', async () => {
    const { staff, client, request } = await twoCopies();
    await editRequestDescription(ctx, client, { request: request.id, text: 'New.', edits: 0 });
    const [version] = await db.select({ id: requestTextVersion.id }).from(requestTextVersion);
    /**
     * Deletes something while an account's deletion holds the copies' lock,
     * which then empties who raised the request, as deleting the account does.
     *
     * @param deletion - The other deletion.
     * @returns How it ended.
     */
    const during = async (deletion: () => Promise<unknown>) => {
      const { second } = await atTheSameMoment(db, lockCompanyCopies, deletion, async (tx) => {
        await tx
          .update(requestTable)
          .set({ createdBy: null })
          .where(eq(requestTable.id, request.id));
      });
      return second.status;
    };
    const { id } = defined(version, 'the version');
    expect(
      await during(() =>
        deleteRequestTextVersion(ctx, staff, { request: request.id, version: id }),
      ),
    ).toBe('fulfilled');
    expect(
      await during(() =>
        deleteRequest(ctx, staff, { request: request.id, confirmNumber: String(request.number) }),
      ),
    ).toBe('fulfilled');
  });

  it('waits for a step that’s storing, then throws away what it stored', async () => {
    const { company, staff, request } = await twoCopies();
    await startCompanyCopy(ctx, staff, { company: company.id });
    const results = await Promise.allSettled([
      runJobs(),
      deleteRequest(ctx, staff, { request: request.id, confirmNumber: String(request.number) }),
    ]);
    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await latestCopy(company.id)).toBeUndefined();
  });

  it('breaks a download off when the copy goes halfway', async () => {
    const { company, staff } = await twoCopies();
    const copy = await madeCopy(staff, company.id);
    const context = readingWith(async (name) => {
      const file = await storage.get(name);
      await db.delete(companyCopy).where(eq(companyCopy.id, copy.id));
      return file;
    });
    await expect(downloaded(staff, company.id, copy.id, { context })).rejects.toThrow();
  });
});
