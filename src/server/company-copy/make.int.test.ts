/**
 * @file Integration tests for what a copy of a company's data holds
 * (decision 0102): everything the company sees, nothing only the staff see
 * or another company has, whoever asked for it, also while the company is
 * deactivated; and for the job that makes it: a step that runs twice, one
 * that fails for good, and a copy that's stuck.
 */
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  company as companyTable,
  companyCopy,
  companyCopyEntry,
  queuedJob,
  requestEntry,
  requestLink,
  requestTime,
  user,
} from '@/db/schema';
import { appUrl } from '@/lib/env';

import {
  addMember,
  createCompany,
  memberActor,
  saveSettings,
  sendQueuedEmails,
  staffActor,
  storeAttachment,
  storeBundle,
  storeField,
  storeRequest,
  storeRequestTags,
  storeTag,
  storeTime,
} from '../../../tests/integration/helpers';
import { getCompanyAccess } from '../access';
import {
  addNote,
  changeRequestFields,
  editRequestDescription,
  getRequest,
  replyToRequest,
} from '../requests';
import { startCompanyCopy } from './copies';
import makeCompanyCopy, { tidyCompanyCopies } from './make';
import copyReader from './reader';
import {
  companyAdmin,
  confirmed,
  ctx,
  db,
  downloaded,
  latestCopy,
  madeCopy,
  runJobs,
  sent,
  staffAdmin,
  storage,
} from './test-helpers';

/** What nobody at the company may find in its copy, wherever it's written. */
const SECRET = 'swordfish';

/**
 * Stores a company with a request that has a secret in every place only the
 * staff see, and something the company sees in every place it does.
 *
 * @returns The company, its Client, the staff member and the request.
 */
async function busyCompany() {
  await saveSettings(db, { 'hours.enabled': true });
  const company = await createCompany(db);
  const other = await createCompany(db, { slug: 'adiutor-tests-other' });
  const client = await memberActor(db, company.id, 'client');
  const staff = await staffActor(db, 'platform_admin');
  const request = await storeRequest(db, company.id, {
    title: 'The scanner jams',
    description: `First draft, ${SECRET}.`,
    priority: 'high',
    createdBy: client.id,
  });
  await editRequestDescription(ctx, client, {
    request: request.id,
    text: 'It jams on **page two**.',
    edits: 0,
  });
  await replyToRequest(ctx, staff, { request: request.id, body: 'Which tray do you use?' });
  await replyToRequest(ctx, client, { request: request.id, body: 'The lower tray.' });
  // Saved before links to the staff's pages were kept out of texts.
  await db.insert(requestEntry).values({
    requestId: request.id,
    kind: 'comment',
    authorSide: 'staff',
    body: `Ask [Sam](${appUrl}/admin/users/${SECRET}).`,
  });
  await addNote(ctx, staff, { request: request.id, body: `Their contract is ${SECRET}.` });

  const tag = await storeTag(db, { key: SECRET, name: SECRET });
  await storeRequestTags(db, request.id, [tag.id]);
  const internal = await storeRequest(db, null, { title: `Internal ${SECRET}` });
  const [requestId = '', otherRequestId = ''] = [request.id, internal.id].sort();
  await db.insert(requestLink).values({ requestId, otherRequestId });
  await storeField(db, { key: 'order_number', name: 'Order number' });
  await storeField(db, { key: 'machine', name: `Machine ${SECRET}`, filledBy: 'staff' });
  await changeRequestFields(ctx, staff, {
    request: request.id,
    values: { order_number: { was: null, to: 'PO-7' }, machine: { was: null, to: SECRET } },
  });

  await storeBundle(db, company.id, { reference: 'Contract 7', note: SECRET });
  await storeTime(db, request.id, staff.id, { description: 'Cleaned the rollers.' });
  await storeTime(db, request.id, staff.id, { counts: false, description: `Hidden ${SECRET}` });
  await storeAttachment(db, storage, {
    requestId: request.id,
    uploadedBy: client.id,
    name: 'jam.txt',
    bytes: new TextEncoder().encode('Error 13'),
  });
  await storeRequest(db, other.id, { title: `Other ${SECRET}` });
  return { company, other, client, staff, request };
}

