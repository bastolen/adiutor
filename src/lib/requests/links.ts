/**
 * @file Related requests: the links the staff make between two requests,
 * which only the staff see (decision 0077). Free of zod and server code, so
 * the schema, the services and client components can all import it.
 */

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
