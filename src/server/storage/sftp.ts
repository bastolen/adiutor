/**
 * @file The SFTP driver: files in a folder on another server, at their key
 * under it, over SSH (`ssh2`). Every connection checks the server's host key
 * against the fingerprint it was given, and a connection to any other key
 * is refused. Like the local disk, the folder has a marker file: storing,
 * reading and deleting refuse without it, and only setting the storage up
 * writes it (`setUp`). The driver keeps one connection that its calls share
 * (`sftp-connection.ts`, decision 0059): a file being read holds it until the
 * read ends, a session (a job's run) for all of its calls, and once nothing
 * has used it for a minute it closes. A call that finds the kept connection
 * ended meanwhile runs once more on a new one. It reads at most 64 files at
 * once, 16 of them for one person (`read-slots.ts`); a read past that waits
 * its turn before it takes the connection. An upload has a connection of its
 * own, as it may take minutes: one that runs out of time ends only that. The
 * calls themselves, on whichever connection they're given, are in
 * `sftp-calls.ts`.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

import { Client } from 'ssh2';

import type { SftpStorageConfig } from '@/lib/storage';

import { StorageError } from './errors';
import readSlots from './read-slots';
import { callsOn, connectionFailed, type SftpTimeouts } from './sftp-calls';
import sharedConnection, { type Connection, type Lease } from './sftp-connection';
import type { FileStorage } from './types';

export type { SftpTimeouts } from './sftp-calls';

/** The time limits a server uses. */
const TIMEOUTS: SftpTimeouts = {
  connect: 10_000,
  call: 15_000,
  put: 120_000,
  idle: 30_000,
  keep: 60_000,
};

/**
 * How often a kept connection asks the server whether it's there, and how
 * many unanswered asks end it (about 30 seconds), so a server that went away
 * is noticed while the connection waits for its next use.
 */
const KEEPALIVE = { interval: 15_000, countMax: 1 };

/**
 * How many files a storage reads at once: each holds a file handle in the
 * kept connection's one `sftp-server` process, whose limit on open files is
 * often 1,024. Past it, a read waits up to a call's time limit for a free
 * slot (`read-slots.ts`), and no more reads than this may wait.
 */
const OPEN_READS = 64;

/**
 * How many of those one person's reads may hold, and how many of theirs may
 * wait, so one person can't keep everyone else's files from being read.
 */
const READS_EACH = 16;

/**
 * A host key's fingerprint as OpenSSH prints it (`ssh-keygen -lf`): SHA-256,
 * in base64 without padding.
 *
 * @param key - The host key, as the server sent it.
 * @returns E.g. `SHA256:uNiVztksCsDhcc0u9e8BujQXVUpKZIDTMczCvj3tD2s`.
 */
export function hostKeyFingerprint(key: Buffer): string {
  return `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`;
}

/**
 * Whether two fingerprints are the same, in a time that doesn't tell how
 * much of them matched.
 *
 * @param seen - The server's.
 * @param expected - The one configured.
 * @returns Whether they match.
 */
