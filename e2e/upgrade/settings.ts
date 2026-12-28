/**
 * @file Settings for the upgrade test (`pnpm test:upgrade`,
 * `playwright.upgrade.config.ts`): the database the last release fills and
 * this code upgrades, the app server started on it, and the folder the last
 * release is unpacked in. Shared by the configuration, the preparation
 * (`prepare.ts`) and the spec.
 */
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import databaseAddress from '../../src/lib/database-address';
import devSeedRefusal from '../../src/lib/dev-seed-guard';
import loadEnvFile from '../../tests/env-file';

/**
 * The name of the database that's upgraded. It doesn't end in `_test`,
 * because the development seed refuses to fill a test database.
 */
export const UPGRADE_DATABASE = 'adiutor_upgrade';

/** The port of the app server, apart from `pnpm dev`, the e2e tests' and the screenshots'. */
export const UPGRADE_PORT = 3300;

/** Base URL of that server, on this computer's loopback address only: its accounts' passwords are public. */
export const UPGRADE_BASE_URL = `http://127.0.0.1:${UPGRADE_PORT}`;

/** The server's `CRON_SECRET`, with which the spec starts the background jobs' tick. */
export const UPGRADE_CRON_SECRET = 'upgrade-only-cron-secret-not-used-anywhere-else-01';

/**
 * Folder the test works in: the last release's code (with the files its seed
 * attaches), the emails, and what was there before the upgrade. It's outside
 * every checkout on purpose: the seed keeps its files in the main checkout's
 * `.local/attachments` when Git finds one, where the development data's are.
 */
export const UPGRADE_DIR = path.join(tmpdir(), 'adiutor-upgrade');

/** The file the preparation leaves for the spec: what the last release's database held. */
export const BEFORE_FILE = path.join(UPGRADE_DIR, 'before.json');

/**
 * The file that says which run works in the folder: the ID of its Playwright
 * process. The database, the port and the folder are the same for every
 * checkout, so a second run waits its turn (`claimFolder` in `prepare.ts`).
 */
export const RUNNER_FILE = path.join(UPGRADE_DIR, 'runner.pid');

/** What the last release's database held, which the upgraded pages must still show. */
export interface BeforeUpgrade {
  /** The release it was filled by, e.g. `v0.7.0`. */
  release: string;
  /** When the upgrade started, as an ISO time: an error recorded after it is the new code's. */
  upgradedAt: string;
  /** A company with requests. */
  company: { name: string; slug: string };
  /** One of that company's requests, with a reply and a file. */
  request: {
    /** Its number, without the prefix. */
    number: number;
    /** Its title. */
    title: string;
    /** The text of a reply to it, without any formatting. */
    reply: string;
    /** The ID of a file on its description or a reply. */
    fileId: string;
    /** That file's name. */
    fileName: string;
    /** That file's size in bytes. */
    fileSize: number;
  };
}

/**
 * Reads what the last release's database held.
 *
 * @returns What the preparation noted before the upgrade.
 */
export function readBeforeUpgrade(): BeforeUpgrade {
  return JSON.parse(readFileSync(BEFORE_FILE, 'utf8')) as BeforeUpgrade;
}

/**
 * Returns the URL of the database that's upgraded: the development
 * database's server (`DATABASE_URL`) with the database named
 * {@link UPGRADE_DATABASE}. The test deletes it first, so it refuses to name
 * the development database itself. It also asks the development seed's guard
 * about this computer's own settings (`NODE_ENV` and `BETTER_AUTH_URL` from
 * `.env`), before anything is built or deleted, so the test never runs on a
 * server. Errors name the database, never the URL, which holds the password.
 *
 * @returns The PostgreSQL connection string.
 * @throws {Error} When `DATABASE_URL` isn't set, already names that database, or the seed's guard refuses.
 */
export function upgradeDatabaseUrl(): string {
  loadEnvFile();
  const development = process.env.DATABASE_URL;
  if (development === undefined || development === '') {
    throw new Error('Set DATABASE_URL to test an upgrade: it uses a database on its server.');
  }
  if (databaseAddress(development).database === UPGRADE_DATABASE) {
    throw new Error(
      `The development database is named ${UPGRADE_DATABASE}, which the upgrade test deletes; rename it first.`,
    );
  }
  const url = new URL(development);
  url.pathname = `/${UPGRADE_DATABASE}`;
  const refusal = devSeedRefusal({
    nodeEnv: process.env.NODE_ENV,
    databaseUrl: url.toString(),
    authUrl: process.env.BETTER_AUTH_URL || UPGRADE_BASE_URL,
  });
  if (refusal !== null) {
    throw new Error(refusal);
  }
  return url.toString();
}

/**
 * The environment the last release's seed, the migrations and the app server
 * share, so the server reads what the last release wrote: the database, the
 * server's address and secrets, and an outbox for every email (`E2E_TESTS`
 * allows it in a production build). The mail servers, storage, sign-in
 * providers and secrets `.env` may set up are blanked, which counts as unset,
 * so nothing outside this computer is reached.
 *
 * @returns The variables, to add to the inherited environment.
 */
export function upgradeEnvironment(): Record<string, string> {
  return {
    DATABASE_URL: upgradeDatabaseUrl(),
    // Read by the preparation, to tell its own run from another checkout's.
    UPGRADE_RUNNER_PID: String(process.pid),
    BETTER_AUTH_URL: UPGRADE_BASE_URL,
    // The seed encrypts the authenticator secrets with it, as Better Auth stores them.
    BETTER_AUTH_SECRET: 'upgrade-only-secret-not-used-anywhere-else-0123456789',
    BETTER_AUTH_SECRETS: '',
    CRON_SECRET: UPGRADE_CRON_SECRET,
    EMAIL_OUTBOX_DIR: path.join(UPGRADE_DIR, 'outbox'),
    E2E_TESTS: '1',
    // The seed chooses a folder of its own in Settings, so that setting is upgraded too.
    ATTACHMENTS_STORAGE: '',
    ATTACHMENTS_DIR: '',
    ATTACHMENTS_MAX_FILE_MB: '',
    SMTP_URL: '',
    EMAIL_FROM: '',
    IMAP_URL: '',
    EMAIL_REPLY_ADDRESS: '',
    EMAIL_INBOX_DIR: '',
    WEBHOOK_ALLOWED_NETWORKS: '',
    GITHUB_CLIENT_ID: '',
    GITHUB_CLIENT_SECRET: '',
    GOOGLE_CLIENT_ID: '',
    GOOGLE_CLIENT_SECRET: '',
    MICROSOFT_CLIENT_ID: '',
    MICROSOFT_CLIENT_SECRET: '',
    MICROSOFT_TENANT_ID: '',
    // The spec sends its own client address, read with the defaults (`e2e/support/test.ts`).
    CLIENT_IP_HEADERS: '',
    TRUSTED_PROXIES: '',
  };
}
