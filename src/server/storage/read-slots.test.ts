/**
 * @file Tests for a storage's read slots: up to their number at once and a
 * share of them for each reader, the rest waiting their turn for a freed one,
 * and `busy` for a read that waits too long or finds too many waiting.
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
    const slots = readSlots(2);
    const free = await slots.take(WAIT);
    await slots.take(WAIT);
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

  it('holds each reader to their share, and serves the others meanwhile', async () => {
    const slots = readSlots(4, 2);
    await slots.take(WAIT, 'ann');
    const freeAnn = await slots.take(WAIT, 'ann');
    const third = slots.take(WAIT, 'ann');
    expect(await settled(third)).toBe(false);
    // Someone else, and the app's own work, still get the slots that are free.
    expect(await settled(slots.take(WAIT, 'pat'))).toBe(true);
    expect(await settled(slots.take(WAIT))).toBe(true);
    // Ann's waiting read gets the slot one of her own reads frees.
    freeAnn();
    expect(await settled(third)).toBe(true);
  });

  it('passes over a waiting reader at their share for one who may take the slot freed', async () => {
    const slots = readSlots(2, 1);
    const freeAnn = await slots.take(WAIT, 'ann');
    const freePat = await slots.take(WAIT, 'pat');
    const annAgain = slots.take(WAIT, 'ann');
    const sam = slots.take(WAIT, 'sam');
    freePat();
    expect(await settled(sam)).toBe(true);
    expect(await settled(annAgain)).toBe(false);
    freeAnn();
    expect(await settled(annAgain)).toBe(true);
  });

  it('refuses as busy at once once as many reads wait as there are slots', async () => {
    const slots = readSlots(2);
    await slots.take(WAIT, 'ann');
    await slots.take(WAIT, 'pat');
    const waiting = [slots.take(WAIT, 'sam'), slots.take(WAIT, 'kim')];
    await expect(slots.take(WAIT, 'lee')).rejects.toEqual(new StorageError('busy'));
    expect(await settled(Promise.race(waiting))).toBe(false);
  });

  it('refuses a reader as busy at once with a share’s worth of reads waiting', async () => {
    const slots = readSlots(8, 1);
    await slots.take(WAIT, 'ann');
    const waiting = slots.take(WAIT, 'ann');
    await expect(slots.take(WAIT, 'ann')).rejects.toEqual(new StorageError('busy'));
    expect(await settled(waiting)).toBe(false);
    expect(await settled(slots.take(WAIT, 'pat'))).toBe(true);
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
