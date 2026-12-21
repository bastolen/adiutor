/**
 * @file Playwright global teardown of the upgrade test: removes the folder
 * it worked in, with the last release's code, its installed packages and the
 * seeded files. The database stays until the next run, so a failure can be
 * looked at.
 */
import { readFile, rm } from 'node:fs/promises';

import { RUNNER_FILE, UPGRADE_DIR } from './settings';

/** Removes the test's folder, unless it's another run's, which this one then never started on. */
export default async function globalTeardown(): Promise<void> {
  const runner = await readFile(RUNNER_FILE, 'utf8').catch(() => '');
  if (runner === String(process.pid)) {
    await rm(UPGRADE_DIR, { recursive: true, force: true });
  }
}
