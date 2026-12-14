/**
 * @file The Settings pictures that need something saved first (`shots.ts`), as the docs seed's
 * Alex Admin: an example mail server, tested and saved from its dialog (its test email and
 * notices go to the screenshots' outbox) and shown in its dialog again, and a webhook, from the
 * dialog that adds it to its own page with a few deliveries.
 *
 * Both change the seeded data, so this file runs after every other spec (`*.changes.spec.ts`, the
 * last project in `playwright.screenshots.config.ts`). The deliveries are stored straight in the
 * docs database, as the e2e tests' `storeWebhookToLookAt` does: a real one would need a receiver
 * on the internet, and the picture would show its outcome rather than how a delivery reads.
 */
import type { Locator, Page } from '@playwright/test';
import { asc, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';

import * as schema from '../../src/db/schema';
import { firstRow } from '../../src/lib/defined';
import { openSetting, storageStateFor } from '../support/helpers';
import { expect, test } from '../support/test';
import { docsDatabaseUrl } from './settings';
import { ALEX, card, DIALOG, newWindow, shotOf, take } from './shots';

/** The section, and the folder its pictures go in. */
const SECTION = 'settings';

/** The webhook the pictures add, named as the field's hint suggests. */
const WEBHOOK = 'Procurement';

/** The seeded requests its example deliveries are about, all at Adiutor Alpha. */
const DELIVERY_REQUESTS = [
  'Wrong address on invoices',
  'Checkout shows an error after paying',
] as const;

test.describe.configure({ timeout: 180_000 });

/**
 * Stores a few example deliveries for the webhook the pictures added, oldest first (the table
 * shows the newest first, by ID): a test, a request raised, a reply that got through on its second
 * attempt, and a status change.
 *
 * @param webhookName - The webhook's name.
 */
async function storeExampleDeliveries(webhookName: string): Promise<void> {
  const client = new Client({ connectionString: docsDatabaseUrl() });
  await client.connect();
  try {
    const db = drizzle(client, { schema });
    const webhook = firstRow(
      await db
        .select({ id: schema.webhook.id })
        .from(schema.webhook)
        .where(eq(schema.webhook.name, webhookName)),
      'the webhook the pictures added',
    );
    const requests = await db
      .select({ id: schema.request.id, title: schema.request.title, type: schema.request.type })
      .from(schema.request)
      .where(inArray(schema.request.title, [...DELIVERY_REQUESTS]))
      .orderBy(asc(schema.request.number));
    /**
     * One of those requests, by its title.
     *
     * @param title - Its title.
     * @returns Its ID and type.
     */
    const titled = (title: (typeof DELIVERY_REQUESTS)[number]) =>
      firstRow(
        requests.filter((request) => request.title === title),
        `the seeded request "${title}"`,
      );
    const invoices = titled('Wrong address on invoices');
    const checkout = titled('Checkout shows an error after paying');
    /**
     * A time some minutes ago.
     *
     * @param minutes - How many minutes ago.
     * @returns The time.
     */
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    /**
     * A delivery that got through, with when it was made and how many attempts it took.
     *
     * @param minutes - How many minutes ago it was made.
     * @param attempts - The attempts it took.
     * @returns Its columns.
     */
    const delivered = (minutes: number, attempts = 1) => ({
      webhookId: webhook.id,
      status: 'delivered' as const,
      attempts,
      lastStatus: 200,
      lastDurationMs: 140,
      createdAt: ago(minutes),
      lastAttemptAt: ago(minutes - (attempts - 1) * 5),
      deliveredAt: ago(minutes - (attempts - 1) * 5),
    });
    // Added before its first delivery, a test, as an Admin would.
    await db
      .update(schema.webhook)
      .set({ createdAt: ago(200) })
      .where(eq(schema.webhook.id, webhook.id));
    // One at a time, so their IDs follow their times.
    await db.insert(schema.webhookDelivery).values({ ...delivered(190), test: true });
    await db.insert(schema.webhookDelivery).values({
      ...delivered(150),
      requestId: checkout.id,
      news: [{ event: 'raised', entryId: checkout.id, typeKey: checkout.type }],
    });
    await db.insert(schema.webhookDelivery).values({
      ...delivered(95, 2),
      requestId: invoices.id,
      news: [{ event: 'reply', entryId: null, typeKey: invoices.type }],
    });
    await db.insert(schema.webhookDelivery).values({
      ...delivered(20),
      requestId: invoices.id,
      news: [{ event: 'status', entryId: null, typeKey: invoices.type }],
    });
  } finally {
    await client.end();
  }
}

test('a mail server, tested and saved', async ({ browser }) => {
  const page = await newWindow(browser, await storageStateFor(browser, ALEX));
  /**
   * The Mail server dialog, once it's open.
   *
   * @param current - The page.
   * @returns The dialog.
   */
  const mailServer = (current: Page): Locator =>
    current.getByRole('dialog', { name: 'Mail server', exact: true });
  await take(page, SECTION, [
    shotOf(
      'mail-server',
      async (current) => {
        await current.goto('/admin/settings');
        const form = await openSetting(current, 'Mail server');
        await form.getByRole('textbox', { name: 'Server' }).fill('smtp.adiutor.dev');
        await form.getByRole('combobox', { name: 'Security' }).click();
        await current.getByRole('option', { name: /^STARTTLS/ }).click();
        await form.getByRole('textbox', { name: 'Username' }).fill('support@adiutor.dev');
        await form.getByLabel('Password').fill('an-example-password');
        await form.getByRole('textbox', { name: 'Sender name' }).fill('Adiutor Support');
        await form.getByRole('textbox', { name: 'Sender address' }).fill('support@adiutor.dev');
        await form.getByRole('button', { name: 'Test and save mail server' }).click();
        await expect(
          current.getByText('Mail server saved. A test email reached you through it.', {
            exact: true,
          }),
        ).toBeVisible();
        await expect(mailServer(current)).toHaveCount(0);
        // As the dialog shows it from then on: the port filled in, the password kept but not shown.
        await current.reload();
        await openSetting(current, 'Mail server');
        await expect(mailServer(current).getByRole('spinbutton', { name: 'Port' })).toHaveValue(
          '587',
        );
      },
      (current) => [mailServer(current)],
      // The dialog is taller than the laptop's window, which would cut it off.
      { ...DIALOG, height: 1200 },
    ),
  ]);
  await page.context().close();
});

test('a webhook, from adding it to its deliveries', async ({ browser }) => {
  const page = await newWindow(browser, await storageStateFor(browser, ALEX));
  /**
   * The Webhooks card.
   *
   * @param current - The page.
   * @returns The part.
   */
  const webhooks = (current: Page): Locator => current.getByRole('region', { name: 'Webhooks' });
  /**
   * The dialog that adds a webhook, and then shows its secret.
   *
   * @param current - The page.
   * @returns The dialog.
   */
  const dialog = (current: Page): Locator => current.getByRole('dialog', { name: 'Add a webhook' });
  await take(page, SECTION, [
    shotOf(
      'add-webhook',
      async (current) => {
        await current.goto('/admin/settings/integrations');
        await webhooks(current).getByRole('button', { name: 'Add webhook' }).click();
        await dialog(current).getByRole('textbox', { name: 'Name' }).fill(WEBHOOK);
        await dialog(current)
          .getByRole('textbox', { name: 'Address' })
          .fill('https://hooks.adiutor.dev/requests');
      },
      (current) => [dialog(current)],
      // The dialog is taller than the laptop's window, which would cut it off.
      { ...DIALOG, height: 1450 },
    ),
    shotOf(
      'webhook-secret',
      async (current) => {
        await dialog(current).getByRole('button', { name: 'Add webhook' }).click();
        await expect(dialog(current).getByRole('textbox', { name: 'Signing secret' })).toHaveValue(
          /^whsec_/,
        );
      },
      (current) => [dialog(current)],
      DIALOG,
    ),
    shotOf(
      'webhook-page',
      async (current) => {
        await dialog(current).getByRole('button', { name: 'Done' }).click();
        await expect(dialog(current)).toHaveCount(0);
        await storeExampleDeliveries(WEBHOOK);
        // By its address rather than a click, so the pointer doesn't rest on the page it opens.
        const href = await webhooks(current)
          .getByRole('link', { name: WEBHOOK })
          .getAttribute('href');
        expect(href).not.toBeNull();
        await current.goto(href ?? '');
        await expect(card(current, 'Deliveries').getByRole('row')).toHaveCount(5);
      },
      (current) => [card(current, WEBHOOK), card(current, 'Danger zone')],
    ),
  ]);
  await page.context().close();
});