function sameFingerprint(seen: string, expected: string): boolean {
  const a = Buffer.from(seen);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The storage error for a connection that failed.
 *
 * @param error - What it failed with.
 * @param hostKeyRefused - Whether this driver refused the server's host key.
 * @returns The storage error.
 */
function connectionError(error: unknown, hostKeyRefused: boolean): StorageError {
  if (hostKeyRefused) {
    return new StorageError('host_key', { cause: error });
  }
  const { level, code } = (error ?? {}) as { level?: string; code?: string };
  if (level === 'client-authentication') {
    return new StorageError('refused', { cause: error });
  }
  if (level === 'client-timeout' || code === 'ETIMEDOUT') {
    return new StorageError('timed_out', { cause: error });
  }
  if (level === 'client-socket') {
    return new StorageError('unreachable', { cause: error });
  }
  return new StorageError('failed', { cause: error });
}

/**
 * Connects to the server and opens SFTP on it, checking its host key.
 *
 * @param config - The server's settings.
 * @param timeouts - The time limits.
 * @returns The connection.
 */
export function connectSftp(
  config: SftpStorageConfig,
  timeouts: SftpTimeouts,
): Promise<Connection> {
  return new Promise((resolve, reject) => {
    const client = new Client();
    let hostKeyRefused = false;
    let open = false;
    let closed = false;
    const closeListeners: (() => void)[] = [];
    /** Marks it ended, once, and tells whoever keeps it. */
    const markClosed = () => {
      if (!closed) {
        closed = true;
        closeListeners.splice(0).forEach((listener) => listener());
      }
    };
    // Kept for the connection's life: an `error` event without a listener would crash the server.
    client.on('error', (error) => {
      if (!open) {
        reject(connectionError(error, hostKeyRefused));
      }
    });
    // However it ends (here, by the server, or the network), whoever keeps it hears of it.
    client.on('close', markClosed);
    client.once('ready', () => {
      // Opening the SFTP channel has a time limit of its own: a server can stall after the handshake.
      let late = false;
      const timer = setTimeout(() => {
        late = true;
        client.end();
        reject(new StorageError('timed_out'));
      }, timeouts.call);
      client.sftp((error, sftp) => {
        clearTimeout(timer);
        if (late) {
          return;
        }
        if (error) {
          client.end();
          reject(new StorageError('failed', { cause: error }));
          return;
        }
        open = true;
        // The SFTP channel alone can end too: the connection is no use without it.
        sftp.once('close', () => {
          markClosed();
          client.end();
        });
        resolve({
          sftp,
          /** Ends the connection: ended from now on, whenever its socket closes. */
          end: () => {
            markClosed();
            client.end();
          },
          /**
           * Whether it has ended.
           *
           * @returns Whether it has.
           */
          get closed() {
            return closed;
          },
          /**
           * Calls a listener once it has ended.
           *
           * @param listener - What to call.
           */
          onClose: (listener) => {
            if (closed) {
              listener();
            } else {
              closeListeners.push(listener);
            }
          },
        });
      });
    });
    client.connect({
      host: config.host,
      port: config.port,
      username: config.username,
      password: config.password,
      privateKey: config.privateKey,
      readyTimeout: timeouts.connect,
      keepaliveInterval: KEEPALIVE.interval,
      keepaliveCountMax: KEEPALIVE.countMax,
      /**
       * Accepts only the configured host key.
       *
       * @param key - The server's host key.
       * @returns Whether to go on.
       */
      hostVerifier: (key: Buffer) => {
        const matches = sameFingerprint(hostKeyFingerprint(key), config.hostKey);
        hostKeyRefused = !matches;
        return matches;
      },
    });
  });
}

/**
 * A storage in a folder on an SFTP server. Its calls share the connection it
 * keeps (`sharedConnection`); `close` ends it once its uses are done.
 *
 * @param config - The server's settings.
 * @param timeouts - The time limits; the tests shorten them.
 * @param connect - Opens a connection; the tests watch it.
 * @param openReads - How many files it reads at once; the tests lower it.
 * @param readsEach - How many of them one person's reads may hold; the tests lower it.
 * @returns The storage.
 */
export default function sftpStorage(
  config: SftpStorageConfig,
  timeouts: SftpTimeouts = TIMEOUTS,
  connect: typeof connectSftp = connectSftp,
  openReads: number = OPEN_READS,
  readsEach: number = READS_EACH,
): FileStorage {
  const kept = sharedConnection(() => connect(config, timeouts), timeouts.keep);
  const reads = readSlots(openReads, readsEach);

  /**
   * Waits for a read slot, for a read that's in the app's own work (a job's session).
   *
   * @returns Frees the slot.
   */
  const slotForWork = () => reads.take(timeouts.call);

  /**
   * Runs one call on the kept connection, holding it for as long as the
   * call's result needs it (a file being read). A call that fails as the
   * connection does (it ran out of time, or the channel or the socket went:
   * `connectionFailed`) stops it being kept, so it ends once the reads still
   * on it are done; when the connection was kept from an earlier use (the
   * server restarted, or the network dropped it while it waited), the call
   * runs once more on a new one: every call here is safe to repeat (a look, a
   * read, a delete, the marker). A failure the server answers with, such as a
   * file that isn't there, leaves the connection kept and isn't repeated.
   *
   * @param work - The call.
   * @param holds - Whether the call's result holds the connection (a file being read).
   * @param slot - Gives the read slot for a file the call opens.
   * @returns What the call gives.
   */
  const run = async <T>(
    work: (calls: ReturnType<typeof callsOn>) => Promise<T>,
    holds: (result: T) => boolean = () => false,
    slot: () => Promise<() => void> = slotForWork,
  ): Promise<T> => {
    /**
     * Runs the call on a use of the connection.
     *
     * @param lease - The use.
     * @returns What the call gives.
     */
    const attempt = async (lease: Lease): Promise<T> => {
      let held = false;
      try {
        const result = await work(
          callsOn(config, timeouts, lease.connection, {
            timedOut: lease.discard,
            readEnded: lease.release,
            slot,
          }),
        );
        held = holds(result);
        return result;
      } finally {
        if (!held) {
          lease.release();
        }
      }
    };
    const first = await kept.lease();
    try {
      return await attempt(first);
    } catch (error) {
      if (!(first.connection.closed || connectionFailed(error))) {
        throw error;
      }
      first.discard();
      if (first.fresh) {
        throw error;
      }
      return attempt(await kept.lease());
    }
  };

  /**
   * Runs a call that reads a file for someone, in a read slot taken before
   * the call takes the connection, so a read that waits for its turn holds
   * no connection meanwhile (and never opens its file on one that was given
   * up on while it waited). The file takes the slot, freed once it's read; a
   * call that opens none (nothing there) frees it at once, and a second try
   * of the call takes another if the first used it up.
   *
   * @param reader - Who the read is for, held to their share of the slots.
   * @param work - The call.
   * @param holds - Whether the call's result holds the connection (a file being read).
   * @returns What the call gives.
   * @throws {StorageError} `busy` when no slot came free in time.
   */
  const read = async <T>(
    reader: string | undefined,
    work: (calls: ReturnType<typeof callsOn>) => Promise<T>,
    holds: (result: T) => boolean,
  ): Promise<T> => {
    let taken: (() => void) | null = await reads.take(timeouts.call, reader);
    try {
      return await run(work, holds, async () => {
        const mine = taken;
        taken = null;
        return mine ?? reads.take(timeouts.call, reader);
      });
    } finally {
      taken?.();
    }
  };

  /** Nothing: a connection of its own ends with its call, just after it runs out of time. */
  const endsWithTheCall = () => {};

  /**
   * Runs one call on a connection of its own, ended when it's done: an
   * upload, which may take minutes, so running out of time ends only its own
   * connection, never the reads that share the kept one. It isn't run again.
   *
   * @param work - The call.
   * @returns What the call gives.
   */
  const alone = async <T>(work: (calls: ReturnType<typeof callsOn>) => Promise<T>): Promise<T> => {
    const connection = await connect(config, timeouts);
    try {
      return await work(
        callsOn(config, timeouts, connection, { timedOut: endsWithTheCall, slot: slotForWork }),
      );
    } finally {
      connection.end();
    }
  };

  return {
    driver: 'sftp',

    /**
     * Stores a file, on a connection of its own.
     *
     * @param key - Where.
     * @param bytes - The file.
     * @returns When it's stored.
     */
    put: (key, bytes) => alone((calls) => calls.put(key, bytes)),

    /**
     * Reads a file; it holds the connection and a read slot until the read ends.
     *
     * @param key - Where.
     * @param reader - Who it's for, held to their share of the slots.
     * @returns The file, or `null` when it isn't there.
     */
    get: (key, reader) =>
      read(
        reader,
        (calls) => calls.get(key),
        (file) => file !== null,
      ),

    /**
     * Reads a part of a file; it holds the connection and a read slot until the read ends.
     *
     * @param key - Where.
     * @param range - The part.
     * @param reader - Who it's for, held to their share of the slots.
     * @returns The part, or `null` when the file isn't there.
     */
    getPart: (key, range, reader) =>
      read(
        reader,
        (calls) => calls.getPart(key, range),
        (part) => part !== null && !('unsatisfiable' in part),
      ),

    /**
     * Deletes a file.
     *
     * @param key - Where.
     * @returns When it's deleted.
     */
    delete: (key) => run((calls) => calls.delete(key)),

    /**
     * Writes the marker.
     *
     * @returns When it's there.
     */
    setUp: () => run((calls) => calls.setUp()),

    /**
     * Looks for the marker.
     *
     * @returns Whether it's there.
     */
    isSetUp: () => run((calls) => calls.isSetUp()),

    /**
     * Runs several calls on the kept connection, holding it until they're
     * done (a file read in a session must be read before it ends). Not run
     * again when the connection ends: a job's run tries again next time.
     *
     * @param work - The calls.
     * @returns What they return.
     */
    async session(work) {
      const lease = await kept.lease();
      try {
        const calls = callsOn(config, timeouts, lease.connection, {
          timedOut: lease.discard,
          slot: slotForWork,
        });
        const shared: FileStorage = {
          driver: 'sftp',
          put: calls.put,
          get: calls.get,
          getPart: calls.getPart,
          delete: calls.delete,
          setUp: calls.setUp,
          isSetUp: calls.isSetUp,
          /**
           * Runs more calls on the same connection.
           *
           * @param more - The calls.
           * @returns What they return.
           */
          session: (more) => more(shared),
          /** Nothing: the session's own storage ends the connection. */
          close: () => {},
        };
        return await work(shared);
      } finally {
        lease.release();
      }
    },

    /** Ends the kept connection once the calls and reads that hold it are done. */
    close() {
      kept.close();
    },
  };
}
