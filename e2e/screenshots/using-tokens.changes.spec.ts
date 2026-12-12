/**
 * @file The pictures of access tokens in the guide's "Using Adiutor" section (decisions 0081 and
 * 0082): the Make an access token dialog with its choice of what a token may do, and the Access
 * tokens card with a token in it, on the Security page of the docs seed's Avery Alpha
 * (`shots.ts`).
 *
 * The API is turned on in the docs database first, as a staff Admin would on Settings, and one
 * token is made in the dialog: both change the seeded data, so this file runs after every other
 * spec (`*.changes.spec.ts`, the last project in `playwright.screenshots.config.ts`). A token is a
 * secret made when it's created, so the seed holds none.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';

import * as schema from '../../src/db/schema';
import { writeSettings } from '../../src/server/settings';
import { storageStateFor } from '../support/helpers';
import { expect, test } from '../support/test';
import { docsDatabaseUrl } from './settings';
import { AVERY, card, DIALOG, newWindow, shotOf, take } from './shots';

/** The section, and the folder its pictures go in. */
const SECTION = 'using';

/** The token the pictures make, named as the field's hint suggests. */
const TOKEN_NAME = 'Weekly report';

test.describe.configure({ timeout: 180_000 });

/** Turns access tokens on in the docs database, as **Allow access tokens** on Settings does. */
async function turnApiOn(): Promise<void> {
  const client = new Client({ connectionString: docsDatabaseUrl() });
  await client.connect();
  try {
    const db = drizzle(client, { schema });
    await db.transaction((tx) => writeSettings(tx, { 'api.enabled': true }));
  } finally {
    await client.end();
  }
}

test('access tokens, from the dialog to the card', async ({ browser }) => {
  await turnApiOn();
  // Signed in afresh, so making a token needs no confirmation first.
  const page = await newWindow(browser, await storageStateFor(browser, AVERY));
  /**
   * The dialog that makes a token.
   *
   * @param current - The page.
   * @returns The dialog.
   */
  const dialogOf = (current: typeof page) =>
    current.getByRole('dialog', { name: 'Make an access token' });
  await take(page, SECTION, [
    shotOf(
      'access-token-dialog',
      async (current) => {
        await current.goto('/account/security');
        await card(current, 'Access tokens').getByRole('button', { name: 'Make token' }).click();
        const dialog = dialogOf(current);
        await dialog.getByRole('textbox', { name: 'Name' }).fill(TOKEN_NAME);
        await dialog.getByRole('radio', { name: 'Read and write' }).check();
        await expect(dialog.getByRole('radio', { name: 'Read and write' })).toBeChecked();
      },
      (current) => [dialogOf(current)],
      DIALOG,
    ),
  ]);

  // One token, made once: the picture of the card is taken in both modes after it.
  await page.goto('/account/security');
  await card(page, 'Access tokens').getByRole('button', { name: 'Make token' }).click();
  const dialog = dialogOf(page);
  await dialog.getByRole('textbox', { name: 'Name' }).fill(TOKEN_NAME);
  await dialog.getByRole('radio', { name: 'Read and write' }).check();
  await dialog.getByRole('button', { name: 'Make token' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Access token' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card(page, 'Access tokens')).toContainText(TOKEN_NAME);

  await take(page, SECTION, [
    shotOf(
      'access-tokens',
      async (current) => {
        await current.goto('/account/security');
        await expect(card(current, 'Access tokens')).toContainText('Reads and writes');
      },
      (current) => [card(current, 'Access tokens')],
    ),
  ]);
  await page.context().close();
});
