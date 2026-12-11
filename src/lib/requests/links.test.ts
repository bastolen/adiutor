/**
 * @file Tests for the values of related requests: what a `link` entry
 * records, and the order a link's two requests are stored in.
 */
import { describe, expect, it } from 'vitest';

import { isLinkChange, LINK_CHANGES, linkPair } from './links';

describe('link changes', () => {
  it('are linked and unlinked', () => {
    expect(LINK_CHANGES).toEqual(['linked', 'unlinked']);
    expect(isLinkChange('linked')).toBe(true);
  });

  it.each([['added'], ['Linked'], [''], [null], [1]])('refuse %j', (value) => {
    expect(isLinkChange(value)).toBe(false);
  });
});

describe('linkPair', () => {
  const lower = '0193a0c0-0000-7000-8000-000000000001';
  const higher = '0193a0c0-0000-7000-8000-000000000002';

  it('puts the lower ID first, whichever way round it is given', () => {
    expect(linkPair(lower, higher)).toEqual([lower, higher]);
    expect(linkPair(higher, lower)).toEqual([lower, higher]);
  });
});
