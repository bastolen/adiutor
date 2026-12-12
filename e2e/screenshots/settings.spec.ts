/**
 * @file The pictures in the guide's "Settings" section (`sites/docs`): the Settings tabs as the
 * docs seed's Alex Admin (a staff Admin, with an authenticator app) sees them. Each picture is a
 * crop of the part a page explains, at twice the screen's pixels, in light and dark, written to
 * `sites/docs/src/assets/screens/settings/<name>-<mode>.png` (`shots.ts`).
 *
 * Nothing here is saved: forms that show an example (brand colours, a request type, an SLA, a
 * storage, a mailbox for replies) are filled in and left. The pictures that need something saved (a mail server, a
 * webhook) are in `settings.changes.spec.ts`, which runs after every other spec.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import type { Page } from '@playwright/test';

import { storageStateFor } from '../support/helpers';
import { expect, test } from '../support/test';
import { GUIDE_SCREENS_DIR } from './settings';
import { ALEX, card, DIALOG, newWindow, shotOf, take } from './shots';

/** The section, and the folder its pictures go in. */
const SECTION = 'settings';

/** Each test takes several pictures, opening a page for each: more than the 30-second default. */
test.describe.configure({ timeout: 180_000 });

test.beforeAll(async () => {
  await mkdir(path.join(GUIDE_SCREENS_DIR, SECTION), { recursive: true });
});

/**
 * Opens a tab of Settings and waits for one of its cards.
 *
 * @param page - The page, signed in as Alex.
 * @param address - The tab's address.
 * @param cardTitle - A card the tab shows once it has loaded.
 */
async function openTab(page: Page, address: string, cardTitle: string): Promise<void> {
  await page.goto(address);
  await expect(card(page, cardTitle)).toBeVisible();
}

