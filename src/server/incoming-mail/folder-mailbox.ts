/**
 * @file A folder of `.eml` files that stands in for the mailbox in the
 * automated tests (`EMAIL_INBOX_DIR`, refused in production unless
 * `E2E_TESTS` is `1`), as the email outbox stands in for the mail server: a
 * test writes a reply there, and the job reads it and moves it to the
 * folder's `Processed` folder.
 */
import { mkdir, readdir, readFile, rename, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { MAIL_HEAD_BYTES, PROCESSED_FOLDER } from '@/lib/incoming-mail';

import type { Mailbox, MailSource, WaitingMail } from './mailbox';

/**
 * The path of a mail in the folder, from its listed name only.
 *
 * @param folder - The folder.
 * @param mail - The mail, as listed.
 * @returns Its path.
 */
function pathOf(folder: string, mail: WaitingMail): string {
  return join(folder, basename(mail.id));
}

/**
 * Opens a folder as the mailbox, making its `Processed` folder.
 *
 * @param folder - The folder (`EMAIL_INBOX_DIR`).
 * @returns The mailbox: its `.eml` files, by name.
 */
export default async function openFolderMailbox(folder: string): Promise<Mailbox> {
  const processed = join(folder, PROCESSED_FOLDER);
  await mkdir(processed, { recursive: true });
  return {
    /**
     * Lists the folder's `.eml` files by name.
     *
     * @param limit - How many at most.
     * @returns The mails, first by name first.
     */
    list: async (limit: number) => {
      const entries = await readdir(folder, { withFileTypes: true });
      const names = entries
        .filter((entry) => entry.isFile() && entry.name.endsWith('.eml'))
        .map(({ name }) => name)
        .sort()
        .slice(0, limit);
      return Promise.all(
        names.map(async (name) => ({
          id: name,
          key: `folder:${name}`,
          size: (await stat(join(folder, name))).size,
        })),
      );
    },
    /**
     * Reads a mail from the folder, only its start when it's larger than the limit.
     *
     * @param mail - The mail, as listed.
     * @param maxBytes - The most a mail may hold.
     * @returns Its source, or `null` when it's gone.
     */
    read: async (mail: WaitingMail, maxBytes: number): Promise<MailSource | null> => {
      try {
        const source = await readFile(pathOf(folder, mail));
        return source.length > maxBytes
          ? { source: source.subarray(0, MAIL_HEAD_BYTES), complete: false }
          : { source, complete: true };
      } catch {
        return null;
      }
    },
    /**
     * Moves a mail to the folder's `Processed` folder.
     *
     * @param mail - The mail, as listed.
     */
    moveToProcessed: async (mail: WaitingMail) => {
      await rename(pathOf(folder, mail), join(processed, basename(mail.id)));
    },
    /** Nothing to close: the folder stays as it is. */
    close: async () => {},
  };
}
