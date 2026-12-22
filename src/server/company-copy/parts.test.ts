/** @file Unit tests for dividing a copy over the parts it's downloaded in. */
import { describe, expect, it } from 'vitest';

import placeInParts from './parts';

const START = { parts: 1, partSize: 0, size: 0 };

/**
 * An attached file of a size.
 *
 * @param size - Its size in bytes.
 * @returns The entry.
 */
const file = (size: number) => ({ path: `${size}`, attachmentId: `${size}`, size });

describe('placeInParts', () => {
  it('fills a part before it starts the next, and gives a larger file its own', () => {
    const { placed, so } = placeInParts(
      [file(60), file(40), file(1), file(500), file(5)],
      START,
      100,
    );
    expect(placed.map(({ part }) => part)).toEqual([1, 1, 2, 3, 4]);
    expect(so).toEqual({ parts: 4, partSize: 5, size: 606 });
  });

  it('starts with a file larger than a part in the first', () => {
    expect(placeInParts([file(500)], START, 100).placed[0]?.part).toBe(1);
  });

  it('keeps the texts in the first part, also once there are more', () => {
    const text = { path: 'people.json', content: 'é' };
    const { placed, so } = placeInParts([text], { parts: 3, partSize: 10, size: 210 }, 100);
    expect(placed[0]?.part).toBe(1);
    expect(so).toEqual({ parts: 3, partSize: 10, size: 212 });
  });
});
