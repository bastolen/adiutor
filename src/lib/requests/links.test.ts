/**
 * @file Tests for the values of related and merged requests: what a `link`
 * and a `merge` entry record, the order a link's two requests are stored in,
 * and which merges are refused.
 */
import { describe, expect, it } from 'vitest';

import {
  isLinkChange,
  isMergeSide,
  LINK_CHANGES,
  linkPair,
  MERGE_SIDES,
  mayBeMerged,
  type MergeParty,
  mergeRefusal,
} from './links';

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

describe('merge sides', () => {
  it('are into and from', () => {
    expect(MERGE_SIDES).toEqual(['into', 'from']);
    expect(isMergeSide('from')).toBe(true);
  });

  it.each([['linked'], ['Into'], [''], [null]])('refuse %j', (value) => {
    expect(isMergeSide(value)).toBe(false);
  });
});

describe('mergeRefusal', () => {
  /**
   * A request that may take part in a merge, with what a test changes.
   *
   * @param values - What differs.
   * @returns The request.
   */
  const party = (values: Partial<MergeParty> = {}): MergeParty => ({
    id: 'r1',
    companyId: 'c1',
    status: 'in_progress',
    mergedIntoId: null,
    ...values,
  });

  it('lets a request that’s worked on merge into one of the same company, whatever its status', () => {
    expect(mergeRefusal(party(), party({ id: 'r2', status: 'done' }))).toBeNull();
    expect(
      mergeRefusal(party({ companyId: null }), party({ id: 'r2', companyId: null })),
    ).toBeNull();
  });

  it.each<[string, Partial<MergeParty>, Partial<MergeParty>, string]>([
    ['the request itself', {}, {}, 'self'],
    ['another company’s request', {}, { id: 'r2', companyId: 'c2' }, 'otherCompany'],
    ['an internal request', {}, { id: 'r2', companyId: null }, 'otherCompany'],
    ['a done duplicate', { status: 'done' }, { id: 'r2' }, 'closed'],
    ['a cancelled duplicate', { status: 'cancelled' }, { id: 'r2' }, 'closed'],
    ['a merged original', {}, { id: 'r2', status: 'cancelled', mergedIntoId: 'r3' }, 'target'],
  ])('refuses %s', (_name, duplicate, original, refusal) => {
    expect(mergeRefusal(party(duplicate), party(original))).toBe(refusal);
  });

  it('lets only a request that’s worked on be merged', () => {
    expect(mayBeMerged({ status: 'waiting' })).toBe(true);
    expect(mayBeMerged({ status: 'done' })).toBe(false);
  });
});
