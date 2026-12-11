/**
 * @file Integration tests for reading the mailbox for replies, through the
 * folder that stands in for it: nothing while incoming mail isn't set up,
 * every mail taken and moved to the Processed folder, the counts of what
 * became of them, and no new mail started on past the deadline.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { incomingMailAttempt } from '@/db/schema';
import { MAX_MAIL_ATTEMPTS } from '@/lib/incoming-mail';

import {
  addMember,
  createCompany,
  createUser,
  later,
  setUpIncomingMail,
  setupTestContext,
  storeRequest,
} from '../../../tests/integration/helpers';
import { createReplyAddress } from '../requests';
import readIncomingMail from './read-incoming-mail';

const { ctx, db } = setupTestContext();

/** The folder that stands in for the mailbox, for each test. */
let inbox: string;

beforeEach(async () => {
  inbox = await mkdtemp(join(tmpdir(), 'adiutor-inbox-'));
});

afterEach(async () => {
  await rm(inbox, { recursive: true, force: true });
});

/**
 * Puts a mail in the folder.
 *
 * @param name - Its file's name.
 * @param lines - Its lines.
 */
async function deliver(name: string, lines: string[]): Promise<void> {
  await writeFile(join(inbox, name), lines.join('\r\n'));
}

describe('readIncomingMail', () => {
  it('reads nothing while incoming mail isn’t set up', async () => {
    await deliver('1.eml', ['From: casey@adiutor.test', '', 'Hello']);

    await expect(readIncomingMail(ctx, later, { EMAIL_INBOX_DIR: inbox })).resolves.toEqual({});
    await expect(readdir(inbox)).resolves.toEqual(['1.eml']);
  });

  it('takes every mail, counts what became of it and moves it to the Processed folder', async () => {
    await setUpIncomingMail(db);
    const companyId = (await createCompany(db)).id;
    const email = `casey-${randomUUID().slice(0, 8)}@adiutor.test`;
    const casey = await createUser(db, email);
    await addMember(db, companyId, casey, 'client');
    const { id: requestId } = await storeRequest(db, companyId);
    const token = await createReplyAddress(db, { userId: casey, requestId, asNote: false });
    const to = `To: support+${token}@adiutor.test`;
    await deliver('1-reply.eml', [
      `From: ${email}`,
      to,
      'Message-ID: <1@adiutor.test>',
      '',
      'Yes.',
    ]);
    await deliver('2-faked.eml', [
      'From: x@adiutor.test',
      to,
      'Message-ID: <2@adiutor.test>',
      '',
      'No.',
    ]);
    await deliver('3-auto.eml', [
      `From: ${email}`,
      to,
      'Auto-Submitted: auto-replied',
      '',
      'Away.',
    ]);
    await deliver('4-plain.eml', [
      `From: ${email}`,
      'To: support@adiutor.test',
      'Subject: The printer jams',
      'Message-ID: <4@adiutor.test>',
      '',
      'Every second page.',
    ]);

    await expect(readIncomingMail(ctx, later, { EMAIL_INBOX_DIR: inbox })).resolves.toEqual({
      added: 1,
      refused: 1,
      held: 1,
      ignored: 1,
      unreadable: 0,
    });
    await expect(readdir(inbox)).resolves.toEqual(['Processed']);
    await expect(readdir(join(inbox, 'Processed'))).resolves.toHaveLength(4);
    // Every mail was moved, so no count of tries is left.
    expect(await db.select().from(incomingMailAttempt)).toEqual([]);
  });

  it('adds a reply whose address comes after headers that run past the start read first', async () => {
    await setUpIncomingMail(db);
    const companyId = (await createCompany(db)).id;
    const email = `casey-${randomUUID().slice(0, 8)}@adiutor.test`;
    const casey = await createUser(db, email);
    await addMember(db, companyId, casey, 'client');
    const { id: requestId } = await storeRequest(db, companyId);
    const token = await createReplyAddress(db, { userId: casey, requestId, asNote: false });
    // 70 KB of trace headers, as a long trip through mail gateways leaves them, before the address.
    const trace = Array.from({ length: 70 }, (_, hop) => `X-Trace-${hop}: ${'x'.repeat(1000)}`);
    await deliver('1-long.eml', [
      `From: ${email}`,
      ...trace,
      `To: support+${token}@adiutor.test`,
      'Message-ID: <1@adiutor.test>',
      '',
      'Yes.',
    ]);

    await expect(readIncomingMail(ctx, later, { EMAIL_INBOX_DIR: inbox })).resolves.toEqual({
      added: 1,
      refused: 0,
      held: 0,
      ignored: 0,
      unreadable: 0,
    });
  });

  it('moves a mail tried too often unread, and reads the mails behind it', async () => {
    await setUpIncomingMail(db);
    const companyId = (await createCompany(db)).id;
    const email = `casey-${randomUUID().slice(0, 8)}@adiutor.test`;
    const casey = await createUser(db, email);
    await addMember(db, companyId, casey, 'client');
    const { id: requestId } = await storeRequest(db, companyId);
    const token = await createReplyAddress(db, { userId: casey, requestId, asNote: false });
    const to = `To: support+${token}@adiutor.test`;
    await deliver('1-stuck.eml', [`From: ${email}`, to, 'Message-ID: <1@adiutor.test>', '', 'No.']);
    await deliver('2-reply.eml', [
      `From: ${email}`,
      to,
      'Message-ID: <2@adiutor.test>',
      '',
      'Yes.',
    ]);
    // The first mail failed in every run so far.
    await db.insert(incomingMailAttempt).values({
      mailKey: createHash('sha256').update('folder:1-stuck.eml').digest('hex'),
      attempts: MAX_MAIL_ATTEMPTS,
    });

    await expect(readIncomingMail(ctx, later, { EMAIL_INBOX_DIR: inbox })).resolves.toEqual({
      added: 1,
      refused: 0,
      held: 0,
      ignored: 0,
      unreadable: 1,
    });
    await expect(readdir(join(inbox, 'Processed'))).resolves.toEqual([
      '1-stuck.eml',
      '2-reply.eml',
    ]);
    expect(await db.select().from(incomingMailAttempt)).toEqual([]);
  });

  it('counts a try at a mail it couldn’t finish, so a later run can set it aside', async () => {
    await setUpIncomingMail(db);
    await deliver('1.eml', ['From: casey@adiutor.test', '', 'Hello']);

    // Its move fails: a folder stands where it would go.
    await mkdir(join(inbox, 'Processed', '1.eml'), { recursive: true });

    await expect(readIncomingMail(ctx, later, { EMAIL_INBOX_DIR: inbox })).rejects.toThrow(
      "Incoming mail couldn't be read",
    );

    expect(
      await db.select({ attempts: incomingMailAttempt.attempts }).from(incomingMailAttempt),
    ).toEqual([{ attempts: 1 }]);
  });

  it('starts on no mail past its deadline, leaving it for the next run', async () => {
    await setUpIncomingMail(db);
    await deliver('1.eml', ['From: casey@adiutor.test', '', 'Hello']);

    await expect(
      readIncomingMail(ctx, new Date(Date.now() - 1000), { EMAIL_INBOX_DIR: inbox }),
    ).resolves.toEqual({
      added: 0,
      refused: 0,
      held: 0,
      ignored: 0,
      unreadable: 0,
    });
    await expect(readdir(inbox)).resolves.toContain('1.eml');
  });
});
