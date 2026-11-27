/**
 * @file The SFTP driver's calls on one open connection (`callsOn`): looking
 * for a file, setting the folder up, storing, reading and deleting, each with
 * a time limit, and turning what the server answers into a storage error.
 * Which connection they run on, and when it's kept, ended or tried again, is
 * `sftp.ts`'s (decision 0059).
 */
import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { Readable } from 'node:stream';

import { type RangeRequest, resolveRange } from '@/lib/request/byte-range';
import type { SftpStorageConfig } from '@/lib/storage';

import { StorageError } from './errors';
import withIdleLimit from './idle-limit';
import { assertStorageKey } from './keys';
import { MARKER_FILE } from './local';
import type { ReadSlots } from './read-slots';
import type { Connection } from './sftp-connection';

/** The time limits, in milliseconds. */
export interface SftpTimeouts {
  /** For connecting and the SSH handshake. */
  connect: number;
  /** For each call but an upload (a look, a folder, a delete). */
  call: number;
  /** For an upload, which sends the whole file. */
  put: number;
  /** For each next piece of a file that's being read. */
  idle: number;
  /** How long the connection stays open once nothing uses it. */
  keep: number;
}

/** SFTP's status codes that matter here (`SSH_FX_*`). */
const NO_SUCH_FILE = 2;
const PERMISSION_DENIED = 3;

/** What the marker file says, for someone who finds it. */
const MARKER_TEXT =
  'This folder holds the files attached in Adiutor. Keep this file with them: without it, Adiutor refuses to keep, read or delete files here.\n';

/**
 * Whether an SFTP error has a status code.
 *
 * @param error - What a call failed with.
 * @param code - The code.
 * @returns Whether it's that code.
 */
function hasStatus(error: unknown, code: number): boolean {
  return (error as { code?: unknown } | undefined)?.code === code;
}

/**
 * The storage error for an SFTP call that failed.
 *
 * @param error - What it failed with.
 * @returns The storage error.
 */
function callError(error: unknown): StorageError {
  if (error instanceof StorageError) {
    return error;
  }
  if (hasStatus(error, NO_SUCH_FILE)) {
    return new StorageError('not_found', { cause: error });
  }
  if (hasStatus(error, PERMISSION_DENIED)) {
    return new StorageError('not_writable', { cause: error });
  }
  return new StorageError('failed', { cause: error });
}

/**
 * Runs an SFTP call with a time limit; past it, the call fails and its
 * connection is told (`timedOut`), which stops trusting it.
 *
 * @param ms - The time limit.
 * @param timedOut - Called when the call runs out of time.
 * @param run - Starts the call, given its callback.
 * @returns What the call gives.
 */
function call<T>(
  ms: number,
  timedOut: () => void,
  run: (done: (error: Error | null | undefined, value?: T) => void) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new StorageError('timed_out'));
      timedOut();
    }, ms);
    run((error, value) => {
      clearTimeout(timer);
      if (error) {
        reject(callError(error));
      } else {
        resolve(value as T);
      }
    });
  });
}

/**
 * Whether a call failed because its connection did, not because the server
 * answered no (a file that isn't there, a folder without the marker): it
 * timed out, or failed without one of SFTP's status codes (the channel or
 * the socket went).
 *
 * @param error - What the call failed with.
 * @returns Whether it did.
 */
export function connectionFailed(error: unknown): boolean {
  if (!(error instanceof StorageError)) {
    return false;
  }
  if (error.failure === 'timed_out') {
    return true;
  }
  return (
    error.failure === 'failed' &&
    typeof (error.cause as { code?: unknown } | undefined)?.code !== 'number'
  );
}

/**
 * Whether a path exists on the server.
 *
 * @param connection - The connection.
 * @param path - The path.
 * @param ms - The time limit.
 * @param timedOut - Called when the look runs out of time.
 * @returns Its size when it's there, else `null`.
 */
async function sizeOf(
  connection: Connection,
  path: string,
  ms: number,
  timedOut: () => void,
): Promise<number | null> {
  try {
    const stats = await call<{ size: number }>(ms, timedOut, (done) =>
      connection.sftp.stat(path, done),
    );
    return stats.size;
  } catch (error) {
    if (error instanceof StorageError && error.failure === 'not_found') {
      return null;
    }
    throw error;
  }
}

/**
 * The storage's calls on one connection.
 *
 * @param config - The server's settings.
 * @param timeouts - The time limits.
 * @param connection - The connection.
 * @param hooks - What the calls tell their caller.
 * @param hooks.timedOut - Called when a call on the connection runs out of time.
 * @param hooks.readEnded - Called once a file that's read stops being read (a single call lets go
 *   of the connection then); none for a session's calls, which hold it until the session ends.
 * @param hooks.reads - The storage's read slots: a file is opened only once one is free.
 * @returns The calls.
 */