describe('a copy of a company’s data', () => {
  it('holds what the company sees and nothing only the staff see', async () => {
    const { company, client, staff, request } = await busyCompany();
    const admin = await companyAdmin(company.id);
    const copy = await madeCopy(admin, company.id);
    expect(copy).toMatchObject({ state: 'ready', requests: 1, parts: 1 });

    const files = await downloaded(admin, company.id, copy.id);
    const folder = `requests/AD-${request.number}`;
    expect([...files.keys()].sort()).toEqual([
      'about.json',
      'hours.json',
      'people.csv',
      'people.json',
      'requests.csv',
      `${folder}/files/jam.txt`,
      `${folder}/request.json`,
      'time.csv',
    ]);
    // Nowhere, in no spelling: not its text, and not a name of a file.
    const everything = [...files].flat().join('\n');
    expect(everything.toLowerCase()).not.toContain(SECRET);
    expect(everything).not.toContain('"high"');
    expect(everything).not.toContain(staff.email);
    expect(everything).not.toContain(staff.id);

    const json = JSON.parse(files.get(`${folder}/request.json`) ?? '');
    expect(json).toMatchObject({
      reference: `AD-${request.number}`,
      title: 'The scanner jams',
      description: 'It jams on **page two**.',
      raisedBy: { name: client.name, side: 'company' },
      fields: { order_number: 'PO-7' },
      files: [{ name: 'jam.txt', size: 8, path: 'files/jam.txt' }],
      time: { countedMinutes: 60, entries: [{ description: 'Cleaned the rollers.' }] },
    });
    expect(json).not.toHaveProperty('priority');
    expect(json).not.toHaveProperty('tags');
    expect(json).not.toHaveProperty('links');
    expect(
      json.entries.map((entry: { text: string | null }) => entry.text).filter(Boolean),
    ).toEqual(['Which tray do you use?', 'The lower tray.', 'Ask Sam.']);
    expect(files.get(`${folder}/files/jam.txt`)).toBe('Error 13');
    expect(JSON.parse(files.get('people.json') ?? '')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ email: client.email, role: 'client' }),
        expect.objectContaining({ email: admin.email, role: 'admin' }),
      ]),
    );
    expect(JSON.parse(files.get('hours.json') ?? '')).toMatchObject({
      bundles: [{ reference: 'Contract 7' }],
      time: [{ description: 'Cleaned the rollers.', minutes: 60 }],
    });
    expect(files.get('requests.csv')).toContain('"The scanner jams"');
  });

  it('is the same whoever asks: an Admin of two companies, or a staff Admin', async () => {
    const { company, other } = await busyCompany();
    const plain = await companyAdmin(company.id);
    const both = await memberActor(db, company.id, 'admin');
    await addMember(db, other.id, both.id, 'admin');
    const copies: Map<string, string>[] = [];
    for (const actor of [plain, await confirmed(both.id), await staffAdmin()]) {
      // eslint-disable-next-line no-await-in-loop -- A company makes one copy at a time.
      const copy = await madeCopy(actor, company.id);
      // eslint-disable-next-line no-await-in-loop -- See above.
      copies.push(await downloaded(actor, company.id, copy.id));
    }
    const [first, ...rest] = copies.map((files) => {
      // When it was made is the only difference.
      files.delete('about.json');
      return [...files].sort();
    });
    expect(rest).toEqual([first, first]);
  });

  it('reads every request, and every entry of a long conversation, a step at a time', async () => {
    const company = await createCompany(db);
    const admin = await companyAdmin(company.id);
    const long = await storeRequest(db, company.id, { title: 'A long one' });
    await db.execute(sql`
      insert into request_entry (request_id, kind, author_side, body)
      select ${long.id}, 'comment', 'company', 'Reply ' || n from generate_series(1, 450) n`);
    for (let index = 0; index < 51; index += 1) {
      // eslint-disable-next-line no-await-in-loop -- Each takes the next number.
      await storeRequest(db, company.id, { title: `Request ${index}` });
    }
    const copy = await madeCopy(admin, company.id);
    expect(copy).toMatchObject({ state: 'ready', requests: 52 });
    const files = await downloaded(admin, company.id, copy.id);
    const texts = JSON.parse(
      files.get(`requests/AD-${long.number}/request.json`) ?? '',
    ).entries.map((entry: { text: string }) => entry.text);
    expect(new Set(texts).size).toBe(450);
    // One heading and a row per request, although three steps wrote it.
    const lines = (files.get('requests.csv') ?? '').trimEnd().split('\r\n');
    expect(lines).toHaveLength(53);
    expect(lines.filter((line) => line.includes('Raised by'))).toHaveLength(1);
  });

  it('can be made of a deactivated company, which stays closed to its own people', async () => {
    const { company, client } = await busyCompany();
    const admin = await companyAdmin(company.id);
    const staff = await staffAdmin();
    await db
      .update(companyTable)
      .set({ deactivatedAt: new Date() })
      .where(eq(companyTable.id, company.id));
    const copy = await madeCopy(staff, company.id);
    expect(copy).toMatchObject({ state: 'ready', requests: 1 });
    const files = await downloaded(staff, company.id, copy.id);
    expect([...files.values()].join('\n').toLowerCase()).not.toContain(SECRET);
    await expect(startCompanyCopy(ctx, admin, { company: company.id })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(getCompanyAccess(db, client, company.id)).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('leaves the hours out while logging time is off, and has its lists without a request', async () => {
    const company = await createCompany(db);
    const admin = await companyAdmin(company.id);
    const copy = await madeCopy(admin, company.id);
    const files = await downloaded(admin, company.id, copy.id);
    expect([...files.keys()].sort()).toEqual([
      'about.json',
      'people.csv',
      'people.json',
      'requests.csv',
    ]);
    expect(files.get('requests.csv')).toContain('"Number","Title"');
  });

  it('keeps time whose request was deleted, without its title', async () => {
    const { company, staff, request } = await busyCompany();
    await db
      .update(requestTime)
      .set({ requestId: null, deletedFrom: 'company', companyId: company.id, description: '' })
      .where(eq(requestTime.requestId, request.id));
    const admin = await companyAdmin(company.id);
    const copy = await madeCopy(admin, company.id);
    const files = await downloaded(admin, company.id, copy.id);
    expect(files.get('time.csv')).toContain('"A deleted request"');
    expect(files.get('time.csv')).toContain(`"${staff.name}"`);
  });
});

describe('the copy’s reader', () => {
  it('reads its own company only, and can change nothing', async () => {
    const { company, other, request } = await busyCompany();
    const reader = copyReader(company.id);
    await expect(getRequest(ctx, reader, request.id)).resolves.toMatchObject({ priority: null });
    await expect(getCompanyAccess(db, reader, other.id)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(
      replyToRequest(ctx, reader, { request: request.id, body: 'From nobody.' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('the company-copy job', () => {
  it('stores nothing twice when a step runs again', async () => {
    const { company } = await busyCompany();
    await startCompanyCopy(ctx, await companyAdmin(company.id), { company: company.id });
    const { id = '' } = (await latestCopy(company.id)) ?? {};
    // Two runs of the same step at once: only one of them stores.
    const results = await Promise.all([makeCompanyCopy(ctx, id), makeCompanyCopy(ctx, id)]);
    expect(results.filter(Boolean).length).toBeGreaterThan(0);
    await runJobs();
    const paths = await db
      .select({ path: companyCopyEntry.path })
      .from(companyCopyEntry)
      .where(eq(companyCopyEntry.copyId, id));
    expect(new Set(paths.map(({ path }) => path)).size).toBe(paths.length);
    expect(await latestCopy(company.id)).toMatchObject({ state: 'ready', requests: 1 });
    // Once it's ready, a step does nothing.
    await expect(makeCompanyCopy(ctx, id)).resolves.toBe(false);
  });

  it('gives the copy up after its last attempt, and says so by email', async () => {
    const { company } = await busyCompany();
    const admin = await companyAdmin(company.id);
    await startCompanyCopy(ctx, admin, { company: company.id });
    const { id = '' } = (await latestCopy(company.id)) ?? {};
    const failing = {
      ...ctx,
      /** What every step reads first. */
      get baseUrl(): string {
        throw new Error('No address.');
      },
    };
    await sendQueuedEmails(failing);
    // Tried again later, as any job.
    expect(await latestCopy(company.id)).toMatchObject({ state: 'making' });
    await db.update(queuedJob).set({ attempts: 4, runAt: sql`now()` });
    await sendQueuedEmails(failing);
    expect(await latestCopy(company.id)).toMatchObject({ state: 'failed', id });
    // The email failed in the same tick, for the same reason: tried again once it's over.
    await db.update(queuedJob).set({ runAt: sql`now()` });
    await runJobs();
    expect(sent.map(({ to, subject }) => ({ to, subject }))).toContainEqual({
      to: admin.email,
      subject: expect.stringContaining('couldn’t be made'),
    });
  });

  it('is in one language, the one whoever asked had then', async () => {
    const company = await createCompany(db);
    const admin = await companyAdmin(company.id);
    await db.update(user).set({ locale: 'nl-NL' }).where(eq(user.id, admin.id));
    for (let index = 0; index < 26; index += 1) {
      // eslint-disable-next-line no-await-in-loop -- Each takes the next number.
      await storeRequest(db, company.id);
    }
    await startCompanyCopy(ctx, admin, { company: company.id });
    const { id = '' } = (await latestCopy(company.id)) ?? {};
    await makeCompanyCopy(ctx, id);
    await db.update(user).set({ locale: 'en-US' }).where(eq(user.id, admin.id));
    await runJobs();
    const files = await downloaded(admin, company.id, id);
    const lines = (files.get('requests.csv') ?? '').trim().split('\r\n');
    expect(lines).toHaveLength(27);
    expect(lines.filter((line) => !line.includes(';'))).toEqual([]);
  });

  it('gives up a copy whose last step was stopped halfway, and leaves one that’s being made', async () => {
    const company = await createCompany(db);
    const other = await createCompany(db, { slug: 'adiutor-tests-other' });
    const admin = await companyAdmin(company.id);
    await startCompanyCopy(ctx, admin, { company: company.id });
    // A run the platform stops never throws; the queue fails its job without running it again.
    await db.update(queuedJob).set({ status: 'failed' });
    await startCompanyCopy(ctx, await companyAdmin(other.id), { company: other.id });
    await expect(tidyCompanyCopies(ctx)).resolves.toEqual({ companyCopies: 0, stuckCopies: 1 });
    expect(await latestCopy(company.id)).toMatchObject({ state: 'failed' });
    expect(await latestCopy(other.id)).toMatchObject({ state: 'making' });
    // While its step runs it isn't stuck either.
    await db.update(queuedJob).set({ status: 'running' }).where(eq(queuedJob.status, 'queued'));
    await expect(tidyCompanyCopies(ctx)).resolves.toEqual({ companyCopies: 0, stuckCopies: 0 });
    await startCompanyCopy(ctx, admin, { company: company.id });
  });

  it('gives up what’s stuck for a day, and deletes what’s over', async () => {
    const stuck = await createCompany(db);
    const done = await createCompany(db, { slug: 'adiutor-tests-done' });
    await startCompanyCopy(ctx, await companyAdmin(stuck.id), { company: stuck.id });
    await db.update(companyCopy).set({ createdAt: sql`now() - interval '25 hours'` });
    await expect(tidyCompanyCopies(ctx)).resolves.toEqual({ companyCopies: 0, stuckCopies: 1 });
    expect(await latestCopy(stuck.id)).toMatchObject({ state: 'failed' });
    const over = await madeCopy(await companyAdmin(done.id), done.id);
    await db
      .update(companyCopy)
      .set({ endsAt: sql`now() - interval '1 minute'` })
      .where(eq(companyCopy.id, over.id));
    await expect(tidyCompanyCopies(ctx)).resolves.toEqual({ companyCopies: 1, stuckCopies: 0 });
    expect(await latestCopy(done.id)).toBeUndefined();
  });
});
