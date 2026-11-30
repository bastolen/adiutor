/**
 * @file Global setup of the documentation's screenshots: creates and
 * migrates the `adiutor_docs` database, then fills it with the docs flavour
 * of the development seed (`pnpm db:seed --docs`: staff "Adiutor", companies
 * "Adiutor Alpha"…, addresses `@adiutor.dev`), so every run pictures the same
 * people and requests. The development and test databases are never touched.
 */
import { execFileSync } from 'node:child_process';
import { rm } from 'node:fs/promises';

import devSeedRefusal from '../../src/lib/dev-seed-guard';
import prepareTestDatabase from '../../tests/database/prepare-database';
import {
  docsDatabaseUrl,
  SCREENSHOTS_BASE_URL,
  SCREENSHOTS_OUTBOX_DIR,
  screenshotsEnvironment,
} from './settings';

/**
 * Prepares the database, seeds it, with the emails the seed sends going to
 * the outbox, and draws the seeded files' previews. Before it creates anything, it asks the seed's own guard about
 * this computer's settings (`NODE_ENV` and `BETTER_AUTH_URL` from `.env`, not
 * the screenshots' own address), so it never creates a database on another
 * computer or seeds anything on a server.
 *
 * @throws {Error} When the seed's guard refuses.
 */
export default async function globalSetup(): Promise<void> {
  const databaseUrl = docsDatabaseUrl();
  const refusal = devSeedRefusal({
    nodeEnv: process.env.NODE_ENV,
    databaseUrl,
    authUrl: process.env.BETTER_AUTH_URL ?? SCREENSHOTS_BASE_URL,
  });
  if (refusal !== null) {
    throw new Error(refusal);
  }
  await prepareTestDatabase(databaseUrl);
  await rm(SCREENSHOTS_OUTBOX_DIR, { recursive: true, force: true });
  const environment = { ...process.env, ...screenshotsEnvironment() };
  execFileSync(
    process.execPath,
    ['--env-file-if-exists=.env', '--import', 'tsx', 'scripts/seed-dev.ts', '--docs', '--yes'],
    { stdio: 'inherit', env: environment },
  );
  // The seed stores its files without previews, as the previews job would find them; it draws
  // them now, so the files' tiles show what an upload's would.
  execFileSync(
    process.execPath,
    [
      '--env-file-if-exists=.env',
      '--import',
      'tsx',
      'scripts/jobs.ts',
      'run',
      'attachment-previews',
    ],
    { stdio: 'inherit', env: environment },
  );
}
