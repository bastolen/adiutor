/**
 * @file Attaches the sample files to the sample requests in the local
 * development database as it is, without seeding it again
 * (`scripts/sample-attachments/`): for data seeded before the samples had
 * files, or a storage chosen after seeding. It stores them in the storage
 * attachments go to now (the server's environment, else the Integrations tab
 * of Settings) and changes no settings, so attaching stays as it was.
 *
 * Usage: `pnpm db:seed:attachments`, or `pnpm db:seed:attachments --docs` for
 * data seeded with `pnpm db:seed --docs` (it looks for the requests by the
 * names of the flavour it's given). Safe to run again: files already there
 * are left alone, and those missing from the storage are stored again. It
 * refuses the databases the seed refuses (`src/lib/dev-seed-guard.ts`): only
 * a local development database, never a test database or production.
 */
import { parseArgs } from 'node:util';

import { db } from '../src/db';
import devSeedRefusal from '../src/lib/dev-seed-guard';
import { env } from '../src/lib/env';
import { activeStorage, type FileStorage, StorageError } from '../src/server/storage';
import runScript from './run-script';
import attachSampleFiles, {
  noStorageMessage,
  type SampleAttachmentsSummary,
  summaryLines,
} from './sample-attachments';
import { DOCS_SEED_NAMES, type SeedNames, TEST_SEED_NAMES } from './seed-names';

/**
 * Attaches the sample files, turning a storage that refuses them into a
 * message for the developer.
 *
 * @param storage - The storage files go to.
 * @param names - The names of the seeded data to attach the files to.
 * @returns What it did, or `null` when the storage refused (with the reason printed).
 */
async function attachOrExplain(
  storage: FileStorage,
  names: SeedNames,
): Promise<SampleAttachmentsSummary | null> {
  try {
    return await attachSampleFiles(db, storage, names);
  } catch (error) {
    if (!(error instanceof StorageError)) {
      throw error;
    }
    console.error(
      `The storage refused the sample files (${error.failure}). A folder that was deleted, or never set up, needs setting up again on the Integrations tab of Settings, or a new seed.`,
    );
    return null;
  }
}

/**
 * Attaches the sample files, after the same checks as the seed.
 *
 * @returns The process exit code: 1 when it may not run, there's no storage, the storage refuses,
 *   or no sample text was found.
 */
async function main(): Promise<number> {
  const { values } = parseArgs({ options: { docs: { type: 'boolean', default: false } } });
  const names = values.docs ? DOCS_SEED_NAMES : TEST_SEED_NAMES;
  const refusal = devSeedRefusal({
    nodeEnv: env.NODE_ENV,
    databaseUrl: env.DATABASE_URL,
    authUrl: env.BETTER_AUTH_URL,
  });
  if (refusal) {
    console.error(refusal);
    return 1;
  }
  const storage = await activeStorage(db);
  if (!storage) {
    console.error(noStorageMessage(env));
    return 1;
  }
  const summary = await attachOrExplain(storage, names);
  if (!summary) {
    return 1;
  }
  for (const line of summaryLines(summary)) {
    console.info(line);
  }
  if (summary.added + summary.alreadyThere + summary.restored === 0) {
    console.error(
      `None of the sample requests is there. Seed first: pnpm db:seed ${values.docs ? '--docs ' : ''}--yes.`,
    );
    return 1;
  }
  return 0;
}

runScript(main);