export function callsOn(
  config: SftpStorageConfig,
  timeouts: SftpTimeouts,
  connection: Connection,
  {
    timedOut,
    readEnded,
    reads,
  }: { timedOut: () => void; readEnded?: () => void; reads: ReadSlots },
) {
  const marker = posix.join(config.dir, MARKER_FILE);

  /**
   * Whether a path is there, on this connection.
   *
   * @param path - The path.
   * @returns Its size when it's there, else `null`.
   */
  const look = (path: string) => sizeOf(connection, path, timeouts.call, timedOut);

  /**
   * A file's path, for a key this module made.
   *
   * @param key - The key.
   * @returns Its path under the folder.
   */
  const pathOf = (key: string) => {
    assertStorageKey(key);
    return posix.join(config.dir, key);
  };

  /**
   * Opens a file for reading once one of the storage's read slots is free
   * (waiting at most a call's time limit, else `busy`), and frees the slot
   * once the read ends, fails, is cancelled or stops being read.
   *
   * @param path - The file's path.
   * @param part - The bytes to read; the whole file without one.
   * @param part.start - The first byte.
   * @param part.end - The last byte, included.
   * @returns The file's stream.
   */
  const openRead = async (path: string, part?: { start: number; end: number }) => {
    const free = await reads.take(timeouts.call);
    let source: ReadableStream<Uint8Array>;
    try {
      source = Readable.toWeb(
        connection.sftp.createReadStream(path, part),
      ) as ReadableStream<Uint8Array>;
    } catch (error) {
      free();
      throw callError(error);
    }
    return withIdleLimit(source, timeouts.idle, () => {
      free();
      readEnded?.();
    });
  };

  /** Refuses to go on in a folder without the marker. */
  const assertMarked = async () => {
    if ((await look(marker)) === null) {
      throw new StorageError('not_set_up');
    }
  };

  /**
   * Makes the folders under the storage's folder down to a file's, where they're missing.
   *
   * @param path - The file's path.
   */
  const makeFolders = async (path: string) => {
    const parts = posix.relative(config.dir, posix.dirname(path)).split('/');
    let folder = config.dir;
    for (const part of parts) {
      folder = posix.join(folder, part);
      // One after another: each folder needs the one above it.
      // eslint-disable-next-line no-await-in-loop -- each folder needs its parent first
      if ((await look(folder)) === null) {
        const made = folder;
        // eslint-disable-next-line no-await-in-loop -- each folder needs its parent first
        await call(timeouts.call, timedOut, (done) => connection.sftp.mkdir(made, done));
      }
    }
  };

  return {
    /** Writes the marker unless it's there. */
    async setUp() {
      if ((await look(marker)) === null) {
        await call(timeouts.call, timedOut, (done) =>
          connection.sftp.writeFile(marker, MARKER_TEXT, done),
        );
      }
    },

    /**
     * Whether the folder has the marker.
     *
     * @returns Whether it has.
     */
    async isSetUp() {
      return (await look(marker)) !== null;
    },

    /**
     * Stores a file, in a folder with the marker: beside its place first,
     * then renamed into it, so nobody reads half a file.
     *
     * @param key - Where.
     * @param bytes - The file.
     */
    async put(key: string, bytes: Uint8Array<ArrayBuffer>) {
      const path = pathOf(key);
      await assertMarked();
      await makeFolders(path);
      const temporary = `${path}.${randomUUID()}.tmp`;
      try {
        await call(timeouts.put, timedOut, (done) =>
          connection.sftp.writeFile(
            temporary,
            Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
            done,
          ),
        );
        await call(timeouts.call, timedOut, (done) =>
          connection.sftp.rename(temporary, path, done),
        );
      } catch (error) {
        // Nothing finds a temporary file later: it goes now, if the connection still can.
        await call(timeouts.call, timedOut, (done) =>
          connection.sftp.unlink(temporary, done),
        ).catch(() => {});
        throw error;
      }
    },

    /**
     * Reads a file. A single call holds the connection until the file's
     * stream ends or is cancelled.
     *
     * @param key - Where.
     * @returns The file and its size, or `null` when it isn't there.
     */
    async get(key: string) {
      const path = pathOf(key);
      await assertMarked();
      const size = await look(path);
      if (size === null) {
        return null;
      }
      return { body: await openRead(path), size };
    },

    /**
     * Reads a part of a file. A single call holds the connection until the
     * part's stream ends or is cancelled.
     *
     * @param key - Where.
     * @param range - The part.
     * @returns The part, or `null` when the file isn't there.
     */
    async getPart(key: string, range: RangeRequest) {
      const path = pathOf(key);
      await assertMarked();
      const size = await look(path);
      if (size === null) {
        return null;
      }
      const part = resolveRange(range, size);
      if (!part) {
        // Nothing is read, so a single call lets go of the connection at once (`run`'s `holds`).
        return { unsatisfiable: true as const, total: size };
      }
      return {
        body: await openRead(path, { start: part.start, end: part.end }),
        ...part,
        total: size,
      };
    },

    /**
     * Deletes a file; one that isn't there counts as deleted.
     *
     * @param key - Where.
     */
    async delete(key: string) {
      const path = pathOf(key);
      await assertMarked();
      try {
        await call(timeouts.call, timedOut, (done) => connection.sftp.unlink(path, done));
      } catch (error) {
        if (!(error instanceof StorageError && error.failure === 'not_found')) {
          throw error;
        }
      }
    },
  };
}
