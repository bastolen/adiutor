/**
 * @file Tests for a storage's read slots: up to their number at once, the
 * rest waiting their turn for a freed one, and `busy` for a read that waits
 * too long.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StorageError } from './errors';
import readSlots from './read-slots';

/** How long a read waits for a slot in these tests. */
const WAIT = 1_000;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * Whether a promise has settled by now.
 *
 * @param promise - The promise.
 * @returns Whether it has.
 */
async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  promise.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  await vi.advanceTimersByTimeAsync(0);
  return done;
}

describe('readSlots', () => {
  it('gives a slot at once while fewer reads than its number are open', async () => {
    const slots = readSlots(2);
    const first = slots.take(WAIT);
    const second = slots.take(WAIT);
    expect(await settled(first)).toBe(true);
    expect(await settled(second)).toBe(true);
  });

  it('has a read wait once every slot is taken, and gives it the slot freed', async () => {
    const slots = readSlots(1);
    const free = await slots.take(WAIT);
    const waiting = slots.take(WAIT);
    expect(await settled(waiting)).toBe(false);
    free();
    expect(await settled(waiting)).toBe(true);
  });

  it('serves waiting reads in the order they asked', async () => {
    const slots = readSlots(1);
    const free = await slots.take(WAIT);
    const served: string[] = [];
    const first = slots.take(WAIT).then((freeFirst) => {
      served.push('first');
      return freeFirst;
    });
    const second = slots.take(WAIT).then((freeSecond) => {
      served.push('second');
      return freeSecond;
    });
    free();
    (await first)();
    (await second)();
    expect(served).toEqual(['first', 'second']);
  });

  it('fails a read as busy when no slot comes free in time, and gives it none later', async () => {
    const slots = readSlots(1);
    const free = await slots.take(WAIT);
    const late = slots.take(WAIT);
    const refused = expect(late).rejects.toEqual(new StorageError('busy'));
    await vi.advanceTimersByTimeAsync(WAIT);
    await refused;
    // The slot it waited for goes back to the free ones, not to the read that gave up.
    free();
    expect(await settled(slots.take(WAIT))).toBe(true);
    expect(await settled(slots.take(WAIT))).toBe(false);
  });

  it('frees a slot once, however often it is freed', async () => {
    const slots = readSlots(1);
    const free = await slots.take(WAIT);
    free();
    free();
    await slots.take(WAIT);
    expect(await settled(slots.take(WAIT))).toBe(false);
  });
});
