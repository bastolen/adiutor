/**
 * @file Prepares the upgrade test (`playwright.upgrade.config.ts`) as an
 * operator's upgrade goes: the last release makes a database and fills it
 * with its own development seed, then this code's `pnpm db:migrate` upgrades
 * it. Playwright starts the app after it, and doesn't when it fails.
 *
 * The last release is the newest version tag this commit builds on, so it
 * moves with every release. On a release's own pull request that's still the
 * release before it. It's unpacked from Git in a temporary folder and
 * installed there with its own lockfile, so the data is written by the code
 * operators ran, not by a copy that has to be kept up to date.
 *
 * It notes what the database held before the upgrade: a request the spec
 * looks for (`before.json`), and every table's number of rows, which no
 * migration may lower.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { Client } from 'pg';

import databaseAddress from '../../src/lib/database-address';
import { firstRow } from '../../src/lib/defined';
import {
  BEFORE_FILE,
  type BeforeUpgrade,
  RUNNER_FILE,
  UPGRADE_DATABASE,
  UPGRADE_DIR,
} from './settings';

/**
 * Tables that a migration since the last release empties, shrinks, renames or
 * removes on purpose, each with a comment on why. Empty it again once a
 * release has that migration.
 */
const MAY_LOSE_ROWS: readonly string[] = [];

/** Where the last release's code goes. */
const RELEASE_DIR = path.join(UPGRADE_DIR, 'release');

/**
 * The database to fill and upgrade: `DATABASE_URL`, as the configuration
 * gives it to the server's command (`upgradeEnvironment`). Everything here
 * deletes or changes it, so any other database is refused.
 *
 * @returns The PostgreSQL connection string.
 * @throws {Error} When it names another database than the test's own.
 */
function databaseUrl(): string {
  const url = process.env.DATABASE_URL ?? '';
  if (url === '' || databaseAddress(url).database !== UPGRADE_DATABASE) {
    throw new Error(
      `Run \`pnpm test:upgrade\`: this only touches the database ${UPGRADE_DATABASE}.`,
    );
  }
  return url;
}

/**
 * Runs a command with the environment the server gets too, showing what it
 * prints.
 *
 * @param command - The program.
 * @param args - Its arguments.
 * @param cwd - The folder to run it in.
 */
function run(command: string, args: string[], cwd: string): void {
  execFileSync(command, args, {
    cwd,
    stdio: 'inherit',
    // Husky's install step needs a Git checkout, which the unpacked release isn't.
    env: { ...process.env, HUSKY: '0' },
  });
}

/**
 * Finds the last release: the newest version tag this commit builds on. A
 * tag on this very commit doesn't count, so a release's own commit is tested
 * from the release before it.
 *
 * @returns The tag, e.g. `v0.7.0`.
 * @throws {Error} When there is none, as in a clone without tags.
 */
function lastRelease(): string {
  const tags = execFileSync(
    'git',
    ['tag', '--merged', 'HEAD', '--no-contains', 'HEAD', '--list', 'v*', '--sort=-v:refname'],
    { encoding: 'utf8' },
  );
  const [newest] = tags.split('\n');
  if (!newest) {
    throw new Error('No release to upgrade from: fetch the tags (`git fetch --tags`) first.');
  }
  return newest;
}

/**
 * Says whether a process still runs.
 *
 * @param pid - Its ID.
 * @returns Whether it does.
 */
function isRunning(pid: number): boolean {
  try {
    // Signal 0 only asks whether the process is there.
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Empties the test's folder for this run. A run of another checkout would
 * lose its database halfway, so while one is going this one stops before it
 * deletes anything. A run that was cut short leaves its folder behind, but
 * no process, so it's in nobody's way.
 *
 * @throws {Error} When another run is going.
 */
async function claimFolder(): Promise<void> {
  const runner = Number(await readFile(RUNNER_FILE, 'utf8').catch(() => ''));
  if (runner > 0 && isRunning(runner)) {
    throw new Error(
      `Another upgrade test is running (process ${runner}). Wait for it, or delete ${UPGRADE_DIR} when that process is something else.`,
    );
  }
  await rm(UPGRADE_DIR, { recursive: true, force: true });
  await mkdir(UPGRADE_DIR, { recursive: true });
  // `wx`: of two runs that get here together, the second one fails.
  await writeFile(RUNNER_FILE, process.env.UPGRADE_RUNNER_PID ?? '', { flag: 'wx' });
}

/**
 * Makes the test's database anew, empty.
 */
async function recreateDatabase(): Promise<void> {
  const url = new URL(databaseUrl());
  url.pathname = '/postgres';
  const admin = new Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    // Ends the connections of a server an earlier run left behind.
    await admin.query(`drop database if exists "${UPGRADE_DATABASE}" with (force)`);
    await admin.query(`create database "${UPGRADE_DATABASE}"`);
  } finally {
    await admin.end();
  }
}

/**
 * Runs steps on the test's database, over one connection.
 *
 * @param steps - What to do.
 * @returns What the steps returned.
 */
async function withDatabase<T>(steps: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: databaseUrl() });
  await client.connect();
  try {
    return await steps(client);
  } finally {
    await client.end();
  }
}

