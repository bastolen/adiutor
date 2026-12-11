/**
 * @file Tests for the folder of `.eml` files that stands in for the mailbox
 * in the automated tests: it lists the mails by name, reads one unless it's
 * too big, and moves it to its `Processed` folder.
 * @vitest-environment node
 */
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MAIL_HEAD_BYTES } from '@/lib/incoming-mail';

import openFolderMailbox from './folder-mailbox';

/** The folder of each test. */
let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'adiutor-inbox-'));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('openFolderMailbox', () => {
  it('lists the .eml files by name, up to the limit, with their sizes', async () => {
    await writeFile(join(folder, '2-second.eml'), 'second mail');
    await writeFile(join(folder, '1-first.eml'), 'first');
    await writeFile(join(folder, '3-third.eml'), 'third');
    await writeFile(join(folder, 'notes.txt'), 'not a mail');
    const mailbox = await openFolderMailbox(folder);

    await expect(mailbox.list(2)).resolves.toEqual([
      { id: '1-first.eml', key: 'folder:1-first.eml', size: 5 },
      { id: '2-second.eml', key: 'folder:2-second.eml', size: 11 },
    ]);
  });

  it('reads a mail, only its start when it’s too big, and calls a missing one gone', async () => {
    await writeFile(join(folder, 'reply.eml'), 'the mail');
    await writeFile(join(folder, 'big.eml'), Buffer.alloc(MAIL_HEAD_BYTES + 10));
    const mailbox = await openFolderMailbox(folder);

    await expect(
      mailbox.read({ id: 'reply.eml', key: 'folder:reply.eml', size: 8 }, 8),
    ).resolves.toEqual({
      source: Buffer.from('the mail'),
      complete: true,
    });
    await expect(
      mailbox.read({ id: 'reply.eml', key: 'folder:reply.eml', size: 8 }, 7),
    ).resolves.toEqual({
      source: Buffer.from('the mail'),
      complete: false,
    });
    const big = await mailbox.read(
      { id: 'big.eml', key: 'folder:big.eml', size: null },
      MAIL_HEAD_BYTES,
    );
    expect(big?.complete).toBe(false);
    expect(big?.source).toHaveLength(MAIL_HEAD_BYTES);
    await expect(
      mailbox.read({ id: 'gone.eml', key: 'folder:gone.eml', size: null }, 8),
    ).resolves.toBeNull();
  });

  it('moves a mail to its Processed folder, so it isn’t listed again', async () => {
    await writeFile(join(folder, 'reply.eml'), 'the mail');
    const mailbox = await openFolderMailbox(folder);

    await mailbox.moveToProcessed({ id: 'reply.eml', key: 'folder:reply.eml', size: 8 });

    await expect(mailbox.list(20)).resolves.toEqual([]);
    await expect(readdir(join(folder, 'Processed'))).resolves.toEqual(['reply.eml']);
  });

  it('reads only files in the folder itself, whatever a name says', async () => {
    const inbox = join(folder, 'inbox');
    await writeFile(join(folder, 'outside.eml'), 'not in the inbox');
    const mailbox = await openFolderMailbox(inbox);

    await expect(
      mailbox.read({ id: '../outside.eml', key: 'folder:../outside.eml', size: null }, 100),
    ).resolves.toBeNull();
  });
});
