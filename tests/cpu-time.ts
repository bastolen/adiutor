/**
 * @file The CPU time a piece of work takes, for the tests of how fast
 * something is. They measure the CPU time of the test's own thread, never
 * the wall clock: on a busy machine the wall clock also counts the time
 * the test waits for a processor, which made the same work four to ten
 * times as long under load, where its CPU time grew less than twice.
 */

/**
 * Does some work and measures the CPU time it took on this thread (the
 * time spent running it, in user and system code), whatever the rest of
 * the machine is doing meanwhile. For synchronous work only: what a
 * promise does after the work returns, or another thread does for it,
 * isn't counted.
 *
 * @param work - The work.
 * @returns What the work returned, and its CPU time in milliseconds.
 */
export default function cpuTimeOf<T>(work: () => T): { result: T; ms: number } {
  const started = process.threadCpuUsage();
  const result = work();
  const { user, system } = process.threadCpuUsage(started);
  return { result, ms: (user + system) / 1000 };
}
