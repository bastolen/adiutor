/**
 * @file The pictures of the guided setup in the guide's "First run" page
 * (`sites/docs/src/content/docs/self-hosting/first-run.mdx`), as the docs seed's Alex Admin sees
 * it: the basics, the step for email and sign-in, the server check and the last page, each a whole
 * window, in light and dark (`shots.ts`), written to
 * `sites/docs/src/assets/screens/self-hosting/<name>-<mode>.png`.
 *
 * The docs seed counts as an installation from before the guided setup, where every step says
 * Done. So each picture first stores how far a setup is, and the settings the steps look at, in
 * the docs database. That's put back afterwards, for the specs that run after this one.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import type { Page } from '@playwright/test';
import { inArray } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';

import * as schema from '../../src/db/schema';
import messages from '../../src/messages/en-US/setup.json';
import { type SettingChange, writeSettings } from '../../src/server/settings';
import { storageStateFor } from '../support/helpers';
import { expect, test } from '../support/test';
import { docsDatabaseUrl, GUIDE_SCREENS_DIR, SCREENSHOTS_BASE_URL } from './settings';
import { ALEX, CONTENT, newWindow, type Shot, shotOf, take } from './shots';

/** The section, and the folder its pictures go in. */
const SECTION = 'self-hosting';

/** The address the guide's examples run Adiutor at. */
const EXAMPLE_ADDRESS = 'https://adiutor.dev';

/** The visitor's address in the server check: one kept for documentation, so it's nobody's. */
const EXAMPLE_IP = '203.0.113.7';

/** The settings the pictures change, which are put back afterwards. */
const CHANGED = ['setup.guide', 'email.smtp', 'attachments.storage', 'jobs.last_tick'] as const;

/** The mail server of the later pictures; nothing is sent through it, as emails go to the outbox. */
const MAIL_SERVER: SettingChange['email.smtp'] = {
  host: 'smtp.adiutor.dev',
  port: 587,
  security: 'starttls',
  username: null,
  password: null,
  from: { name: 'Adiutor Support', address: 'support@adiutor.dev' },
};

/** The steps as the last two pictures have them: two skipped, the others done. */
const PASSED = {
  basics: 'done',
  email: 'done',
  branding: 'skipped',
  requests: 'skipped',
  extras: 'done',
  people: 'done',
} as const;

/** The changed settings' rows as the seed left them, without those it doesn't have; `null` until they're read. */
let before: (typeof schema.setting.$inferSelect)[] | null = null;

test.describe.configure({ timeout: 180_000 });

/**
 * Runs work on the docs database, on a connection of its own.
 *
 * @param work - The work.
 * @returns What it returns.
 */
async function onDocsDatabase<T>(
  work: (db: NodePgDatabase<typeof schema>) => Promise<T>,
): Promise<T> {
  const client = new Client({ connectionString: docsDatabaseUrl() });
  await client.connect();
  try {
    return await work(drizzle(client, { schema }));
  } finally {
    await client.end();
  }
}

/**
 * Stores the settings a picture needs, and none of the others in {@link CHANGED}.
 *
 * @param change - The settings.
 */
async function storeOnly(change: SettingChange): Promise<void> {
  await onDocsDatabase((db) =>
    db.transaction(async (tx) => {
      await tx.delete(schema.setting).where(inArray(schema.setting.key, [...CHANGED]));
      await writeSettings(tx, change);
    }),
  );
}

/**
 * Opens a step of the setup and waits for its heading.
 *
 * @param page - The page, signed in as Alex.
 * @param address - The step's address.
 * @param heading - Its heading.
 */
async function openStep(page: Page, address: string, heading: string): Promise<void> {
  await page.goto(address);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

/**
 * The whole window, with the list of steps. Each picture's window is as tall as its page, so the
 * list reaches down to its foot.
 *
 * @param page - The page.
 * @returns What the picture shows.
 */
const wholeWindow: Shot['frame'] = (page) => [page.locator('body')];

test.beforeAll(async () => {
  await mkdir(path.join(GUIDE_SCREENS_DIR, SECTION), { recursive: true });
  before = await onDocsDatabase((db) =>
    db
      .select()
      .from(schema.setting)
      .where(inArray(schema.setting.key, [...CHANGED])),
  );
});

test.afterAll(async () => {
  const rows = before;
  if (rows === null) {
    return;
  }
  await storeOnly({});
  if (rows.length > 0) {
    await onDocsDatabase((db) => db.insert(schema.setting).values(rows));
  }
});

test('the setup, from the basics to its last page', async ({ browser }) => {
  const page = await newWindow(browser, await storageStateFor(browser, ALEX));
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': EXAMPLE_IP });
  await take(page, SECTION, [
    shotOf(
      'setup-basics',
      async (current) => {
        await storeOnly({ 'setup.guide': { steps: {}, finishedAt: null } });
        await openStep(current, '/setup/basics', 'Basics');
      },
      wholeWindow,
      { ...CONTENT, height: 1270 },
    ),
    shotOf(
      'setup-email',
      async (current) => {
        await storeOnly({ 'setup.guide': { steps: { basics: 'done' }, finishedAt: null } });
        await openStep(current, '/setup/email', 'Email and sign-in');
        await expect(current.getByRole('button', { name: 'Skip for now' })).toBeVisible();
      },
      wholeWindow,
      { ...CONTENT, height: 915 },
    ),
    shotOf(
      // This server is only on this computer, which the check says too: the picture has the
      // sentence it shows, with the same outcome, at the address the guide uses.
      'setup-checks',
      async (current) => {
        await storeOnly({
          'setup.guide': { steps: PASSED, finishedAt: null },
          'email.smtp': MAIL_SERVER,
          'jobs.last_tick': new Date(Date.now() - 3 * 60_000),
        });
        await openStep(current, '/setup/checks', 'Server check');
        await expect(current.getByText(EXAMPLE_IP)).toBeVisible();
        await current
          .getByText(`${SCREENSHOTS_BASE_URL}, which only this computer reaches.`)
          .evaluate(
            (element, sentence) => {
              const [text] = element.childNodes;
              text?.replaceWith(sentence);
            },
            messages.setup.checks.address.secure
              .replace('{staff}', 'Adiutor')
              .replace('{origin}', EXAMPLE_ADDRESS),
          );
      },
      wholeWindow,
      { ...CONTENT, height: 991 },
    ),
    shotOf(
      'setup-done',
      async (current) => {
        await storeOnly({
          'setup.guide': { steps: PASSED, finishedAt: new Date() },
          'email.smtp': MAIL_SERVER,
        });
        await openStep(current, '/setup/done', 'Adiutor is ready');
      },
      wholeWindow,
      { ...CONTENT, height: 700 },
    ),
  ]);
  await page.context().close();
});
