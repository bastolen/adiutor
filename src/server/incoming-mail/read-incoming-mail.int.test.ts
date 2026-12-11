/**
 * @file Integration tests for reading the mailbox for replies, through the
 * folder that stands in for it: nothing while incoming mail isn't set up,
 * every mail taken and moved to the Processed folder, the counts of what
 * became of them, and no new mail started on past the deadline.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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

    await expect(readIncomingMail(ctx, later, { EMAIL_INBOX_DIR: inbox })).resolves.toEqual({
      added: 1,
      refused: 1,
      ignored: 1,
    });
    await expect(readdir(inbox)).resolves.toEqual(['Processed']);
    await expect(readdir(join(inbox, 'Processed'))).resolves.toHaveLength(3);
  });

  it('starts on no mail past its deadline, leaving it for the next run', async () => {
    await setUpIncomingMail(db);
    await deliver('1.eml', ['From: casey@adiutor.test', '', 'Hello']);

    await expect(
      readIncomingMail(ctx, new Date(Date.now() - 1000), { EMAIL_INBOX_DIR: inbox }),
    ).resolves.toEqual({ added: 0, refused: 0, ignored: 0 });
    await expect(readdir(inbox)).resolves.toContain('1.eml');
  });
});
