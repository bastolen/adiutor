/**
 * @file Integration tests for the link to a held mail (decision 0075): its
 * page reads it without using it, and its button raises the request as its
 * person, once, with every rule of raising and of an upload; a link that
 * can't raise says why and changes nothing.
 */
import { randomUUID } from 'node:crypto';

import { and, asc, eq, isNull } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  company,
  heldMail,
  heldMailFile,
  membership,
  rateLimitBucket,
  request,
  requestAttachment,
  requestType,
  user,
} from '@/db/schema';

import {
  addMember,
  createCompany,
  createUser,
  fillRateLimitBucket,
  rateLimitHits,
  saveSettings,
  setUpIncomingMail,
  setupTestContext,
  TEST_REPLY_ADDRESS,
} from '../../../tests/integration/helpers';
import { forgetSecondStepSkips } from '../auth/second-step-skips';
import { ipRateLimitKey, RATE_LIMITS } from '../rate-limit';
import { heldFileKey } from '../storage';
import { confirmHeldMail, heldMailEmailFor, readHeldMail } from './held-mails';
import takeMail from './take-mail';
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

/**
 * Holds a mail from Casey and makes its link, as its email does.
 *
 * @param options - What the mail holds.
 * @param options.text - Its text.
 * @param options.files - Whether it holds a PNG.
 * @returns The held mail's ID and its link's token.
 */
async function hold(options: { text?: string; files?: boolean } = {}) {
  const source = plainMail({
    from: casey.email,
    text: options.text,
    files: options.files ? [{ name: 'jam.png', type: 'image/png', content: PNG }] : undefined,
  });
  await expect(takeMail(ctx, { source, complete: true }, TEST_REPLY_ADDRESS)).resolves.toBe('held');
  const [held] = await db
    .select({ id: heldMail.id })
    .from(heldMail)
    .where(isNull(heldMail.tokenHash));
  const id = held?.id ?? '';
  const email = await heldMailEmailFor(ctx, id);
  return { id, token: email?.token ?? '' };
}

/**
 * The requests Casey raised.
 *
 * @returns Their company, title, description, type and how they came.
 */
function raised() {
  return db
    .select({
      id: request.id,
      companyId: request.companyId,
      title: request.title,
      description: request.description,
      type: request.type,
      via: request.via,
    })
    .from(request)
    .where(eq(request.createdBy, casey.id));
}

/**
 * The files of a request.
 *
 * @param requestId - The request.
 * @returns Their names.
 */
async function filesOf(requestId: string) {
  const rows = await db
    .select({ name: requestAttachment.name })
    .from(requestAttachment)
    .where(eq(requestAttachment.requestId, requestId));
  return rows.map(({ name }) => name);
}