test('the Settings tabs, as a staff Admin sees them', async ({ browser }) => {
  const page = await newWindow(browser, await storageStateFor(browser, ALEX));
  await take(page, SECTION, [
    shotOf(
      'general-tab',
      (current) => openTab(current, '/admin/settings', 'Default time zone'),
      (current) => [
        current.getByRole('heading', { level: 1, name: 'Settings' }),
        card(current, 'Default time zone'),
      ],
    ),
    shotOf(
      'logo-icon',
      (current) => openTab(current, '/admin/settings', 'Browser tab icon'),
      (current) => [card(current, 'Logo'), card(current, 'Browser tab icon')],
    ),
    shotOf(
      'brand-colours',
      async (current) => {
        await openTab(current, '/admin/settings', 'Brand colours');
        const colours = card(current, 'Brand colours');
        // An orange too light for white text on it, which light mode makes darker, and a warm tint.
        await colours.getByRole('textbox', { name: 'Accent', exact: true }).fill('#e8590c');
        await colours.getByRole('textbox', { name: 'Tint', exact: true }).fill('#433422');
        await expect(colours.getByText(/^Made darker/)).toBeVisible();
      },
      (current) => [card(current, 'Brand colours')],
    ),
    shotOf(
      'staff-people',
      (current) => openTab(current, '/admin/settings/staff', 'People'),
      (current) => [card(current, 'People')],
    ),
    shotOf(
      'staff-invite',
      (current) => openTab(current, '/admin/settings/staff', 'Open invitations'),
      (current) => [card(current, 'Invite by email'), card(current, 'Open invitations')],
    ),
    shotOf(
      'request-settings',
      (current) => openTab(current, '/admin/settings/requests', 'Request types'),
      (current) => [card(current, 'Request numbers'), card(current, 'Request types')],
    ),
    shotOf(
      'add-request-type',
      async (current) => {
        await openTab(current, '/admin/settings/requests', 'Request types');
        await card(current, 'Request types').getByRole('button', { name: 'Add type' }).click();
        const dialog = current.getByRole('dialog', { name: 'Add a request type' });
        await dialog.getByRole('textbox', { name: 'Name' }).fill('Account access');
        await dialog
          .getByRole('textbox', { name: 'What it’s for' })
          .fill('Signing in, passwords and two-step verification.');
        await dialog.getByRole('combobox', { name: 'Starting priority' }).click();
        await current.getByRole('option', { name: 'High', exact: true }).click();
        await expect(dialog.getByRole('combobox', { name: 'Starting priority' })).toHaveText(
          'High',
        );
      },
      (current) => [current.getByRole('dialog', { name: 'Add a request type' })],
      DIALOG,
    ),
    shotOf(
      'slas',
      (current) => openTab(current, '/admin/settings/requests', 'SLAs'),
      (current) => [card(current, 'SLAs')],
    ),
    shotOf(
      // One type's times filled in, the others left empty, as an Admin would before adding it.
      'add-sla',
      async (current) => {
        await openTab(current, '/admin/settings/requests', 'SLAs');
        await card(current, 'SLAs').getByRole('button', { name: 'Add SLA' }).click();
        const dialog = current.getByRole('dialog', { name: 'Add an SLA' });
        await dialog.getByRole('textbox', { name: 'Name' }).fill('Weekend cover');
        const hotfix = dialog.getByRole('group', { name: 'Hotfix' });
        await hotfix
          .getByRole('group', { name: 'Response time' })
          .getByRole('spinbutton', { name: 'Hours' })
          .fill('1');
        await hotfix
          .getByRole('group', { name: 'Resolution time' })
          .getByRole('spinbutton', { name: 'Hours' })
          .fill('8');
        await expect(hotfix.getByRole('combobox', { name: 'Counted on' })).toHaveText('All days');
      },
      (current) => [current.getByRole('dialog', { name: 'Add an SLA' })],
      { ...DIALOG, height: 1100 },
    ),
    shotOf(
      'business-hours-and-closed-days',
      (current) => openTab(current, '/admin/settings/requests', 'Closed days'),
      (current) => [card(current, 'Business hours'), card(current, 'Closed days')],
    ),
    shotOf(
      'logged-time',
      (current) => openTab(current, '/admin/settings/requests', 'Time and reserved hours'),
      (current) => [card(current, 'Time and reserved hours'), card(current, 'Ratings')],
    ),
    shotOf(
      'tags-and-fields',
      (current) => openTab(current, '/admin/settings/requests', 'Fields'),
      (current) => [card(current, 'Tags'), card(current, 'Fields')],
    ),
    shotOf(
      'shared-replies',
      (current) => openTab(current, '/admin/settings/requests', 'Shared replies'),
      (current) => [card(current, 'Shared replies')],
    ),
    shotOf(
      // The seeded storage is a folder on this computer, whose path must never show: the picture
      // shows a bucket typed in instead, as an Admin would before testing and saving it.
      'attachments',
      async (current) => {
        await openTab(current, '/admin/settings/integrations', 'Attachments');
        const attachments = card(current, 'Attachments');
        await attachments.getByRole('checkbox', { name: 'People can attach files' }).check();
        await attachments.getByRole('combobox', { name: 'Storage' }).click();
        await current.getByRole('option', { name: /^An S3-compatible bucket/ }).click();
        await attachments
          .getByRole('textbox', { name: 'Service address' })
          .fill('https://your-account-id.r2.cloudflarestorage.com');
        await attachments.getByRole('textbox', { name: 'Region' }).fill('auto');
        await attachments.getByRole('textbox', { name: 'Bucket' }).fill('adiutor-attachments');
        await attachments
          .getByRole('textbox', { name: 'Access key ID' })
          .fill('2f6c0e7a9b4d4c1e8a3b5d7f9e1c3a5b');
        await attachments.getByLabel('Secret access key').fill('an-example-secret-access-key');
        await expect(attachments).not.toContainText('attachments-docs');
      },
      (current) => [card(current, 'Attachments')],
    ),
    shotOf(
      // Saving would sign in to the mailbox, which needs a real one: the picture shows an example
      // mailbox typed in, as an Admin would before testing and saving it.
      'incoming-mail',
      async (current) => {
        await openTab(current, '/admin/settings/integrations', 'Incoming mail');
        const incoming = card(current, 'Incoming mail');
        await incoming.getByRole('textbox', { name: 'Server' }).fill('imap.adiutor.dev');
        await incoming.getByRole('textbox', { name: 'Username' }).fill('support@adiutor.dev');
        await incoming.getByLabel('Password').fill('an-example-password');
        await incoming.getByRole('textbox', { name: 'Reply address' }).fill('support@adiutor.dev');
        await expect(
          incoming.getByRole('button', { name: 'Test and save incoming mail' }),
        ).toBeVisible();
      },
      (current) => [card(current, 'Incoming mail')],
    ),
    shotOf(
      'api',
      async (current) => {
        await openTab(current, '/admin/settings/integrations', 'API');
        await card(current, 'API').getByRole('checkbox', { name: 'Allow access tokens' }).check();
        await expect(
          card(current, 'API').getByRole('button', { name: 'Save API setting' }),
        ).toBeVisible();
      },
      (current) => [card(current, 'API')],
    ),
  ]);
  await page.context().close();
});
