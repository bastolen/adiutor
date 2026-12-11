/**
 * @file Integration tests for taking a mail from the mailbox for replies: a
 * reply from its person's own address added as theirs, by email, as a reply
 * or a note, with its files as their uploads; the refusals, each with a
 * notice to the person's own address; and the mails set aside without a
 * word. Nothing is added twice.
 */
import { randomUUID } from 'node:crypto';

import { and, eq, isNull } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  company,
  incomingMail,
  membership,
  queuedJob,
  requestAttachment,
  requestEntry,
  requestReplyAddress,
  user,
} from '@/db/schema';
import { MAX_LEFT_OUT_NAMES } from '@/lib/incoming-mail';
import { REQUEST_TEXT_MAX_LENGTH } from '@/lib/input-rules';
import { MAX_ATTACHMENTS_PER_TEXT } from '@/lib/requests';
import { hashToken } from '@/lib/sign-in/tokens';

import { simplePdf } from '../../../tests/files/pdfs';
import {
  addMember,
  createCompany,
  createUser,
  fillRateLimitBucket,
  rateLimitHits,
  saveSettings,
  setUpIncomingMail,
  setupTestContext,
  staffActor,
  storeRequest,
  TEST_REPLY_ADDRESS,
} from '../../../tests/integration/helpers';
import { endAllReplyAddresses } from '../auth/second-step-skips';
import { endSessionsOf } from '../auth/sessions';
import { RATE_LIMITS } from '../rate-limit';
import { createReplyAddress } from '../requests';
import takeMail from './take-mail';

const { ctx, db, storage } = setupTestContext();

/** The marker line, as a mail app quotes it. */
const QUOTED_MARKER = '> ##- Reply above this line to answer -##';

/** A PNG of one pixel. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** A file attached to a mail. */
interface MailFile {
  /** Its name. */
  name: string;
  /** Its type. */
  type: string;
  /** Its bytes. */
  content: Uint8Array;
}

/** Someone at the company, their request, and a reply address for them. */
let casey: { id: string; email: string };
let companyId: string;
let requestId: string;
let token: string;

beforeEach(async () => {
  await setUpIncomingMail(db);
  companyId = (await createCompany(db)).id;
  const email = `casey-${randomUUID().slice(0, 8)}@adiutor.test`;
  casey = { id: await createUser(db, email), email };
  await addMember(db, companyId, casey.id, 'client');
  ({ id: requestId } = await storeRequest(db, companyId));
  token = await createReplyAddress(db, { userId: casey.id, requestId, asNote: false });
});

/**
 * A mail, as a mail app sends a reply.
 *
 * @param options - What's different about it.
 * @param options.from - Who it says it's from; Casey by default.
 * @param options.to - Where it went; Casey's reply address by default.
 * @param options.text - What was written above the quote.
 * @param options.headers - More headers.
 * @param options.messageId - Its `Message-ID`; a new one by default.
 * @param options.files - The files attached to it, if any.
 * @returns Its source.
 */
function mail(
  options: {
    from?: string;
    to?: string;
    text?: string;
    headers?: string[];
    messageId?: string | null;
    files?: MailFile[];
  } = {},
): Buffer {
  const messageId =
    options.messageId === undefined ? `<${randomUUID()}@mail.adiutor.test>` : options.messageId;
  const text = [
    'Content-Type: text/plain; charset=utf-8',
    '',
    options.text ?? 'The *toner* is in.\n<b>Thanks</b>',
    '',
    'On Thu, Dec 11, 2026 at 10:04 AM Adiutor Tests <no-reply@adiutor.test> wrote:',
    QUOTED_MARKER,
    '> Could you check the toner?',
  ];
  const body = options.files
    ? [
        'Content-Type: multipart/mixed; boundary="mixed"',
        '',
        '--mixed',
        ...text,
        ...options.files.flatMap((file) => [
          '--mixed',
          `Content-Type: ${file.type}`,
          `Content-Disposition: attachment; filename="${file.name}"`,
          'Content-Transfer-Encoding: base64',
          '',
          Buffer.from(file.content).toString('base64'),
        ]),
        '--mixed--',
      ]
    : text;
  return Buffer.from(
    [
      `From: Casey Client <${options.from ?? casey.email}>`,
      `To: ${options.to ?? `support+${token}@adiutor.test`}`,
      'Subject: Re: AD-1: The printer prints blank pages',
      ...(messageId === null ? [] : [`Message-ID: ${messageId}`]),
      ...(options.headers ?? []),
      'MIME-Version: 1.0',
      ...body,
    ].join('\r\n'),
  );
}

