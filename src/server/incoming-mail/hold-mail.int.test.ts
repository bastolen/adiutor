/**
 * @file Integration tests for holding a mail to the plain support address
 * until its person confirms it (decision 0075): who may raise by email,
 * what's kept of the mail and its files, a mail held as a reply to the
 * request its subject names, and what's set aside without a word.
 */
import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  company,
  heldMail,
  heldMailFile,
  incomingMail,
  queuedJob,
  request,
  requestAttachment,
  requestEntry,
  user,
} from '@/db/schema';
import { literalMarkdown } from '@/lib/incoming-mail';
import { REQUEST_TEXT_MAX_LENGTH } from '@/lib/input-rules';

import {
  addMember,
  createCompany,
  createUser,
  rateLimitHits,
  saveSettings,
  setUpIncomingMail,
  setupTestContext,
  staffActor,
  storeRequest,
  TEST_REPLY_ADDRESS,
} from '../../../tests/integration/helpers';
import { DAILY_UPLOAD_BYTES } from '../attachments';
import { forgetSecondStepSkips } from '../auth/second-step-skips';
import { RATE_LIMITS } from '../rate-limit';
import { heldFileKey } from '../storage';
import takeMail, { needsWholeMail } from './take-mail';
import { plainMail, PNG } from './test-helpers';

const { ctx, db, storage } = setupTestContext();

let casey: { id: string; email: string };
let companyId: string;

beforeEach(async () => {
  await setUpIncomingMail(db);
  await saveSettings(db, { 'attachments.enabled': true });
  companyId = (await createCompany(db)).id;
  const email = `casey-${randomUUID().slice(0, 8)}@adiutor.test`;
  casey = { id: await createUser(db, email), email };
  await addMember(db, companyId, casey.id, 'client');
});

// A test that fails before it restores the storage it spied on mustn't leave the spy to the next.
afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * Takes a mail.
 *
 * @param source - The mail.
 * @param complete - Whether all of it was read.
 * @returns What became of it.
 */
function take(source: Buffer, complete = true) {
  return takeMail(ctx, { source, complete }, TEST_REPLY_ADDRESS);
}

/**
 * The held mails.
 *
 * @returns What each holds.
 */
function heldMails() {
  return db
    .select({
      id: heldMail.id,
      userId: heldMail.userId,
      kind: heldMail.kind,
      requestId: heldMail.requestId,
      title: heldMail.title,
      body: heldMail.body,
      problem: heldMail.problem,
      leftOut: heldMail.leftOut,
      tokenHash: heldMail.tokenHash,
      usedAt: heldMail.usedAt,
      days: heldMail.expiresAt,
    })
    .from(heldMail);
}

/**
 * The `held-mail` jobs queued.
 *
 * @returns Their payloads.
 */
async function heldMailJobs() {
  const rows = await db
    .select({ payload: queuedJob.payload })
    .from(queuedJob)
    .where(eq(queuedJob.kind, 'held-mail'));
  return rows.map(({ payload }) => payload);
}

/**
 * The requests of the company.
 *
 * @returns Their IDs.
 */
function requestsOfCompany() {
  return db.select({ id: request.id }).from(request).where(eq(request.companyId, companyId));
}

