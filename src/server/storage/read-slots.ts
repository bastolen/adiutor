/**
 * @file How many files a storage reads at once. Every file an SFTP storage
 * reads holds a file handle in the one `sftp-server` process its kept
 * connection runs (decision 0059), so each read takes one of a fixed number
 * of slots. Once they're all taken, a read waits its turn for a freed one,
 * and past its wait it fails as `busy`: the connection itself is fine, so
 * it isn't given up on, and the read isn't tried again.
 */
import { StorageError } from './errors';

/** A storage's read slots. */
export interface ReadSlots {
  /**
   * Takes a slot, at once when one is free, else once one is freed, in the
   * order they were asked for.
   *
   * @param waitMs - How long to wait for one.
   * @returns Frees the slot; only its first call counts.
   * @throws {StorageError} `busy` when no slot came free in time.
   */
  take(waitMs: number): Promise<() => void>;
}

/** A read that waits for a slot. */
interface Waiter {
  /** Hands it a slot. */
  resolve: (free: () => void) => void;
  /** Ends its wait. */
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Read slots for a storage.
 *
 * @param size - How many reads may be open at once.
 * @returns The slots.
 */
export default function readSlots(size: number): ReadSlots {
  let taken = 0;
  const waiting: Waiter[] = [];

  /**
   * A way to free a taken slot once: the slot goes straight to the read
   * that has waited longest, else back to the free ones.
   *
   * @returns Frees the slot.
   */
  const freer = (): (() => void) => {
    let freed = false;
    return () => {
      if (freed) {
        return;
      }
      freed = true;
      const next = waiting.shift();
      if (next) {
        clearTimeout(next.timer);
        next.resolve(freer());
      } else {
        taken -= 1;
      }
    };
  };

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
     * @returns Frees it.
     */
    take(waitMs) {
      if (taken < size) {
        taken += 1;
        return Promise.resolve(freer());
      }
      return new Promise((resolve, reject) => {
        const waiter: Waiter = {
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
