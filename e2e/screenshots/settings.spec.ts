/**
 * @file The pictures in the guide's "Settings" section (`sites/docs`): the Settings tabs as the
 * docs seed's Alex Admin (a staff Admin, with an authenticator app) sees them. Each picture is a
 * crop of the part a page explains (a card, or a setting's dialog), at twice the screen's pixels,
 * in light and dark, written to `sites/docs/src/assets/screens/settings/<name>-<mode>.png`
 * (`shots.ts`).
 *
 * Nothing here is saved: dialogs that show an example (brand colours, a request type, an SLA, a
 * storage, a mailbox for replies, GitHub's credentials) are filled in and left. The pictures that need something saved
 * (a mail server, a webhook) are in `settings.changes.spec.ts`, which runs after every other spec.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import type { Page } from '@playwright/test';

import { openSetting, storageStateFor } from '../support/helpers';
import { expect, test } from '../support/test';
import { GUIDE_SCREENS_DIR, SCREENSHOTS_BASE_URL } from './settings';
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
      (current) => openTab(current, '/admin/settings', 'Basics'),
      (current) => [
        current.getByRole('heading', { level: 1, name: 'Settings' }),
        card(current, 'Basics'),
      ],
    ),
    shotOf(
      'logo-icon',
      (current) => openTab(current, '/admin/settings', 'Branding'),
      (current) => [card(current, 'Branding')],
    ),
    shotOf(
      'brand-colours',
      async (current) => {
        await openTab(current, '/admin/settings', 'Branding');
        const colours = await openSetting(current, 'Brand colours');
        // An orange too light for white text on it, which light mode makes darker, and a warm tint.
        await colours.getByRole('textbox', { name: 'Accent', exact: true }).fill('#e8590c');
        await colours.getByRole('textbox', { name: 'Tint', exact: true }).fill('#433422');
        await expect(colours.getByText(/^Made darker/)).toBeVisible();
      },
      (current) => [current.getByRole('dialog', { name: 'Brand colours', exact: true })],
      // The dialog holds the preview too, so it is taller than the laptop's window.
      { ...DIALOG, height: 1100 },
    ),
    shotOf(
      // Nothing is saved: GitHub would refuse the example. The callback address is this server's own,
      // so the picture shows it on the address the guide uses.
      'sign-in-provider',
      async (current) => {
        await openTab(current, '/admin/settings', 'Sign-in providers');
        await current.getByRole('button', { name: 'Set up GitHub' }).click();
        const dialog = current.getByRole('dialog', { name: 'Sign in with GitHub' });
        await dialog
          .getByText(`${SCREENSHOTS_BASE_URL}/api/auth/callback/github`)
          .evaluate((element) => {
            element.replaceChildren('https://adiutor.dev/api/auth/callback/github');
          });
        await dialog.getByRole('textbox', { name: 'Client ID' }).fill('Ov23liAdiutor0842');
        await dialog.getByLabel('Client secret').fill('an-example-client-secret');
      },
      (current) => [current.getByRole('dialog', { name: 'Sign in with GitHub' })],
      DIALOG,
    ),
    shotOf(
      // Nothing is saved: Microsoft would refuse the example.
      'sign-in-microsoft',
      async (current) => {
        await openTab(current, '/admin/settings', 'Sign-in providers');
        await current.getByRole('button', { name: 'Set up Microsoft' }).click();
        const dialog = current.getByRole('dialog', { name: 'Sign in with Microsoft' });
        await dialog
          .getByText(`${SCREENSHOTS_BASE_URL}/api/auth/callback/microsoft`)
          .evaluate((element) => {
            element.replaceChildren('https://adiutor.dev/api/auth/callback/microsoft');
          });
        await dialog
          .getByRole('textbox', { name: 'Client ID' })
          .fill('00000000-aaaa-4bbb-8ccc-000000000842');
        await dialog.getByLabel('Client secret').fill('an-example-client-secret');
        await dialog
          .getByRole('textbox', { name: 'Directory (tenant) ID' })
          .fill('00000000-aaaa-4bbb-8ccc-000000000001');
      },
      (current) => [current.getByRole('dialog', { name: 'Sign in with Microsoft' })],
      // Taller than GitHub's, so it needs more of a window.
      { ...DIALOG, height: 1100 },
    ),
    shotOf(
      'staff-people',
      (current) => openTab(current, '/admin/settings/staff', 'People'),
      (current) => [card(current, 'People')],
    ),
    shotOf(
      'staff-invite',
      async (current) => {
        await openTab(current, '/admin/settings/staff', 'People');
        await card(current, 'People').getByRole('button', { name: 'Invite', exact: true }).click();
        await expect(current.getByRole('dialog', { name: 'Invite by email' })).toBeVisible();
      },
      (current) => [current.getByRole('dialog', { name: 'Invite by email' })],
      DIALOG,
    ),
    shotOf(
      'request-settings',
      (current) => openTab(current, '/admin/settings/requests', 'Basics'),
      (current) => [card(current, 'Basics')],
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
      (current) => openTab(current, '/admin/settings/slas', 'SLAs'),
      (current) => [card(current, 'SLAs')],
    ),
    shotOf(
      // One type's times filled in, the others left empty, as an Admin would before adding it.
      'add-sla',
      async (current) => {
        await openTab(current, '/admin/settings/slas', 'SLAs');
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
      (current) => openTab(current, '/admin/settings/slas', 'Working time'),
      (current) => [card(current, 'Working time')],
    ),
    shotOf(
      'logged-time',
      async (current) => {
        await openTab(current, '/admin/settings/requests', 'Basics');
        await openSetting(current, 'Time and reserved hours');
      },
      (current) => [current.getByRole('dialog', { name: 'Time and reserved hours', exact: true })],
      // The dialog is taller than the laptop's window, which would cut it off.
      { ...DIALOG, height: 1200 },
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
        await openTab(current, '/admin/settings/requests', 'Attachments');
        const attachments = await openSetting(current, 'Where files are kept');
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
      (current) => [current.getByRole('dialog', { name: 'Where files are kept', exact: true })],
      { ...DIALOG, height: 1200 },
    ),
    shotOf(
      // Saving would sign in to the mailbox, which needs a real one: the picture shows an example
      // mailbox typed in, as an Admin would before testing and saving it.
      'incoming-mail',
      async (current) => {
        await openTab(current, '/admin/settings', 'Email');
        const incoming = await openSetting(current, 'Incoming mail');
        await incoming.getByRole('textbox', { name: 'Server' }).fill('imap.adiutor.dev');
        await incoming.getByRole('textbox', { name: 'Username' }).fill('support@adiutor.dev');
        await incoming.getByLabel('Password').fill('an-example-password');
        await incoming.getByRole('textbox', { name: 'Reply address' }).fill('support@adiutor.dev');
        await expect(
          incoming.getByRole('button', { name: 'Test and save incoming mail' }),
        ).toBeVisible();
      },
      (current) => [current.getByRole('dialog', { name: 'Incoming mail', exact: true })],
      { ...DIALOG, height: 1100 },
    ),
    shotOf(
      'api',
      async (current) => {
        // Nothing is turned on: the row, with its button, as it is until an Admin turns the API on.
        await openTab(current, '/admin/settings/integrations', 'API');
        await expect(
          card(current, 'API').getByRole('button', { name: 'Turn on Access tokens' }),
        ).toBeVisible();
      },
      (current) => [card(current, 'API')],
    ),
  ]);
  await page.context().close();
});