describe('a held mail’s link', () => {
  it('is made for its person’s own address, and shows the mail without using it', async () => {
    const { id, token } = await hold({ files: true });
    const email = await heldMailEmailFor(ctx, id);
    // A new email makes a new link: the earlier one no longer works.
    await expect(readHeldMail(ctx, token)).resolves.toEqual({ state: 'unknown' });

    expect(email).toMatchObject({ to: casey.email, kind: 'request', userId: casey.id });
    const view = await readHeldMail(ctx, email?.token ?? '');
    expect(view).toEqual({
      state: 'usable',
      kind: 'request',
      title: 'The printer jams',
      body: 'The printer on the second floor jams on every second page\\.',
      files: [{ name: 'jam.png', size: PNG.byteLength }],
      leftOut: null,
      companies: [{ id: companyId, name: expect.any(String), slug: expect.any(String) }],
      receivedAt: expect.any(Date),
    });
    await expect(readHeldMail(ctx, email?.token ?? '')).resolves.toEqual(view);
    expect(await raised()).toEqual([]);
  });

  it('raises the request as its person, by email, with its files, once', async () => {
    const { id, token } = await hold({ files: true });
    const [first] = await db
      .select({ key: requestType.key })
      .from(requestType)
      .where(isNull(requestType.archivedAt))
      .orderBy(asc(requestType.position));
    const [file] = await db.select({ id: heldMailFile.id }).from(heldMailFile);

    const view = await confirmHeldMail(ctx, token, {});

    const [created] = await raised();
    expect(created).toMatchObject({
      companyId,
      title: 'The printer jams',
      description: 'The printer on the second floor jams on every second page\\.',
      type: first?.key,
      via: 'email',
    });
    expect(await filesOf(created?.id ?? '')).toEqual(['jam.png']);
    expect(view).toMatchObject({ state: 'used', kind: 'request', leftOut: null });
    // Its held files are gone: it's raised with uploads of its own.
    expect(await db.select().from(heldMailFile)).toEqual([]);
    expect(await storage.get(heldFileKey(file?.id ?? ''))).toBeNull();
    const [used] = await db.select().from(heldMail).where(eq(heldMail.id, id));
    expect(used?.raisedRequestId).toBe(created?.id);
    // Pressed again, it only says what it did.
    await expect(confirmHeldMail(ctx, token, {})).resolves.toEqual(view);
    expect(await raised()).toHaveLength(1);
  });

  it('raises it once when it’s pressed twice at the same moment, leaving no uploads behind', async () => {
    const { token } = await hold({ files: true });

    const views = await Promise.all([
      confirmHeldMail(ctx, token, {}),
      confirmHeldMail(ctx, token, {}),
    ]);

    expect(views.map(({ state }) => state)).toEqual(['used', 'used']);
    const [created, ...more] = await raised();
    expect(more).toEqual([]);
    expect(await db.select().from(requestAttachment)).toEqual([
      expect.objectContaining({ requestId: created?.id }),
    ]);
  });

  it('raises it with the type chosen for requests raised by email', async () => {
    const types = await db
      .select({ key: requestType.key })
      .from(requestType)
      .where(isNull(requestType.archivedAt))
      .orderBy(asc(requestType.position));
    const chosen = types.at(-1)?.key ?? '';
    await saveSettings(db, { 'requests.email_type': chosen });
    const { token } = await hold();

    await confirmHeldMail(ctx, token, {});

    expect((await raised())[0]?.type).toBe(chosen);
  });

  it('raises it in the company its person picks, when they may raise in more than one', async () => {
    const other = (await createCompany(db)).id;
    await addMember(db, other, casey.id, 'client');
    const { token } = await hold();
    const view = await readHeldMail(ctx, token);
    expect(view.state === 'usable' && view.companies.map(({ id }) => id).sort()).toEqual(
      [companyId, other].sort(),
    );

    await expect(confirmHeldMail(ctx, token, {})).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.heldMail.companyRequired',
    });
    await confirmHeldMail(ctx, token, { company: other });

    expect((await raised()).map((row) => row.companyId)).toEqual([other]);
  });

  it('raises nothing in a company its person isn’t in', async () => {
    const other = (await createCompany(db)).id;
    const { token } = await hold();

    await expect(confirmHeldMail(ctx, token, { company: other })).resolves.toEqual({
      state: 'unavailable',
    });
    expect(await raised()).toEqual([]);
  });

  it('leaves out a file the rules of an upload refuse then, and names it afterwards', async () => {
    const { token } = await hold({ files: true });
    await fillRateLimitBucket(
      db,
      `attachment-upload:user:${casey.id}`,
      RATE_LIMITS.attachmentUploadsPerUser.limit,
    );

    const view = await confirmHeldMail(ctx, token, {});

    expect(view).toMatchObject({
      state: 'used',
      leftOut: { files: [{ name: 'jam.png', reason: 'limit' }], more: 0 },
    });
    expect(await filesOf((await raised())[0]?.id ?? '')).toEqual([]);
  });

  it('leaves out a file the storage no longer has', async () => {
    const { token } = await hold({ files: true });
    const [file] = await db.select({ id: heldMailFile.id }).from(heldMailFile);
    await storage.delete(heldFileKey(file?.id ?? ''));

    await expect(confirmHeldMail(ctx, token, {})).resolves.toMatchObject({
      state: 'used',
      leftOut: { files: [{ name: 'jam.png', reason: 'lost' }], more: 0 },
    });
  });

  it('uploads nothing, and stays usable, when raising is refused', async () => {
    const { token } = await hold({ files: true });
    await fillRateLimitBucket(db, `request:user:${casey.id}`, RATE_LIMITS.requestsPerUser.limit);

    await expect(confirmHeldMail(ctx, token, {})).rejects.toMatchObject({ code: 'rate_limited' });

    expect(await db.select().from(requestAttachment)).toEqual([]);
    expect(await raised()).toEqual([]);
    expect((await readHeldMail(ctx, token)).state).toBe('usable');
  });

  it.each<[string, () => Promise<void>, string]>([
    [
      'expired',
      () =>
        db
          .update(heldMail)
          .set({ expiresAt: new Date(Date.now() - 1000) })
          .then(() => {}),
      'expired',
    ],
    ['ended with its person’s sign-in links', () => forgetSecondStepSkips(db, casey.id), 'expired'],
    [
      'for a deactivated account',
      () =>
        db
          .update(user)
          .set({ deactivatedAt: new Date() })
          .where(eq(user.id, casey.id))
          .then(() => {}),
      'unavailable',
    ],
    [
      'whose company is deactivated',
      () =>
        db
          .update(company)
          .set({ deactivatedAt: new Date() })
          .where(eq(company.id, companyId))
          .then(() => {}),
      'unavailable',
    ],
    [
      'for someone who may no longer raise requests',
      () =>
        db
          .update(membership)
          .set({ role: 'watcher' })
          .where(and(eq(membership.userId, casey.id), eq(membership.companyId, companyId)))
          .then(() => {}),
      'unavailable',
    ],
    [
      'for someone whose role needs MFA they haven’t set up',
      () =>
        db
          .update(membership)
          .set({ role: 'admin' })
          .where(and(eq(membership.userId, casey.id), eq(membership.companyId, companyId)))
          .then(() => {}),
      'needsMfa',
    ],
  ])('raises nothing when it’s %s, and says so', async (_case, change, state) => {
    const { token } = await hold();
    await change();

    await expect(readHeldMail(ctx, token)).resolves.toEqual({ state });
    await expect(confirmHeldMail(ctx, token, {})).resolves.toEqual({ state });
    expect(await raised()).toEqual([]);
  });

  it('says why a mail that can’t be raised as it is can’t', async () => {
    const { token } = await hold({ text: '' });

    await expect(confirmHeldMail(ctx, token, {})).resolves.toEqual({
      state: 'problem',
      problem: 'empty',
    });
    expect(await raised()).toEqual([]);
  });

  it('counts a link that doesn’t exist against the visitor, so links can’t be guessed', async () => {
    const key = await ipRateLimitKey(ctx, 'held-mail-miss');

    await expect(readHeldMail(ctx, 'not-a-real-token')).resolves.toEqual({ state: 'unknown' });
    expect(await rateLimitHits(db, key)).toBe(1);
    await db
      .update(rateLimitBucket)
      .set({ count: RATE_LIMITS.heldMailLinkMissesPerIp.limit })
      .where(eq(rateLimitBucket.key, key));

    await expect(readHeldMail(ctx, 'not-a-real-token')).rejects.toMatchObject({
      code: 'rate_limited',
    });
  });

  it('makes no link for a mail that was confirmed, or for someone who can no longer raise by email', async () => {
    const { id, token } = await hold();
    await confirmHeldMail(ctx, token, {});
    const second = await hold();
    await db.update(company).set({ deactivatedAt: new Date() }).where(eq(company.id, companyId));

    await expect(heldMailEmailFor(ctx, id)).resolves.toBeNull();
    await expect(heldMailEmailFor(ctx, second.id)).resolves.toBeNull();
  });
});