/**
 * Takes a mail, all of it read.
 *
 * @param source - The mail.
 * @param complete - Whether all of it was read.
 * @returns What became of it.
 */
function take(source: Buffer, complete = true) {
  return takeMail(ctx, { source, complete }, TEST_REPLY_ADDRESS);
}

/**
 * The replies and notes on the request.
 *
 * @returns Their kind, author, text and how they came.
 */
function writtenEntries() {
  return db
    .select({
      kind: requestEntry.kind,
      authorId: requestEntry.authorId,
      body: requestEntry.body,
      via: requestEntry.via,
    })
    .from(requestEntry)
    .where(eq(requestEntry.requestId, requestId));
}

/**
 * The files uploaded for the request's texts, or not sent with one.
 *
 * @returns Their name, uploader, the text they're on and whether they were sent.
 */
function uploads() {
  return db
    .select({
      name: requestAttachment.name,
      uploadedBy: requestAttachment.uploadedBy,
      entryId: requestAttachment.entryId,
      requestId: requestAttachment.requestId,
    })
    .from(requestAttachment)
    .where(isNull(requestAttachment.removedAt))
    .orderBy(requestAttachment.id);
}

/**
 * The files left out of the reply a mail became, as kept for its notice.
 *
 * @returns The `left_out` of the one mail taken.
 */
async function leftOutKept() {
  const [noted] = await db.select().from(incomingMail);
  return { id: noted?.id, leftOut: noted?.leftOut };
}

/**
 * The notices of refused replies, and of replies added without some files, that were queued.
 *
 * @returns Their payloads.
 */
async function notices() {
  const rows = await db
    .select({ payload: queuedJob.payload })
    .from(queuedJob)
    .where(eq(queuedJob.kind, 'reply-notice'));
  return rows.map(({ payload }) => payload);
}

