/**
 * @file Setup for every integration test file (`setupFiles` of the
 * `integration` project in `vitest.config.mts`): swaps the app's database
 * module (`@/db`) for one whose client uses the test database, so code that
 * imports the client directly (the Better Auth hooks, the guards,
 * `auth.handler` flows) never reads or writes the development database, and
 * closes that client after the file's tests. It also fails a test, or the
 * file's hooks, that ran two queries at once on one connection
 * (`tests/database/one-query-at-a-time.ts`): a transaction runs one query at
 * a time.
 */
import { afterAll, afterEach, inject, vi } from 'vitest';

import watchForOverlappingQueries from '../database/one-query-at-a-time';

vi.mock('@/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/db')>();
  return { ...actual, db: actual.createDatabase(inject('databaseUrl')) };
});

/** The queries noted on a busy connection since the last check. */
const takeOverlappingQueries = watchForOverlappingQueries();

/**
 * Throws when a query was started on a connection that was still busy with
 * another, naming where each came from.
 *
 * @param during - What ran them: the test, or the file's hooks.
 * @param stacks - Where each such query was started, as taken from
 *   `takeOverlappingQueries`.
 */
function assertOneQueryAtATime(during: string, stacks: string[]): void {
  if (stacks.length > 0) {
    throw new Error(
      `${during} started ${stacks.length} quer${stacks.length === 1 ? 'y' : 'ies'} on a database connection that was still running another. A transaction runs one query at a time (pg 9 refuses the second): await them one after the other, not with Promise.all. Started from:\n\n${stacks.join('\n\n')}`,
    );
  }
}

afterEach(() => {
  assertOneQueryAtATime('This test or the hooks before it', takeOverlappingQueries());
});

afterAll(async () => {
  // Taken before the pool closes, and reported even when closing it fails.
  const stacks = takeOverlappingQueries();
  const app = await import('@/db');
  try {
    await app.db.$client.end();
  } finally {
    assertOneQueryAtATime("The file's hooks", stacks);
  }
});
