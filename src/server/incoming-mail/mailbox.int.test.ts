/**
 * @file Integration tests for opening the mailbox in use: nothing while
 * incoming mail isn't set up, the tests' folder ahead of any mailbox, and
 * otherwise the environment's mailbox or the saved one, its password
 * decrypted.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createStaffSettings,
  setUpIncomingMail,
  setupTestContext,
  staffActor,
} from '../../../tests/integration/helpers';
import { openImapMailbox } from './imap-mailbox';
import { openActiveMailbox } from './mailbox';
import { saveIncomingMailSettings } from './settings';

vi.mock('./imap-mailbox', () => ({
  openImapMailbox: vi.fn(() => Promise.resolve({ fake: 'imap' })),
  tryImapMailbox: vi.fn(() => Promise.resolve()),
}));

const { ctx, db } = setupTestContext();

/** A folder of `.eml` files for each test. */
let inbox: string;

beforeEach(async () => {
  inbox = await mkdtemp(join(tmpdir(), 'adiutor-inbox-'));
  vi.mocked(openImapMailbox).mockClear();
});

afterEach(async () => {
  await rm(inbox, { recursive: true, force: true });
});

describe('openActiveMailbox', () => {
  it('opens nothing while incoming mail isn’t set up, not even the tests’ folder', async () => {
    await expect(openActiveMailbox(db, {})).resolves.toBeNull();
    await expect(openActiveMailbox(db, { EMAIL_INBOX_DIR: inbox })).resolves.toBeNull();
    expect(openImapMailbox).not.toHaveBeenCalled();
  });

  it('opens the tests’ folder ahead of the mailbox, with the reply address in use', async () => {
    await setUpIncomingMail(db);
    await writeFile(join(inbox, 'reply.eml'), 'the mail');

    const opened = await openActiveMailbox(db, { EMAIL_INBOX_DIR: inbox });

    expect(opened?.replyAddress).toBe('support@adiutor.test');
    await expect(opened?.mailbox.list(20)).resolves.toEqual([
      { id: 'reply.eml', key: 'folder:reply.eml', size: 8 },
    ]);
    expect(openImapMailbox).not.toHaveBeenCalled();
  });

  it('opens the saved mailbox with its password decrypted', async () => {
    await createStaffSettings(db);
    const admin = await staffActor(db, 'platform_admin', 'jane@adiutor.test');
    await saveIncomingMailSettings(
      ctx,
      admin,
      {
        host: 'imap.adiutor.test',
        port: '993',
        security: 'tls',
        username: 'replies@adiutor.test',
        password: 'secret-password',
        replyAddress: 'support@adiutor.test',
      },
      {},
      () => Promise.resolve(),
    );

    const until = new Date(Date.now() + 30_000);
    const opened = await openActiveMailbox(db, {}, until);

    expect(opened).toEqual({ mailbox: { fake: 'imap' }, replyAddress: 'support@adiutor.test' });
    // With the end the job gave it.
    expect(openImapMailbox).toHaveBeenCalledWith(
      expect.objectContaining({ host: 'imap.adiutor.test', password: 'secret-password' }),
      until,
    );
  });

  it('opens the environment’s mailbox while it chooses one', async () => {
    await setUpIncomingMail(db, 'saved@adiutor.test');

    const opened = await openActiveMailbox(db, {
      IMAP_URL: 'imaps://replies%40adiutor.test:env-secret@imap.adiutor.test',
      EMAIL_REPLY_ADDRESS: 'help@adiutor.test',
    });

    expect(opened?.replyAddress).toBe('help@adiutor.test');
    expect(openImapMailbox).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'replies@adiutor.test', password: 'env-secret' }),
      undefined,
    );
  });
});
