/**
 * @file Connects to the mailbox emailed replies are read from, over IMAP
 * (imapflow), with a time limit on every step and nothing logged: imapflow's
 * own logger is off, since its lines would hold addresses and the server's
 * replies. The Incoming mail card tries a mailbox with {@link tryImapMailbox}
 * before it's saved; the job reads it through {@link openImapMailbox}.
 */
import { ImapFlow } from 'imapflow';

import {
  FOLDER_REFUSED_CODE,
  type ImapConfig,
  MAIL_HEAD_BYTES,
  PROCESSED_FOLDER,
} from '@/lib/incoming-mail';

import type { Mailbox, MailSource, WaitingMail } from './mailbox';

/**
 * Time limits of a connection, instead of imapflow's minutes: 10 seconds to
 * connect (the address, the network and TLS), 10 for the greeting, and 20 of
 * silence once connected.
 */
export const IMAP_TIMEOUTS = {
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
} as const;

/** The longest a test login may take as a whole, however slowly the server answers. */
export const IMAP_TEST_TIMEOUT_MS = 20_000;

/**
 * The longest one step of reading the mailbox may take as a whole (opening
 * it, listing, reading a mail of up to 25 MB, moving one): as long as the
 * longest other piece of work a job may start just before its deadline, one
 * email (`SEND_TIMEOUT_MS`), so the tick's time adds up (`REQUEST_RUN_SECONDS`).
 * A step never runs past the end the job gives the mailbox either.
 */
export const IMAP_STEP_TIMEOUT_MS = 15_000;

/** The longest signing out may take before the connection is closed anyway. */
export const IMAP_LOGOUT_TIMEOUT_MS = 2_000;

/**
 * A client for a mailbox, not yet connected: TLS from the start, STARTTLS
 * that must succeed, or neither, signing in with its username and password,
 * without IDLE (each run reads and leaves) and without logging.
 *
 * @param config - The mailbox, its password decrypted.
 * @returns The client.
 */
export function imapClient(config: ImapConfig): ImapFlow {
  return new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.security === 'tls',
    // STARTTLS must succeed when it's asked for, and is never tried silently without it.
    doSTARTTLS: config.security === 'starttls',
    auth: { user: config.username, pass: config.password },
    disableAutoIdle: true,
    logger: false,
    ...IMAP_TIMEOUTS,
  });
}

/**
 * Runs a piece of work with a time limit, closing the client when the time
 * runs out, so its socket goes too.
 *
 * @param client - The client the work uses.
 * @param work - The work.
 * @param ms - The time limit.
 * @returns What the work returned.
 * @throws {Error} With code `ETIMEOUT` when the time ran out, else what the work threw.
 */
