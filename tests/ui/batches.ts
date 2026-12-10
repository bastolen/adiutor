/**
 * @file Generated cases in batches, for the tests that compare hundreds or
 * thousands of them: each batch is a test of its own, so none comes near
 * Vitest's time limit on a busy machine.
 */

/**
 * Generated cases in batches, each with the numbers of its first and last
 * case (counted from 1), for `it.each` with a name like `'… %i to %i'`.
 *
 * @param cases - The cases, in order.
 * @param size - How many cases a batch holds.
 * @returns The batches, in order.
 */
export default function inBatches<T>(
  cases: readonly T[],
  size: number,
): [first: number, last: number, batch: T[]][] {
  return Array.from({ length: Math.ceil(cases.length / size) }, (_, index) => {
    const batch = cases.slice(index * size, (index + 1) * size);
    return [index * size + 1, index * size + batch.length, batch];
  });
}