describe('holdMail', () => {
  it('holds a mail from someone at a company, raises nothing, and asks them by email', async () => {
    await expect(
      take(plainMail({ from: casey.email.toUpperCase(), text: 'It *jams*.\n<b>Help</b>' })),
    ).resolves.toBe('held');

    const [held] = await heldMails();
    expect(held).toMatchObject({
      userId: casey.id,
      kind: 'request',
      requestId: null,
      title: 'The printer jams',
      // As it was written: nothing in it becomes formatting or HTML.
      body: literalMarkdown('It *jams*.\n<b>Help</b>'),
      problem: null,
      leftOut: null,
      // Made when its email is sent.
      tokenHash: null,
      usedAt: null,
    });
    const days = ((held?.days.getTime() ?? 0) - Date.now()) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);
    expect(await heldMailJobs()).toEqual([{ heldMailId: held?.id }]);
    expect(await db.select({ outcome: incomingMail.outcome }).from(incomingMail)).toEqual([
      { outcome: 'held' },
    ]);
    expect(await requestsOfCompany()).toEqual([]);
  });

  it('holds a mail whose subject names a request its person may reply to as a reply to it, adding nothing yet', async () => {
    const named = await storeRequest(db, companyId);

    await expect(
      take(
        plainMail({
          from: casey.email,
          subject: `Re: ad-${named.number} still jams`,
          text: 'It jams again.',
        }),
      ),
    ).resolves.toBe('held');

    const [held] = await heldMails();
    expect(held).toMatchObject({
      userId: casey.id,
      kind: 'reply',
      requestId: named.id,
      body: literalMarkdown('It jams again.'),
      problem: null,
    });
    expect(await heldMailJobs()).toEqual([{ heldMailId: held?.id }]);
    expect(
      await db
        .select({ id: requestEntry.id })
        .from(requestEntry)
        .where(eq(requestEntry.requestId, named.id)),
    ).toEqual([]);
  });

  it('holds a mail naming a request its person can’t reply to as a new request, with its subject as the title', async () => {
    const elsewhere = await storeRequest(db, (await createCompany(db)).id);
    const internal = await storeRequest(db, null);
    const watched = (await createCompany(db)).id;
    await addMember(db, watched, casey.id, 'watcher');
    const onlyWatched = await storeRequest(db, watched);
    const closed = (await createCompany(db)).id;
    await addMember(db, closed, casey.id, 'client');
    await db.update(company).set({ deactivatedAt: new Date() }).where(eq(company.id, closed));
    const inClosed = await storeRequest(db, closed);
    const ours = await storeRequest(db, companyId);
    const subjects = [
      `Re: AD-${elsewhere.number} printer`,
      `Re: AD-${internal.number} printer`,
      `Re: AD-${onlyWatched.number} printer`,
      `Re: AD-${inClosed.number} printer`,
      'Re: AD-987654321 printer',
      `Re: OLD-${ours.number} printer`,
    ];

    for (const subject of subjects) {
      // One after another, each its own mail.
      // eslint-disable-next-line no-await-in-loop -- See above.
      await expect(take(plainMail({ from: casey.email, subject }))).resolves.toBe('held');
    }

    const held = await heldMails();
    expect(held.map(({ kind, requestId, title }) => ({ kind, requestId, title }))).toEqual(
      expect.arrayContaining(
        subjects.map((title) => ({ kind: 'request', requestId: null, title })),
      ),
    );
    expect(held).toHaveLength(subjects.length);
  });

  it('takes the title from the text’s first line without a subject, cut to a title’s length', async () => {
    await take(
      plainMail({ from: casey.email, subject: null, text: '\n  Toner low \n\nOrder more.' }),
    );
    await take(plainMail({ from: casey.email, subject: `${'x'.repeat(149)}😀` }));

    expect((await heldMails()).map(({ title }) => title).sort()).toEqual(
      ['Toner low', 'x'.repeat(149)].sort(),
    );
  });

  it('keeps its files apart until it’s confirmed, never as uploads, and leaves out what can’t be one', async () => {
    const put = vi.spyOn(storage, 'put');
    await take(
      plainMail({
        from: casey.email,
        files: [
          { name: 'jam.png', type: 'image/png', content: PNG },
          { name: 'setup.exe', type: 'application/octet-stream', content: PNG },
          { name: 'empty.txt', type: 'text/plain', content: new Uint8Array() },
        ],
      }),
    );

    const [held] = await heldMails();
    expect(held?.leftOut).toEqual({
      files: [
        { name: 'setup.exe', reason: 'type' },
        { name: 'empty.txt', reason: 'empty' },
      ],
      more: 0,
    });
    const files = await db
      .select({ id: heldMailFile.id, name: heldMailFile.name, size: heldMailFile.size })
      .from(heldMailFile)
      .where(eq(heldMailFile.heldMailId, held?.id ?? ''));
    expect(files).toEqual([{ id: expect.any(String), name: 'jam.png', size: PNG.byteLength }]);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith(
      heldFileKey(files[0]?.id ?? ''),
      expect.any(Uint8Array),
      'image/png',
    );
    // A faked mail costs its person none of their uploads.
    expect(await db.select().from(requestAttachment)).toEqual([]);
    expect(await rateLimitHits(db, `attachment-upload:user:${casey.id}`)).toBeNull();
  });

  it('keeps no more bytes of files for one person a day than they may upload', async () => {
    const [earlier] = await db
      .insert(heldMail)
      .values({
        userId: casey.id,
        kind: 'request',
        title: 'Earlier',
        body: 'Earlier',
        expiresAt: new Date(Date.now() + 60_000),
      })
      .returning({ id: heldMail.id });
    await db.insert(heldMailFile).values({
      heldMailId: earlier?.id ?? '',
      name: 'big.zip',
      size: DAILY_UPLOAD_BYTES - PNG.byteLength - 1,
      position: 0,
    });

    await take(
      plainMail({
        from: casey.email,
        subject: 'Later',
        files: [
          { name: 'first.png', type: 'image/png', content: PNG },
          { name: 'second.png', type: 'image/png', content: PNG },
        ],
      }),
    );

    const [later] = await db
      .select({ id: heldMail.id, leftOut: heldMail.leftOut })
      .from(heldMail)
      .where(eq(heldMail.title, 'Later'));
    expect(later?.leftOut).toEqual({ files: [{ name: 'second.png', reason: 'limit' }], more: 0 });
    expect(
      await db
        .select({ name: heldMailFile.name })
        .from(heldMailFile)
        .where(eq(heldMailFile.heldMailId, later?.id ?? '')),
    ).toEqual([{ name: 'first.png' }]);
  });

  it('keeps no files while attaching is off, and says so', async () => {
    await saveSettings(db, { 'attachments.enabled': false });
    await take(
      plainMail({
        from: casey.email,
        files: [{ name: 'jam.png', type: 'image/png', content: PNG }],
      }),
    );

    const [held] = await heldMails();
    expect(held?.leftOut).toEqual({ files: [{ name: 'jam.png', reason: 'off' }], more: 0 });
    expect(await db.select().from(heldMailFile)).toEqual([]);
  });

  it.each<[string, () => Buffer, boolean, string]>([
    ['without text', () => plainMail({ from: casey.email, text: '' }), true, 'empty'],
    ['over 25 MB', () => plainMail({ from: casey.email }), false, 'tooBig'],
    [
      'with text longer than a request’s',
      () => plainMail({ from: casey.email, text: 'a'.repeat(REQUEST_TEXT_MAX_LENGTH + 1) }),
      true,
      'tooLong',
    ],
    [
      'holding the sign-in link of an email',
      () =>
        plainMail({
          from: casey.email,
          text: `See ${ctx.baseUrl}/api/auth/request-link/sign-in?token=0123 · Adiutor Tests`,
        }),
      true,
      'holdsEmail',
    ],
  ])(
    'holds a mail %s with why it can’t be raised, and none of its files',
    async (_case, mail, complete, problem) => {
      await expect(take(mail(), complete)).resolves.toBe('held');

      const [held] = await heldMails();
      expect(held).toMatchObject({ problem, body: null, leftOut: null });
      expect(await db.select().from(heldMailFile)).toEqual([]);
    },
  );

  it('holds a mail once, however often it’s read', async () => {
    const mail = plainMail({ from: casey.email, messageId: '<once@mail.adiutor.test>' });

    await expect(take(mail)).resolves.toBe('held');
    await expect(take(mail)).resolves.toBe('ignored');

    expect(await heldMails()).toHaveLength(1);
    expect(await heldMailJobs()).toHaveLength(1);
  });

  it('holds no more than ten mails for one person an hour, and sets the rest aside without a word', async () => {
    for (let index = 0; index < 12; index += 1) {
      // One after another, as the job takes them.
      // eslint-disable-next-line no-await-in-loop -- See above.
      await take(plainMail({ from: casey.email }));
    }

    expect(await heldMails()).toHaveLength(RATE_LIMITS.heldMailsPerUser.limit);
    expect(await heldMailJobs()).toHaveLength(RATE_LIMITS.heldMailsPerUser.limit);
  });

  it.each<[string, () => Promise<string>]>([
    ['someone without an account', () => Promise.resolve('someone@adiutor.test')],
    [
      'a deactivated account',
      async () => {
        await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, casey.id));
        return casey.email;
      },
    ],
    ['a staff member', async () => (await staffActor(db, 'support')).email],
    [
      'a Watcher',
      async () => {
        const email = `watcher-${randomUUID().slice(0, 8)}@adiutor.test`;
        await addMember(db, companyId, await createUser(db, email), 'watcher');
        return email;
      },
    ],
    [
      'someone whose company is deactivated',
      async () => {
        await db
          .update(company)
          .set({ deactivatedAt: new Date() })
          .where(eq(company.id, companyId));
        return casey.email;
      },
    ],
  ])('sets aside a mail from %s without a word', async (_case, sender) => {
    const from = await sender();

    await expect(take(plainMail({ from }))).resolves.toBe('ignored');

    expect(await heldMails()).toEqual([]);
    expect(await heldMailJobs()).toEqual([]);
    expect(await db.select().from(incomingMail)).toEqual([]);
  });

  it('sets aside an automatic mail, and one from two senders, without a word', async () => {
    await expect(
      take(plainMail({ from: casey.email, headers: ['Auto-Submitted: auto-replied'] })),
    ).resolves.toBe('ignored');
    await expect(take(plainMail({ from: `${casey.email}, someone@adiutor.test` }))).resolves.toBe(
      'ignored',
    );

    expect(await heldMails()).toEqual([]);
  });

  it('downloads whole only the mails to the plain address that someone may raise', async () => {
    /**
     * The start of a mail, as the job reads it first.
     *
     * @param from - Its sender's address.
     * @returns The mail's start.
     */
    const head = (from: string) => ({ source: plainMail({ from }), complete: false });

    await expect(needsWholeMail(ctx, head(casey.email), TEST_REPLY_ADDRESS)).resolves.toBe(true);
    await expect(needsWholeMail(ctx, head('spam@adiutor.test'), TEST_REPLY_ADDRESS)).resolves.toBe(
      false,
    );
  });

  it('holds nothing when a file can’t be kept, deletes those kept so far, and holds it when tried again', async () => {
    const files = [
      { name: 'one.png', type: 'image/png', content: PNG },
      { name: 'two.png', type: 'image/png', content: PNG },
    ];
    const mail = plainMail({ from: casey.email, files });
    const put = storage.put.bind(storage);
    const keys: string[] = [];
    const failing = vi.spyOn(storage, 'put').mockImplementation(async (key, bytes, type) => {
      if (keys.length === 1) {
        throw new Error('The storage is down.');
      }
      keys.push(key);
      return put(key, bytes, type);
    });

    await expect(take(mail)).rejects.toThrow('The storage is down.');

    expect(await heldMails()).toEqual([]);
    expect(await db.select().from(incomingMail)).toEqual([]);
    expect(await storage.get(keys[0] ?? '')).toBeNull();
    failing.mockRestore();

    await expect(take(mail)).resolves.toBe('held');
    expect(await db.select().from(heldMailFile)).toHaveLength(2);
    const [held] = await db.select({ heldAt: heldMail.heldAt }).from(heldMail);
    expect(held?.heldAt).toBeInstanceOf(Date);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['its link ends', () => forgetSecondStepSkips(db, casey.id)],
    ['it’s deleted', () => db.delete(heldMail)],
  ])(
    'holds a mail afresh on the next run when %s while its files are written',
    async (_case, change) => {
      const mail = plainMail({
        from: casey.email,
        files: [{ name: 'one.png', type: 'image/png', content: PNG }],
      });
      const put = storage.put.bind(storage);
      const keys: string[] = [];
      const writing = vi.spyOn(storage, 'put').mockImplementation(async (key, bytes, type) => {
        await change();
        keys.push(key);
        return put(key, bytes, type);
      });

      await expect(take(mail)).rejects.toThrow('A held mail ended while its files were written.');
      writing.mockRestore();

      expect(await heldMails()).toEqual([]);
      expect(await db.select().from(incomingMail)).toEqual([]);
      expect(await heldMailJobs()).toEqual([]);
      expect(await db.select().from(heldMailFile)).toEqual([]);
      expect(await storage.get(keys[0] ?? '')).toBeNull();

      await expect(take(mail)).resolves.toBe('held');
      expect(await heldMailJobs()).toHaveLength(1);
    },
  );

  it('leaves no file without a row when a write fails after the storage kept it and the cleanup fails too', async () => {
    const mail = plainMail({
      from: casey.email,
      files: [{ name: 'one.png', type: 'image/png', content: PNG }],
    });
    const put = storage.put.bind(storage);
    const keys: string[] = [];
    const failing = vi.spyOn(storage, 'put').mockImplementation(async (key, bytes, type) => {
      keys.push(key);
      await put(key, bytes, type);
      throw new Error('The storage timed out.');
    });
    const deleting = vi.spyOn(storage, 'delete').mockRejectedValue(new Error('Still down.'));

    await expect(take(mail)).rejects.toThrow('The storage timed out.');
    failing.mockRestore();
    deleting.mockRestore();

    // Not held, and the file it wrote still has its row, for the hourly job to find.
    expect(await heldMails()).toEqual([]);
    expect(await db.select().from(incomingMail)).toEqual([]);
    expect(await heldMailJobs()).toEqual([]);
    const rows = await db.select().from(heldMailFile);
    expect(rows.map(({ id }) => heldFileKey(id))).toEqual(keys);
    expect(rows.map(({ heldMailId }) => heldMailId)).toEqual([null]);
  });

  it('holds a mail two runs read at once only once, and leaves none of the other’s files', async () => {
    const mail = plainMail({
      from: casey.email,
      files: [{ name: 'one.png', type: 'image/png', content: PNG }],
    });
    const put = storage.put.bind(storage);
    const keys: string[] = [];
    const writing = vi.spyOn(storage, 'put').mockImplementation(async (key, bytes, type) => {
      keys.push(key);
      return put(key, bytes, type);
    });

    const outcomes = await Promise.all([take(mail), take(mail)]);
    writing.mockRestore();

    expect(outcomes.sort()).toEqual(['held', 'ignored']);
    expect(await heldMails()).toHaveLength(1);
    expect(await heldMailJobs()).toHaveLength(1);
    const kept = (await db.select({ id: heldMailFile.id }).from(heldMailFile)).map(({ id }) =>
      heldFileKey(id),
    );
    expect(kept).toHaveLength(1);
    for (const key of keys) {
      // One file at a time.
      // eslint-disable-next-line no-await-in-loop -- See above.
      const stored = await storage.get(key);
      expect(stored === null, key).toBe(!kept.includes(key));
    }
  });
});