export async function withinTimeLimit<T>(
  client: ImapFlow,
  work: () => Promise<T>,
  ms: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      client.close();
      reject(Object.assign(new Error('The mailbox took too long'), { code: 'ETIMEOUT' }));
    }, ms);
  });
  try {
    // The race also handles work that fails after the time ran out: it's never left unhandled.
    return await Promise.race([work(), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The folder mails move to, when it exists: some servers refuse to create a
 * folder that exists without saying that's why (`ALREADYEXISTS`).
 *
 * @param client - A connected client.
 * @returns Its full path, or `null` when it doesn't exist or the server won't say.
 */
async function existingProcessedFolder(client: ImapFlow): Promise<string | null> {
  try {
    const status = await client.status(PROCESSED_FOLDER, { messages: true });
    return status ? status.path : null;
  } catch {
    return null;
  }
}

/**
 * Makes sure the folder mails move to exists, creating it when it's missing.
 *
 * @param client - A connected client.
 * @returns The folder's full path, as the server names it (some put it under `INBOX.`).
 * @throws {Error} With code {@link FOLDER_REFUSED_CODE} when the server refused to create it.
 */
export async function ensureProcessedFolder(client: ImapFlow): Promise<string> {
  try {
    // An existing folder isn't an error: imapflow answers `created: false`.
    const { path } = await client.mailboxCreate(PROCESSED_FOLDER);
    return path;
  } catch (error) {
    const refusal = (error ?? {}) as { responseStatus?: unknown };
    if (refusal.responseStatus === 'NO' || refusal.responseStatus === 'BAD') {
      const existing = await existingProcessedFolder(client);
      if (existing !== null) {
        return existing;
      }
      // Only the kind: never the server's reply.
      throw Object.assign(new Error('The mailbox refused to create the folder'), {
        code: FOLDER_REFUSED_CODE,
      });
    }
    throw error;
  }
}

/**
 * Tries a mailbox before it's saved: connects, signs in, makes sure the
 * folder mails move to exists, and signs out, within
 * {@link IMAP_TEST_TIMEOUT_MS}. Reads no mail.
 *
 * @param config - The mailbox, its password decrypted.
 * @throws {Error} What imapflow or the network threw, which `imapFailureOf` names.
 */
export async function tryImapMailbox(config: ImapConfig): Promise<void> {
  const client = imapClient(config);
  // A connection error after the attempt has ended must not crash the process.
  client.on('error', () => {});
  try {
    await withinTimeLimit(
      client,
      async () => {
        await client.connect();
        await ensureProcessedFolder(client);
        await client.logout();
      },
      IMAP_TEST_TIMEOUT_MS,
    );
  } finally {
    client.close();
  }
}

/**
 * Opens the mailbox for the job: signs in, makes sure the `Processed` folder
 * exists and selects the inbox. Each step, this one too, has its own time
 * limit ({@link IMAP_STEP_TIMEOUT_MS}), cut short where it would run past
 * `until`; a step that runs out closes the connection, so the steps after it
 * fail too.
 *
 * @param config - The mailbox, its password decrypted.
 * @param until - When the job needs the mailbox to be done with, if it does.
 * @returns The mailbox.
 * @throws {Error} What imapflow or the network threw, which `imapFailureOf` names.
 */
export async function openImapMailbox(config: ImapConfig, until?: Date): Promise<Mailbox> {
  const client = imapClient(config);
  // A connection error between steps must not crash the process: the next step fails instead.
  client.on('error', () => {});
  /**
   * Runs one step against the mailbox within its time limit, and before `until`.
   *
   * @param work - The step.
   * @returns What the step returned.
   */
  const step = <T>(work: () => Promise<T>) =>
    withinTimeLimit(
      client,
      work,
      until
        ? Math.max(0, Math.min(IMAP_STEP_TIMEOUT_MS, until.getTime() - Date.now()))
        : IMAP_STEP_TIMEOUT_MS,
    );
  let processed: string;
  let place: string;
  try {
    [processed, place] = await step(async () => {
      await client.connect();
      const path = await ensureProcessedFolder(client);
      const inbox = await client.mailboxOpen('INBOX');
      // A UID names one mail only while the inbox keeps its UIDVALIDITY, and only on this server.
      return [
        path,
        `imap:${config.host}:${config.port}:${config.username}:${inbox.uidValidity}`,
      ] as const;
    });
  } catch (error) {
    client.close();
    throw error;
  }
  return {
    /**
     * Lists the oldest mails in the inbox, by their UID.
     *
     * @param limit - How many at most.
     * @returns The mails, oldest first.
     */
    list: (limit: number) =>
      step(async (): Promise<WaitingMail[]> => {
        const uids = (await client.search({ all: true }, { uid: true })) || [];
        const oldest = [...uids].sort((a, b) => a - b).slice(0, limit);
        if (oldest.length === 0) {
          return [];
        }
        const fetched = await client.fetchAll(
          oldest.join(','),
          { uid: true, size: true },
          { uid: true },
        );
        return fetched
          .map(({ uid, size }) => ({ id: String(uid), key: `${place}:${uid}`, size: size ?? null }))
          .sort((a, b) => Number(a.id) - Number(b.id));
      }),
    /**
     * Downloads a mail, never more than one byte past the limit, and only
     * the start of one the mailbox says is larger.
     *
     * @param mail - The mail, as listed.
     * @param maxBytes - The most a mail may hold.
     * @returns Its source, or `null` when it's gone.
     */
    read: (mail: WaitingMail, maxBytes: number) =>
      step(async (): Promise<MailSource | null> => {
        const tooBig = mail.size !== null && mail.size > maxBytes;
        // One byte more than the limit tells a mail that's too big from one that just fits.
        const found = await client.fetchOne(
          mail.id,
          { uid: true, source: { maxLength: tooBig ? MAIL_HEAD_BYTES : maxBytes + 1 } },
          { uid: true },
        );
        if (!found || !found.source) {
          return null;
        }
        return tooBig || found.source.length > maxBytes
          ? { source: found.source.subarray(0, MAIL_HEAD_BYTES), complete: false }
          : { source: found.source, complete: true };
      }),
    /**
     * Moves a mail to the `Processed` folder, as the server named it.
     *
     * @param mail - The mail, as listed.
     * @returns Once it's moved.
     * @throws {Error} With `FOLDER_REFUSED_CODE` when the server didn't move it.
     */
    moveToProcessed: (mail: WaitingMail) =>
      step(async () => {
        const moved = await client.messageMove(mail.id, processed, { uid: true });
        if (!moved) {
          throw Object.assign(new Error('The mailbox didn’t move the mail'), {
            code: FOLDER_REFUSED_CODE,
          });
        }
      }),
    /**
     * Logs out and closes the connection, never throwing, within
     * {@link IMAP_LOGOUT_TIMEOUT_MS}: a server that's slow to answer is left.
     *
     * @returns Once it's closed.
     */
    close: async () => {
      try {
        await withinTimeLimit(client, () => client.logout(), IMAP_LOGOUT_TIMEOUT_MS);
      } catch {
        // Closing below is all that's left to do.
      } finally {
        client.close();
      }
    },
  };
}