describe('takeMail', () => {
  it('adds a reply from the person’s own address as theirs, by email, as it was written', async () => {
    await expect(take(mail({ from: casey.email.toUpperCase() }))).resolves.toBe('added');

    expect(await writtenEntries()).toEqual([
      {
        kind: 'comment',
        authorId: casey.id,
        body: 'The \\*toner\\* is in\\.\n\\<b\\>Thanks\\<\\/b\\>',
        via: 'email',
      },
    ]);
    const [address] = await db.select().from(requestReplyAddress);
    expect(address?.lastUsedAt).toBeInstanceOf(Date);
    expect(await db.select({ outcome: incomingMail.outcome }).from(incomingMail)).toEqual([
      { outcome: 'added' },
    ]);
    expect(await notices()).toEqual([]);
  });

  it('adds a reply to an email that showed a note as a note', async () => {
    const support = await staffActor(db, 'support');
    token = await createReplyAddress(db, { userId: support.id, requestId, asNote: true });

    await expect(take(mail({ from: support.email }))).resolves.toBe('added');

    expect(await writtenEntries()).toEqual([
      expect.objectContaining({ kind: 'note', authorId: support.id, via: 'email' }),
    ]);
  });

  it('refuses a reply from someone whose role needs MFA they haven’t set up', async () => {
    const manager = await staffActor(db, 'manager');
    token = await createReplyAddress(db, { userId: manager.id, requestId, asNote: true });

    await expect(take(mail({ from: manager.email }))).resolves.toBe('refused');

    expect(await notices()).toEqual([
      { recipientId: manager.id, requestId, reason: 'mfaRequired' },
    ]);
  });

  it('finds the reply address by the email a reply sent to the plain address answers', async () => {
    const source = mail({
      to: TEST_REPLY_ADDRESS,
      headers: [`In-Reply-To: <reply.${token}@adiutor.test>`],
    });

    await expect(take(source)).resolves.toBe('added');
  });

  it('adds a mail read twice once, with or without a Message-ID', async () => {
    const source = mail();
    const withoutId = mail({ messageId: null, text: 'Another one.' });

    await expect(take(source)).resolves.toBe('added');
    await expect(take(source)).resolves.toBe('ignored');
    await expect(take(withoutId)).resolves.toBe('added');
    await expect(take(withoutId)).resolves.toBe('ignored');
    expect(await writtenEntries()).toHaveLength(2);
  });

  it('refuses a mail from another address, telling the person at their own', async () => {
    await expect(take(mail({ from: 'someone@adiutor.test' }))).resolves.toBe('refused');

    expect(await writtenEntries()).toEqual([]);
    expect(await notices()).toEqual([{ recipientId: casey.id, requestId, reason: 'otherSender' }]);
  });

  it('refuses a mail with two From lines, even when one is the account’s', async () => {
    const source = mail({ headers: ['From: someone@adiutor.test'] });

    await expect(take(source)).resolves.toBe('refused');

    expect(await notices()).toEqual([{ recipientId: casey.id, requestId, reason: 'otherSender' }]);
  });

  it('answers a mail refused once, once', async () => {
    const source = mail({ from: 'someone@adiutor.test' });

    await take(source);
    await expect(take(source)).resolves.toBe('ignored');

    expect(await notices()).toHaveLength(1);
  });

  it.each<[string, () => Promise<Buffer>, string, boolean?]>([
    [
      'an expired reply address',
      async () => {
        await db
          .update(requestReplyAddress)
          .set({ expiresAt: new Date(Date.now() - 1000) })
          .where(eq(requestReplyAddress.tokenHash, hashToken(token)));
        return mail();
      },
      'expired',
    ],
    [
      'a reply address ended when its person signed out everywhere',
      async () => {
        await endSessionsOf(db, casey.id);
        return mail();
      },
      'expired',
    ],
    [
      'a reply address ended when incoming mail was turned off',
      async () => {
        await endAllReplyAddresses(db);
        return mail();
      },
      'expired',
    ],
    ['a mail over the limit', () => Promise.resolve(mail()), 'tooBig', false],
    ['nothing above the quote', () => Promise.resolve(mail({ text: '' })), 'empty'],
    [
      'a reply longer than a reply may be',
      () => Promise.resolve(mail({ text: '.'.repeat(REQUEST_TEXT_MAX_LENGTH / 2 + 1) })),
      'tooLong',
    ],
    [
      'a reply longer than a reply may be, before it’s written as Markdown',
      () => Promise.resolve(mail({ text: 'a'.repeat(REQUEST_TEXT_MAX_LENGTH + 1) })),
      'tooLong',
    ],
    [
      'a mail whose text is too long to look through',
      () => Promise.resolve(mail({ text: 'a\n'.repeat(500_001) })),
      'tooLong',
    ],
    [
      'a reply that holds the email’s link that signs its reader in',
      () =>
        Promise.resolve(
          mail({
            text: `Here.\n\nAD-1 ${ctx.baseUrl}/api/auth/request-link/sign-in?token=0123 · Adiutor Tests`,
          }),
        ),
      'holdsEmail',
    ],
    [
      'someone who may no longer reply',
      async () => {
        await db
          .update(membership)
          .set({ role: 'watcher' })
          .where(and(eq(membership.userId, casey.id), eq(membership.companyId, companyId)));
        return mail();
      },
      'cannotReply',
    ],
    [
      'a deactivated company',
      async () => {
        await db
          .update(company)
          .set({ deactivatedAt: new Date() })
          .where(eq(company.id, companyId));
        return mail();
      },
      'companyDeactivated',
    ],
    [
      'someone who replied too often',
      async () => {
        await fillRateLimitBucket(
          db,
          `request-reply:user:${casey.id}`,
          RATE_LIMITS.requestRepliesPerUser.limit,
        );
        return mail();
      },
      'tooMany',
    ],
  ])('refuses %s, saying so', async (_case, prepare, reason, complete = true) => {
    const source = await prepare();

    await expect(take(source, complete)).resolves.toBe('refused');

    expect(await writtenEntries()).toEqual([]);
    expect(await notices()).toEqual([{ recipientId: casey.id, requestId, reason }]);
  });

  it('tells someone of no more than ten refused replies an hour', async () => {
    for (let index = 0; index < 12; index += 1) {
      // One after another, as the job takes them.
      // eslint-disable-next-line no-await-in-loop -- See above.
      await take(mail({ from: 'someone@adiutor.test' }));
    }

    expect(await notices()).toHaveLength(RATE_LIMITS.replyNoticesPerUser.limit);
  });

  it.each<[string, () => Promise<Buffer>]>([
    ['an auto-reply', () => Promise.resolve(mail({ headers: ['Auto-Submitted: auto-replied'] }))],
    [
      'a mail to no reply address from nobody who may raise requests',
      () =>
        Promise.resolve(
          mail({
            from: 'someone@adiutor.test',
            to: 'support+0123456789abcdef0123456789abcdef@adiutor.test',
          }),
        ),
    ],
    [
      'a mail to another address from nobody who may raise requests',
      () => Promise.resolve(mail({ from: 'someone@adiutor.test', to: 'casey@adiutor.test' })),
    ],
    [
      'a mail for a deactivated account',
      async () => {
        await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, casey.id));
        return mail();
      },
    ],
    ['a mail that isn’t one', () => Promise.resolve(Buffer.from('\u0000\u0001'))],
  ])('sets aside %s without a word', async (_case, prepare) => {
    const source = await prepare();

    await expect(take(source)).resolves.toBe('ignored');

    expect(await writtenEntries()).toEqual([]);
    expect(await notices()).toEqual([]);
    expect(await db.select().from(incomingMail)).toEqual([]);
  });
});

