/**
 * @file Connects to the mailbox emailed replies are read from, over IMAP
 * (imapflow), with a time limit on every step and nothing logged: imapflow's
 * own logger is off, since its lines would hold addresses and the server's
 * replies. The Incoming mail card tries a mailbox with {@link tryImapMailbox}
 * before it's saved.
 */
import { ImapFlow } from 'imapflow';

import { FOLDER_REFUSED_CODE, type ImapConfig, PROCESSED_FOLDER } from '@/lib/incoming-mail';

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
 * Makes sure the folder mails move to exists, creating it when it's missing.
 *
 * @param client - A connected client.
 * @throws {Error} With code {@link FOLDER_REFUSED_CODE} when the server refused to create it.
 */
export async function ensureProcessedFolder(client: ImapFlow): Promise<void> {
  try {
    // An existing folder isn't an error: imapflow answers `created: false`.
    await client.mailboxCreate(PROCESSED_FOLDER);
  } catch (error) {
    const refusal = (error ?? {}) as { responseStatus?: unknown };
    if (refusal.responseStatus === 'NO' || refusal.responseStatus === 'BAD') {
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
