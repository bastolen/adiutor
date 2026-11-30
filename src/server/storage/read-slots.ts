/**
 * @file How many files a storage reads at once. Every file an SFTP storage
 * reads holds a file handle in the one `sftp-server` process its kept
 * connection runs (decision 0059), so each read takes one of a fixed number
 * of slots, and each person a share of them at most, so one person can't
 * take them all. A read with no slot it may take waits its turn for a freed
 * one, and past its wait it fails as `busy`: the connection itself is fine,
 * so it isn't given up on, and the read isn't tried again. Waiting is
 * limited too: once as many reads wait as there are slots, or a person has
 * a share's worth waiting, a read fails as `busy` at once.
 */
import { StorageError } from './errors';

/** A storage's read slots. */
export interface ReadSlots {
  /**
   * Takes a slot, at once when one is free (and the reader is under their
   * share), else once one is freed, in the order they were asked for.
   *
   * @param waitMs - How long to wait for one.
   * @param reader - Who the read is for (a person's ID), held to their share; none for the
   *   app's own work (a job), held to the slots alone.
   * @returns Frees the slot; only its first call counts.
   * @throws {StorageError} `busy` when no slot came free in time, or too many reads wait.
   */
  take(waitMs: number, reader?: string): Promise<() => void>;
}

/** A read that waits for a slot. */
interface Waiter {
  /** Who it's for. */
  reader: string | undefined;
  /** Hands it a slot. */
  resolve: (free: () => void) => void;
  /** Ends its wait. */
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Read slots for a storage.
 *
 * @param size - How many reads may be open at once, and how many may wait.
 * @param share - How many of them one reader may hold, and have waiting.
 * @returns The slots.
 */
export default function readSlots(size: number, share: number = size): ReadSlots {
  let taken = 0;
  /** How many slots each reader holds. */
  const held = new Map<string, number>();
  const waiting: Waiter[] = [];

  /**
   * How many of a reader's reads are waiting.
   *
   * @param reader - The reader.
   * @returns How many.
   */
  const waitingFor = (reader: string) =>
    waiting.filter((waiter) => waiter.reader === reader).length;

  /**
   * Whether a read may take a slot now.
   *
   * @param reader - Who it's for.
   * @returns Whether it may.
   */
  const mayTake = (reader: string | undefined) =>
    taken < size && (reader === undefined || (held.get(reader) ?? 0) < share);

  /**
   * Hands a read a slot.
   *
   * @param reader - Who it's for.
   * @returns Frees the slot, once.
   */
  const give = (reader: string | undefined): (() => void) => {
    taken += 1;
    if (reader !== undefined) {
      held.set(reader, (held.get(reader) ?? 0) + 1);
    }
    let freed = false;
    return () => {
      if (freed) {
        return;
      }
      freed = true;
      taken -= 1;
      if (reader !== undefined) {
        const left = (held.get(reader) ?? 1) - 1;
        if (left > 0) {
          held.set(reader, left);
        } else {
          held.delete(reader);
        }
      }
      // eslint-disable-next-line @typescript-eslint/no-use-before-define -- serve and give call each other
      serve();
    };
  };

  /**
   * Hands freed slots to the reads that have waited longest and may take one
   * now (a reader at their share waits for one of their own to end).
   */
  function serve() {
    for (let at = 0; at < waiting.length && taken < size;) {
      const waiter = waiting[at];
      if (waiter && mayTake(waiter.reader)) {
        waiting.splice(at, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(give(waiter.reader));
      } else {
        at += 1;
      }
    }
  }

  /**
   * Stops a read waiting, once its wait is over.
   *
   * @param waiter - The read.
   */
  const giveUp = (waiter: Waiter) => {
    const at = waiting.indexOf(waiter);
    if (at >= 0) {
      waiting.splice(at, 1);
    }
  };

  return {
    /**
     * Takes a slot.
     *
     * @param waitMs - How long to wait for one.
     * @param reader - Who the read is for.
     * @returns Frees it.
     */
    take(waitMs, reader) {
      if (mayTake(reader)) {
        return Promise.resolve(give(reader));
      }
      if (waiting.length >= size || (reader !== undefined && waitingFor(reader) >= share)) {
        return Promise.reject(new StorageError('busy'));
      }
      return new Promise((resolve, reject) => {
        const waiter: Waiter = {
          reader,
          resolve,
          timer: setTimeout(() => {
            giveUp(waiter);
            reject(new StorageError('busy'));
          }, waitMs),
        };
        waiting.push(waiter);
      });
    },
  };
}