describe('takeMail with files', () => {
  beforeEach(async () => {
    await saveSettings(db, { 'attachments.enabled': true });
  });

  it('adds a reply’s files to it, as its person’s uploads', async () => {
    await expect(
      take(
        mail({
          files: [
            { name: 'test-page.pdf', type: 'application/pdf', content: simplePdf() },
            { name: 'photo.png', type: 'image/png', content: PNG },
          ],
        }),
      ),
    ).resolves.toBe('added');

    const [reply] = await db
      .select({ id: requestEntry.id })
      .from(requestEntry)
      .where(eq(requestEntry.requestId, requestId));
    expect(await uploads()).toEqual([
      { name: 'test-page.pdf', uploadedBy: casey.id, entryId: reply?.id, requestId },
      { name: 'photo.png', uploadedBy: casey.id, entryId: reply?.id, requestId },
    ]);
    expect((await leftOutKept()).leftOut).toBeNull();
    expect(await notices()).toEqual([]);
  });

  it('adds the files of a reply to an email that showed a note to the note', async () => {
    const support = await staffActor(db, 'support');
    token = await createReplyAddress(db, { userId: support.id, requestId, asNote: true });

    await expect(
      take(
        mail({
          from: support.email,
          files: [{ name: 'photo.png', type: 'image/png', content: PNG }],
        }),
      ),
    ).resolves.toBe('added');

    const [note] = await db
      .select({ id: requestEntry.id, kind: requestEntry.kind })
      .from(requestEntry)
      .where(eq(requestEntry.requestId, requestId));
    expect(note?.kind).toBe('note');
    expect(await uploads()).toEqual([
      { name: 'photo.png', uploadedBy: support.id, entryId: note?.id, requestId },
    ]);
  });

  it('leaves out the files an upload on the page would refuse, and adds the reply', async () => {
    await saveSettings(db, { 'attachments.max_file_mb': 1 });

    await expect(
      take(
        mail({
          files: [
            { name: 'setup.exe', type: 'application/octet-stream', content: PNG },
            { name: 'fake.png', type: 'image/png', content: Buffer.from('not a picture') },
            { name: 'empty.txt', type: 'text/plain', content: new Uint8Array() },
            {
              name: 'large.txt',
              type: 'text/plain',
              content: Buffer.alloc(1024 * 1024 + 1, 'a'),
            },
            { name: 'photo.png', type: 'image/png', content: PNG },
          ],
        }),
      ),
    ).resolves.toBe('added');

    expect((await uploads()).map((upload) => upload.name)).toEqual(['photo.png']);
    expect(await writtenEntries()).toHaveLength(1);
    const kept = await leftOutKept();
    expect(kept.leftOut).toEqual({
      files: [
        { name: 'setup.exe', reason: 'type' },
        { name: 'fake.png', reason: 'notItsType' },
        { name: 'empty.txt', reason: 'empty' },
        { name: 'large.txt', reason: 'tooLarge', maximum: 1 },
      ],
      more: 0,
    });
    expect(await notices()).toEqual([{ recipientId: casey.id, requestId, mailId: kept.id }]);
  });

  it(`names the first ${MAX_LEFT_OUT_NAMES} files left out, and counts the rest`, async () => {
    const files = Array.from({ length: MAX_LEFT_OUT_NAMES + 5 }, (_, index) => ({
      name: `setup-${index}.exe`,
      type: 'application/octet-stream',
      content: PNG,
    }));

    await expect(take(mail({ files }))).resolves.toBe('added');

    expect((await leftOutKept()).leftOut).toEqual({
      files: files
        .slice(0, MAX_LEFT_OUT_NAMES)
        .map((file) => ({ name: file.name, reason: 'type' })),
      more: 5,
    });
  });

  it('keeps no names of files left out when their notice is past the limit an hour', async () => {
    await fillRateLimitBucket(
      db,
      `reply-notice:user:${casey.id}`,
      RATE_LIMITS.replyNoticesPerUser.limit,
    );

    await expect(
      take(
        mail({ files: [{ name: 'setup.exe', type: 'application/octet-stream', content: PNG }] }),
      ),
    ).resolves.toBe('added');

    expect(await writtenEntries()).toHaveLength(1);
    expect((await leftOutKept()).leftOut).toBeNull();
    expect(await notices()).toEqual([]);
  });

  it(`adds no more than ${MAX_ATTACHMENTS_PER_TEXT} files to a reply`, async () => {
    const files = Array.from({ length: MAX_ATTACHMENTS_PER_TEXT + 2 }, (_, index) => ({
      name: `log-${index}.txt`,
      type: 'text/plain',
      content: Buffer.from(`line ${index}`),
    }));

    await expect(take(mail({ files }))).resolves.toBe('added');

    expect((await uploads()).map((upload) => upload.name)).toEqual(
      files.slice(0, MAX_ATTACHMENTS_PER_TEXT).map((file) => file.name),
    );
    expect((await leftOutKept()).leftOut).toEqual({
      files: files
        .slice(MAX_ATTACHMENTS_PER_TEXT)
        .map((file) => ({ name: file.name, reason: 'tooMany' })),
      more: 0,
    });
  });

  it('adds the reply without its files while files can’t be added', async () => {
    await saveSettings(db, { 'attachments.enabled': false });

    await expect(
      take(mail({ files: [{ name: 'photo.png', type: 'image/png', content: PNG }] })),
    ).resolves.toBe('added');

    expect(await uploads()).toEqual([]);
    expect(await writtenEntries()).toHaveLength(1);
    expect((await leftOutKept()).leftOut).toEqual({
      files: [{ name: 'photo.png', reason: 'off' }],
      more: 0,
    });
  });

  it('refuses a mail with files but no text, as the page does', async () => {
    await expect(
      take(mail({ text: '', files: [{ name: 'photo.png', type: 'image/png', content: PNG }] })),
    ).resolves.toBe('refused');

    expect(await writtenEntries()).toEqual([]);
    expect(await uploads()).toEqual([]);
    expect(await notices()).toEqual([{ recipientId: casey.id, requestId, reason: 'onlyFiles' }]);
  });

  it('uploads nothing for a reply its service refuses', async () => {
    await fillRateLimitBucket(
      db,
      `request-reply:user:${casey.id}`,
      RATE_LIMITS.requestRepliesPerUser.limit,
    );
    const put = vi.spyOn(storage, 'put');

    await expect(
      take(
        mail({
          files: [
            { name: 'photo.png', type: 'image/png', content: PNG },
            { name: 'test-page.pdf', type: 'application/pdf', content: simplePdf() },
          ],
        }),
      ),
    ).resolves.toBe('refused');

    // The service's checks come first: nothing was stored, and nothing counted.
    expect(put).not.toHaveBeenCalled();
    expect(await uploads()).toEqual([]);
    expect(await rateLimitHits(db, `attachment-upload:user:${casey.id}`)).toBeNull();
    expect(await notices()).toEqual([{ recipientId: casey.id, requestId, reason: 'tooMany' }]);
    put.mockRestore();
  });

  it('discards the files uploaded before a fault, and the mail is tried again', async () => {
    const original = storage.put.bind(storage);
    // The photo and its preview are stored; the PDF after them fails.
    const put = vi
      .spyOn(storage, 'put')
      .mockImplementation((key, bytes, contentType) =>
        contentType === 'application/pdf'
          ? Promise.reject(new Error('the storage failed'))
          : original(key, bytes, contentType),
      );
    const source = mail({
      files: [
        { name: 'photo.png', type: 'image/png', content: PNG },
        { name: 'test-page.pdf', type: 'application/pdf', content: simplePdf() },
      ],
    });

    await expect(take(source)).rejects.toThrow('the storage failed');

    // The photo is gone; the PDF, which the storage failed, stays unfinished for the cleanup job.
    const photoKeys = put.mock.calls.filter(([, , type]) => type !== 'application/pdf');
    expect(photoKeys.length).toBeGreaterThan(0);
    for (const [key] of photoKeys) {
      // eslint-disable-next-line no-await-in-loop -- one file at a time, a few of them
      expect(await storage.get(key)).toBeNull();
    }
    expect(await uploads()).toEqual([
      { name: 'test-page.pdf', uploadedBy: casey.id, entryId: null, requestId: null },
    ]);
    expect(await writtenEntries()).toEqual([]);
    // Both still count against the hour, so a mail that faults can't upload without limit.
    expect(await rateLimitHits(db, `attachment-upload:user:${casey.id}`)).toBe(2);
    put.mockRestore();

    await expect(take(source)).resolves.toBe('added');
  });

  it('leaves only the reply’s files when two runs take the same mail at once', async () => {
    const source = mail({ files: [{ name: 'photo.png', type: 'image/png', content: PNG }] });

    const taken = await Promise.all([take(source), take(source)]);

    expect(taken.toSorted()).toEqual(['added', 'ignored']);
    // The run that lost either never uploaded, or discarded its upload.
    const [reply] = await db
      .select({ id: requestEntry.id })
      .from(requestEntry)
      .where(eq(requestEntry.requestId, requestId));
    expect(await uploads()).toEqual([
      { name: 'photo.png', uploadedBy: casey.id, entryId: reply?.id, requestId },
    ]);
    expect(await rateLimitHits(db, `attachment-upload:user:${casey.id}`)).toBe(1);
  });

  it('refuses a mail with files from someone who may no longer write on requests', async () => {
    await db
      .update(membership)
      .set({ role: 'watcher' })
      .where(and(eq(membership.userId, casey.id), eq(membership.companyId, companyId)));

    await expect(
      take(mail({ files: [{ name: 'photo.png', type: 'image/png', content: PNG }] })),
    ).resolves.toBe('refused');

    expect(await uploads()).toEqual([]);
    expect(await notices()).toEqual([{ recipientId: casey.id, requestId, reason: 'cannotReply' }]);
  });
});
