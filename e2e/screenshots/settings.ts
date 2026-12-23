/**
 * @file Settings for the documentation's screenshots (`pnpm sites:screenshots`,
 * `playwright.screenshots.config.ts`): the database the docs flavour of the
 * development seed fills, the app server the pictures are taken from, and
 * where the pictures go. Shared by the configuration, its global setup and
 * the specs.
 */
import { resolve } from 'node:path';

import databaseAddress from '../../src/lib/database-address';
import loadEnvFile from '../../tests/env-file';

/** The name of the database the screenshots are taken from. */
const DOCS_DATABASE = 'adiutor_docs';

/** The port of the app server the screenshots are taken from, apart from `pnpm dev` and the e2e tests'. */
export const SCREENSHOTS_PORT = 3200;

/**
 * Base URL of that server. It listens on this computer's loopback address only: its seeded
 * accounts' passwords and authenticator secrets are in the repository.
 */
export const SCREENSHOTS_BASE_URL = `http://127.0.0.1:${SCREENSHOTS_PORT}`;

/**
 * Better Auth secret of that server. The seed needs the same one, to encrypt
 * the authenticator secrets the way Better Auth stores them, so it's fixed
 * here and never read from `.env`.
 */
const SCREENSHOTS_AUTH_SECRET = 'docs-screenshots-only-secret-not-used-anywhere-else-01234';

/** Folder emails go to instead of being sent: the seed's invitations, and anything a spec sends. */
export const SCREENSHOTS_OUTBOX_DIR = resolve('.local/screenshots-outbox');

/** Where the pictures the README and the website share go (`sites/shared/screens/`). */
export const SHARED_SCREENS_DIR = resolve('sites/shared/screens');

/** Where the guide's pictures go, a folder per section (`sites/docs/src/assets/screens/<section>/`). */
export const GUIDE_SCREENS_DIR = resolve('sites/docs/src/assets/screens');

/**
 * Returns the URL of the database the screenshots are taken from: the
 * development database's server (`DATABASE_URL`) with the database named
 * `adiutor_docs`. The seed empties it, so it refuses to name the
 * development database itself. Errors name the database, never the URL,
 * which holds the password.
 *
 * @returns The PostgreSQL connection string.
 * @throws {Error} When `DATABASE_URL` isn't set, or already names `adiutor_docs`.
 */
export function docsDatabaseUrl(): string {
  loadEnvFile();
  const development = process.env.DATABASE_URL;
  if (development === undefined || development === '') {
    throw new Error('Set DATABASE_URL to take the screenshots: they use a database on its server.');
  }
  const url = new URL(development);
  url.pathname = `/${DOCS_DATABASE}`;
  if (databaseAddress(development).database === DOCS_DATABASE) {
    throw new Error(
      `The development database is named ${DOCS_DATABASE}, which the screenshots empty and fill again; rename it first.`,
    );
  }
  return url.toString();
}

/**
 * The environment the seed and the app server share, so the server reads what
 * the seed wrote: the docs database, the server's address and secret, and an
 * outbox for every email (`E2E_TESTS` allows it in a production build).
 *
 * @returns The variables, to add to the inherited environment.
 */
export function screenshotsEnvironment(): Record<string, string> {
  return {
    DATABASE_URL: docsDatabaseUrl(),
    BETTER_AUTH_URL: SCREENSHOTS_BASE_URL,
    BETTER_AUTH_SECRET: SCREENSHOTS_AUTH_SECRET,
    EMAIL_OUTBOX_DIR: SCREENSHOTS_OUTBOX_DIR,
    E2E_TESTS: '1',
    // Files go where the seed puts the docs flavour's (`.local/attachments-docs`), even if .env
    // chooses a storage for the development data.
    ATTACHMENTS_STORAGE: '',
    // The Mail server row has the button a staff Admin sets it up with, whatever mail server .env
    // chooses; every email still goes to the outbox, which comes first.
    SMTP_URL: '',
    EMAIL_FROM: '',
    // The Incoming mail row has the button a staff Admin sets it up with, whatever mailbox .env
    // names, and no mailbox of the development data is ever read.
    IMAP_URL: '',
    EMAIL_REPLY_ADDRESS: '',
    // The pictures show no sign-in buttons for providers, whatever .env configures.
    GITHUB_CLIENT_ID: '',
    GITHUB_CLIENT_SECRET: '',
    GOOGLE_CLIENT_ID: '',
    GOOGLE_CLIENT_SECRET: '',
    MICROSOFT_CLIENT_ID: '',
    MICROSOFT_CLIENT_SECRET: '',
    MICROSOFT_TENANT_ID: '',
  };
}
