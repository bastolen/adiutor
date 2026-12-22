/**
 * @file Integration tests for downloading a copy of a company's data
 * (decision 0102): the confirmation, the 7 days and the company are checked
 * each time, other programs can unpack the ZIP, removed files are left out,
 * missing ones are named, a failing storage and a browser that goes away end
 * it, and a large copy comes in parts.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { companyCopy, requestAttachment } from '@/db/schema';
import { defined } from '@/lib/defined';

import {
  actorFor,
  auditEvents,
  createCompany,
  enableTwoFactor,
  fillRateLimitBucket,
  memberActor,
  minutesAgo,
  storeAttachment,
  storeRequest,
} from '../../../tests/integration/helpers';
import { RATE_LIMITS } from '../rate-limit';
import { attachmentKey, StorageError } from '../storage';
import { startCompanyCopy } from './copies';
import openCompanyCopy from './download';
import makeCompanyCopy from './make';
import {
  companyAdmin,
  ctx,
  db,
  downloaded,
  latestCopy,
  madeCopy,
  readingWith,
  storage,
  withStorage,
} from './test-helpers';

/**
 * A company with a request that has files, and a finished copy.
 *
 * @param names - The files' names; each holds its own name.
 * @returns The company, its Admin, the request, the files' IDs and the copy.
 */
async function copyWithFiles(names: readonly string[]) {
  const company = await createCompany(db);
  const admin = await companyAdmin(company.id);
  const request = await storeRequest(db, company.id);
  const ids: string[] = [];
  for (const name of names) {
    // eslint-disable-next-line no-await-in-loop -- In this order.
    const id = await storeAttachment(db, storage, {
      requestId: request.id,
      name,
      bytes: new TextEncoder().encode(name),
    });
    ids.push(id);
  }
  return { company, admin, request, ids, copy: await madeCopy(admin, company.id) };
}

