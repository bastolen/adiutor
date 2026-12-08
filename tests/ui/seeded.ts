/**
 * @file Random numbers that are the same on every run, for tests that
 * generate the texts they compare.
 */

/**
 * A generator of numbers from 0 to 1 that gives the same ones for the same
 * seed (Park and Miller's minimal standard generator).
 *
 * @param seed - The seed, from 1 to 2,147,483,646.
 * @returns The generator.
 */
export default function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}
