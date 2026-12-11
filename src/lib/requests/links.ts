/**
 * @file Related and merged requests (decision 0077): the links the staff make
 * between two requests, which only the staff see, and the rules for merging
 * a duplicate into the request it repeats. Free of zod and server code, so
 * the schema, the services and client components can all import it.
 */
import { isClosedStatus, type RequestStatus } from './values';

/**
 * What a `link` entry records about the other request it names: that the
 * two were linked, or that their link was removed. Stored as the entry's new
 * value; both requests get an entry.
 */
export const LINK_CHANGES = ['linked', 'unlinked'] as const;

/** One change of a request's links. */
export type LinkChange = (typeof LINK_CHANGES)[number];

/**
 * Whether a value is a change of a request's links.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link LINK_CHANGES}.
 */
export function isLinkChange(value: unknown): value is LinkChange {
  return (LINK_CHANGES as readonly unknown[]).includes(value);
}

/**
 * The two requests of a link in the order they're stored: the one with the
 * lower ID first, so a pair has one row however it was linked.
 *
 * @param a - One request's ID.
 * @param b - The other's.
 * @returns The pair, lower ID first.
 */
export function linkPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

/**
 * What a `merge` entry records about the other request it names: on the
 * duplicate, that it was merged `into` the other; on the original, that the
 * other was merged into it (`from`). Stored as the entry's new value.
 */
export const MERGE_SIDES = ['into', 'from'] as const;

/** Which side of a merge a request was. */
export type MergeSide = (typeof MERGE_SIDES)[number];

/**
 * Whether a value is a side of a merge.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link MERGE_SIDES}.
 */
export function isMergeSide(value: unknown): value is MergeSide {
  return (MERGE_SIDES as readonly unknown[]).includes(value);
}

/** What a request needs to know of itself to take part in a merge. */
export interface MergeParty {
  /** Its ID. */
  id: string;
  /** Its company; `null` for an internal request. */
  companyId: string | null;
  /** Its status. */
  status: RequestStatus;
  /** The request it was merged into, while it's merged. */
  mergedIntoId: string | null;
}

/**
 * Why a merge is refused: the duplicate is the original itself (`self`),
 * they belong to different companies, or one is internal and the other not
 * (`otherCompany`), the duplicate is done or cancelled, merged ones too
 * (`closed`: merged as cancelled, only one that's worked on counts as
 * cancelled in Reports), or the original was itself merged (`target`).
 */
export type MergeRefusal = 'self' | 'otherCompany' | 'closed' | 'target';

/**
 * Whether a request may be merged into another one: it's still worked on,
 * so being merged cancels it.
 *
 * @param duplicate - The request.
 * @param duplicate.status - Its status.
 * @returns Whether it may.
 */
export function mayBeMerged(duplicate: Pick<MergeParty, 'status'>): boolean {
  return !isClosedStatus(duplicate.status);
}

/**
 * Why a duplicate may not be merged into an original, if it may not.
 *
 * @param duplicate - The request to merge.
 * @param original - The request it repeats.
 * @returns The refusal, or `null` when the merge may go ahead.
 */
export function mergeRefusal(duplicate: MergeParty, original: MergeParty): MergeRefusal | null {
  if (duplicate.id === original.id) {
    return 'self';
  }
  if (duplicate.companyId !== original.companyId) {
    return 'otherCompany';
  }
  if (!mayBeMerged(duplicate)) {
    return 'closed';
  }
  return original.mergedIntoId === null ? null : 'target';
}
