/**
 * @file The pictures of apps that connect through OAuth (decision 0086): the
 * Apps card on Settings › Integrations with the docs seed's "Adiutor Sync",
 * the consent page that asks Avery Alpha to allow it, the Apps card on their
 * Security page with the connections the seed gave them, and Adiutor Alpha's
 * Apps tab with its own app and who is connected to it (decision 0106;
 * `shots.ts`).
 *
 * Apps connect only while the API is on, which this file turns on in the docs
 * database, as a staff Admin would on Settings: that changes the seeded data,
 * so it runs after every other spec (`*.changes.spec.ts`, the last project in
 * `playwright.screenshots.config.ts`). Nothing is allowed: the consent page is
 * only shown.
 */
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';

import * as schema from '../../src/db/schema';
import { writeSettings } from '../../src/server/settings';
import { storageStateFor } from '../support/helpers';
import { expect, test } from '../support/test';
import { docsDatabaseUrl } from './settings';
import { ALEX, ALPHA, AVERY, card, CONTENT, newWindow, shotOf, take } from './shots';

/** The seeded app's name. */
const APP = 'Adiutor Sync';

/** The name of Adiutor Alpha's own app. */
const COMPANY_APP = 'Alpha Desk Tool';

test.describe.configure({ timeout: 180_000 });

/**
 * Turns access tokens on in the docs database, as **Allow access tokens** on
 * Settings does, and reads the seeded app's client ID and address.
 *
 * @returns The app's client ID and its one redirect address.
 */
async function turnApiOn(): Promise<{ clientId: string; redirectUri: string }> {
  const client = new Client({ connectionString: docsDatabaseUrl() });
  await client.connect();
  try {
    const db = drizzle(client, { schema });
    await db.transaction((tx) => writeSettings(tx, { 'api.enabled': true }));
    const [app] = await db
      .select({ id: schema.oauthApp.id, redirectUris: schema.oauthApp.redirectUris })
      .from(schema.oauthApp)
      .where(eq(schema.oauthApp.name, APP));
    if (!app?.redirectUris[0]) {
      throw new Error('The docs seed has no Adiutor Sync: seed it again with --docs.');
    }
    return { clientId: app.id, redirectUri: app.redirectUris[0] };
  } finally {
    await client.end();
  }
}

test('apps, from Settings to the consent page and the Security page', async ({ browser }) => {
  const { clientId, redirectUri } = await turnApiOn();

  const staff = await newWindow(browser, await storageStateFor(browser, ALEX));
  await take(staff, 'settings', [
    shotOf(
      'apps',
      async (current) => {
        await current.goto('/admin/settings/integrations');
        await expect(card(current, 'Apps')).toContainText(APP);
      },
      (current) => [card(current, 'Apps')],
    ),
  ]);
  await staff.context().close();

  // Signed in afresh, so the consent page offers Allow without a confirmation first.
  const page = await newWindow(browser, await storageStateFor(browser, AVERY));
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: 'read write',
    code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    code_challenge_method: 'S256',
  });
  await take(page, 'using', [
    shotOf(
      'app-consent',
      async (current) => {
        await current.goto(`/oauth/authorize?${query}`);
        await expect(current.getByRole('button', { name: 'Allow' })).toBeVisible();
      },
      (current) => [current.getByRole('main')],
      CONTENT,
    ),
    shotOf(
      'apps',
      async (current) => {
        await current.goto('/account/security');
        await expect(card(current, 'Apps')).toContainText(APP);
      },
      (current) => [card(current, 'Apps')],
    ),
    shotOf(
      'company-apps',
      async (current) => {
        await current.goto(`${ALPHA}/apps`);
        await expect(card(current, 'Apps')).toContainText(COMPANY_APP);
      },
      (current) => [card(current, 'Apps')],
    ),
    shotOf(
      'company-app',
      async (current) => {
        await current.goto(`${ALPHA}/apps`);
        await current.getByRole('link', { name: COMPANY_APP }).click();
        await expect(card(current, 'Connected people')).toContainText('Casey Client');
      },
      (current) => [card(current, 'Connected people')],
    ),
  ]);
  await page.context().close();
});