describe('openCompanyCopy', () => {
  it('makes a ZIP other programs unpack, whatever the files are called', async () => {
    const { company, admin, request, copy } = await copyWithFiles([
      '../../evil.sh',
      'plan.pdf',
      'PLAN.pdf',
      'con.txt',
      'Überblick ✓.txt',
    ]);
    const { filename, stream } = await openCompanyCopy(ctx, admin, {
      company: company.id,
      copy: copy.id,
      part: '1',
    });
    expect(filename).toMatch(/^[\w-]+-\d{4}-\d{2}-\d{2}\.zip$/);
    const folder = await mkdtemp(path.join(tmpdir(), 'adiutor-copy-'));
    try {
      const archive = path.join(folder, 'copy.zip');
      await writeFile(archive, stream(new AbortController().signal));
      const unpacked = path.join(folder, 'unpacked');
      await promisify(execFile)('unzip', ['-q', archive, '-d', unpacked]);
      const files = path.join(unpacked, 'requests', `AD-${request.number}`, 'files');
      expect((await readdir(folder)).sort()).toEqual(['copy.zip', 'unpacked']);
      expect(await readdir(files)).toHaveLength(5);
      expect(await readFile(path.join(files, 'PLAN (2).pdf'), 'utf8')).toBe('PLAN.pdf');
    } finally {
      await rm(folder, { recursive: true });
    }
    expect(await auditEvents(db, { action: 'company_copy_downloaded' })).toMatchObject([
      { actorUserId: admin.id, companyId: company.id, details: { part: 1 } },
    ]);
  });

  it('leaves out what was removed since, and names what the storage lost', async () => {
    const { company, admin, request, ids, copy } = await copyWithFiles(['a.txt', 'b.txt', 'c.txt']);
    const [removed = '', lost = ''] = ids;
    await db
      .update(requestAttachment)
      .set({ removedAt: new Date() })
      .where(eq(requestAttachment.id, removed));
    await storage.delete(attachmentKey(lost));
    const files = await downloaded(admin, company.id, copy.id);
    const folder = `requests/AD-${request.number}/files`;
    expect(files.has(`${folder}/a.txt`)).toBe(false);
    expect(files.has(`${folder}/b.txt`)).toBe(false);
    expect(files.get(`${folder}/c.txt`)).toBe('c.txt');
    expect(files.get('left-out.txt')).toBe(`${folder}/b.txt\n`);
  });

  it('reads as whoever downloads it, for a storage that shares its reads out', async () => {
    const { company, admin, ids, copy } = await copyWithFiles(['a.txt']);
    const get = vi.fn((key: string) => storage.get(key));
    await downloaded(admin, company.id, copy.id, { context: readingWith(get) });
    expect(get.mock.calls).toEqual([[attachmentKey(ids[0] ?? ''), admin.id]]);
  });

  it('breaks off when the storage fails, instead of ending a ZIP that misses a file', async () => {
    const { company, admin, copy } = await copyWithFiles(['a.txt']);
    const failing = readingWith(() => Promise.reject(new StorageError('unreachable')));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(downloaded(admin, company.id, copy.id, { context: failing })).rejects.toThrow();
    // What failed, never which file or whose.
    expect(log).toHaveBeenCalledExactlyOnceWith(expect.any(String), 'unreachable');
    log.mockRestore();
    await expect(
      downloaded(admin, company.id, copy.id, {
        context: withStorage(null),
      }),
    ).rejects.toBeInstanceOf(StorageError);
  });

  it('stops reading the storage when the browser goes away', async () => {
    const { company, admin, copy } = await copyWithFiles(['a.txt', 'b.txt']);
    const cancelled = vi.fn();
    const opened = vi.fn();
    const endless = readingWith(() => {
      opened();
      return Promise.resolve({
        size: 1,
        body: new ReadableStream({
          /**
           * Never runs out.
           *
           * @param controller - The stream's controller.
           * @returns Nothing.
           */
          pull: (controller): void => controller.enqueue(new Uint8Array(65_536)),
          cancel: cancelled,
        }),
      });
    });
    const leaving = new AbortController();
    const { stream } = await openCompanyCopy(endless, admin, {
      company: company.id,
      copy: copy.id,
      part: '1',
    });
    const reader = stream(leaving.signal).getReader();
    await vi.waitFor(async () => {
      await reader.read();
      expect(opened).toHaveBeenCalled();
    });
    leaving.abort();
    await vi.waitFor(() => expect(cancelled).toHaveBeenCalled());
    // The second file is never opened.
    expect(opened).toHaveBeenCalledTimes(1);
    await reader.cancel().catch(() => undefined);
  });

  it('comes in parts once it’s large', async () => {
    const company = await createCompany(db);
    const admin = await companyAdmin(company.id);
    const request = await storeRequest(db, company.id);
    for (const name of ['a.bin', 'b.bin']) {
      // eslint-disable-next-line no-await-in-loop -- In this order.
      await storeAttachment(db, storage, {
        requestId: request.id,
        name,
        bytes: new Uint8Array(6_000).fill(65),
      });
    }
    await startCompanyCopy(ctx, admin, { company: company.id });
    const { id = '' } = (await latestCopy(company.id)) ?? {};
    // eslint-disable-next-line no-await-in-loop -- Every step, with a small limit.
    while (await makeCompanyCopy(ctx, id, 10_000)) {
      // The next step.
    }
    expect(await latestCopy(company.id)).toMatchObject({ state: 'ready', parts: 2 });
    const first = await downloaded(admin, company.id, id);
    const second = await downloaded(admin, company.id, id, { part: 2 });
    const folder = `requests/AD-${request.number}`;
    expect(first.has(`${folder}/request.json`)).toBe(true);
    expect(first.has(`${folder}/files/a.bin`)).toBe(true);
    expect([...second.keys()]).toEqual([`${folder}/files/b.bin`]);
    const { filename } = await openCompanyCopy(ctx, admin, {
      company: company.id,
      copy: id,
      part: '2',
    });
    expect(filename).toMatch(/-2-2\.zip$/);
    // Unpacked into one folder, no part's list of lost files replaces another's.
    const nothing = readingWith(() => Promise.resolve(null));
    const lost = await downloaded(admin, company.id, id, { part: 2, context: nothing });
    expect([...lost.keys()]).toEqual(['left-out-2.txt']);
    await expect(downloaded(admin, company.id, id, { part: 3 })).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('checks the confirmation, the 7 days, the company and the address each time', async () => {
    const { company, admin, copy } = await copyWithFiles([]);
    const other = await createCompany(db, { slug: 'adiutor-tests-other' });
    const outsider = await companyAdmin(other.id);
    /**
     * Opens the copy, with something else in the address.
     *
     * @param input - What differs.
     * @param actor - Who opens it.
     * @returns The download.
     */
    const open = (input: Partial<Parameters<typeof openCompanyCopy>[2]>, actor = admin) =>
      openCompanyCopy(ctx, actor, { company: company.id, copy: copy.id, part: '1', ...input });

    await expect(open({}, outsider)).rejects.toMatchObject({ code: 'not_found' });
    // Their own company, with the other's copy.
    await expect(open({ company: other.id }, outsider)).rejects.toMatchObject({
      code: 'not_found',
    });
    for (const input of [{ part: '0' }, { part: '1.5' }, { part: 'x' }, { copy: 'x' }]) {
      // eslint-disable-next-line no-await-in-loop -- Each address.
      await expect(open(input)).rejects.toMatchObject({ code: 'not_found' });
    }
    const { id } = await memberActor(db, company.id, 'admin');
    await enableTwoFactor(db, id);
    await expect(
      open({}, await actorFor(db, id, { confirmedAt: minutesAgo(16) })),
    ).rejects.toMatchObject({ code: 'confirmation_required' });

    await fillRateLimitBucket(
      db,
      `company-copy-download:user:${admin.id}`,
      RATE_LIMITS.companyCopyDownloadsPerUser.limit,
    );
    await expect(open({})).rejects.toMatchObject({ code: 'rate_limited' });

    const second = await companyAdmin(company.id);
    await db.update(companyCopy).set({ endsAt: sql`now() - interval '1 second'` });
    await expect(open({}, second)).rejects.toMatchObject({ code: 'not_found' });
    await db.update(companyCopy).set({ state: 'failed', endsAt: sql`now() + interval '1 day'` });
    await expect(open({}, second)).rejects.toMatchObject({ code: 'not_found' });
    expect(await auditEvents(db, { action: 'company_copy_downloaded' })).toEqual([]);
    expect(defined(await latestCopy(company.id), 'the copy').id).toBe(copy.id);
  });
});