/**
 * Counts the rows of every table the app has.
 *
 * @param client - The connection.
 * @returns The number of rows by table name.
 */
async function countRows(client: Client): Promise<Map<string, number>> {
  const { rows: tables } = await client.query<{ name: string }>(
    `select table_name as name from information_schema.tables
     where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`,
  );
  const counts = new Map<string, number>();
  for (const { name } of tables) {
    // eslint-disable-next-line no-await-in-loop -- One connection runs one query at a time.
    const { rows } = await client.query<{ count: number }>(
      `select count(*)::int as count from "${name}"`,
    );
    counts.set(name, firstRow(rows, `the count of ${name}`).count);
  }
  return counts;
}

/**
 * Picks the request the spec looks for: one of a company with a reply that's
 * plain text (so the page shows it letter for letter) and a file everyone on
 * it may read, that wasn't merged into another.
 *
 * @param client - The connection, before the upgrade.
 * @returns The company and the request.
 */
async function pickRequest(client: Client): Promise<Pick<BeforeUpgrade, 'company' | 'request'>> {
  const { rows } = await client.query<{
    company: string;
    slug: string;
    number: number;
    title: string;
    reply: string;
    fileId: string;
    fileName: string;
    fileSize: number;
  }>(
    `select company.name as company, company.slug, request.number, request.title,
       reply.body as reply, file.id as "fileId", file.name as "fileName", file.size as "fileSize"
     from request
     join company on company.id = request.company_id
     join request_entry reply on reply.request_id = request.id
       and reply.kind = 'comment' and reply.body ~ '^[[:alnum:] .,:?’]{20,}$'
     join request_attachment file on file.request_id = request.id
       and file.entry_id is null and file.removed_at is null
     where company.slug like '%-alpha' and request.merged_into_id is null
     order by request.number, reply.id, file.id
     limit 1`,
  );
  const [picked] = rows;
  if (!picked) {
    throw new Error("The last release's seed has no request with a plain reply and a file.");
  }
  const { company, slug, ...request } = picked;
  return { company: { name: company, slug }, request };
}

/**
 * Checks no table lost rows in the upgrade, but those a migration changes on
 * purpose ({@link MAY_LOSE_ROWS}).
 *
 * @param before - The rows by table, before the upgrade.
 * @param after - The rows by table, after it.
 * @throws {Error} When a table is gone or has fewer rows.
 */
function assertNothingLost(before: Map<string, number>, after: Map<string, number>): void {
  const lost = [...before]
    .filter(([table, count]) => !MAY_LOSE_ROWS.includes(table) && (after.get(table) ?? -1) < count)
    .map(([table, count]) => `${table}: ${count} rows, now ${after.get(table) ?? 'gone'}`);
  if (lost.length > 0) {
    throw new Error(
      `The upgrade lost data (list a table in MAY_LOSE_ROWS when that's meant):\n${lost.join('\n')}`,
    );
  }
}

/**
 * Fills the database with the last release and upgrades it.
 *
 * @throws {Error} When another run is going, a command fails or the upgrade loses data.
 */
async function prepare(): Promise<void> {
  const release = lastRelease();
  // eslint-disable-next-line no-console -- Tells whoever runs the test which upgrade it is.
  console.info(`Upgrading from ${release}: installing it and filling its database.`);

  await claimFolder();
  await mkdir(RELEASE_DIR);
  const archive = path.join(UPGRADE_DIR, 'release.tar');
  run('git', ['archive', '--output', archive, release], process.cwd());
  run('tar', ['-xf', archive, '-C', RELEASE_DIR], process.cwd());
  run('pnpm', ['install', '--frozen-lockfile'], RELEASE_DIR);

  await recreateDatabase();
  run('pnpm', ['db:migrate'], RELEASE_DIR);
  run('pnpm', ['db:seed', '--yes'], RELEASE_DIR);

  const { rows, picked } = await withDatabase(async (client) => ({
    rows: await countRows(client),
    picked: await pickRequest(client),
  }));
  const before: BeforeUpgrade = { release, upgradedAt: new Date().toISOString(), ...picked };
  await writeFile(BEFORE_FILE, JSON.stringify(before));

  // eslint-disable-next-line no-console -- Marks where the last release's output ends.
  console.info(`Upgrading the database of ${release} with this code's migrations.`);
  run('pnpm', ['db:migrate'], process.cwd());
  assertNothingLost(rows, await withDatabase(countRows));
}

prepare().catch((error: unknown) => {
  // eslint-disable-next-line no-console -- Says why the server isn't started.
  console.error(error);
  // Playwright's command stops here (`&&`), so the app never starts on a failed upgrade.
  process.exitCode = 1;
});
