/**
 * @file The pictures in the guide's "Using Adiutor" section (`sites/docs`): the screens people at
 * a company see (its reserved hours among them), as the docs seed's Avery Alpha (an Admin of Adiutor Alpha, with an authenticator
 * app) sees them, plus the sign-in pages signed out. Each picture is a crop of the part a page
 * explains, at twice the screen's pixels, in light and dark, written to
 * `sites/docs/src/assets/screens/using/<name>-<mode>.png` (`shots.ts`).
 *
 * Nothing here changes the seeded data, so the README's and the website's pictures stay as the
 * seed has them; the solution and held mail pictures, which do change it, are in
 * `using-solution.changes.spec.ts` and `using-mail.changes.spec.ts`, which run after every other
 * spec.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { DOCS_SEED_NAMES } from '../../scripts/seed-names';
import { fillAndSubmitSignIn, markdownEditor, storageStateFor } from '../support/helpers';
import { expect, test } from '../support/test';
import { GUIDE_SCREENS_DIR } from './settings';
import {
  ALPHA,
  AVERY,
  card,
  CONTENT,
  DIALOG,
  newWindow,
  openRequest,
  shotOf,
  take,
  WIDE,
  write,
} from './shots';

/** The section, and the folder its pictures go in. */
const SECTION = 'using';

/** The seeded request most pictures show: reopened, with replies from both sides and files. */
const INVOICES_REQUEST = 'Wrong address on invoices';

/** The seeded request with logged time on it, some of it counting and some shown to the company. */
const INTRANET_REQUEST = 'Move the intranet to the new server';

/** The seeded request that's done and not rated yet, which the rating picture is taken on. */
const DONE_REQUEST = 'New colleague needs access to the shared mailbox';

/** Each test takes many pictures, opening a page for each: more than the 30-second default. */
test.describe.configure({ timeout: 180_000 });

test.beforeAll(async () => {
  await mkdir(path.join(GUIDE_SCREENS_DIR, SECTION), { recursive: true });
});

/**
 * Opens the request most pictures show, from Adiutor Alpha's list.
 *
 * @param page - The page, signed in as Avery.
 */
async function openInvoicesRequest(page: Page): Promise<void> {
  await page.goto(ALPHA);
  await openRequest(page, INVOICES_REQUEST);
}

/**
 * Opens the request with logged time on it, from Adiutor Alpha's list.
 *
 * @param page - The page, signed in as Avery.
 */
async function openIntranetRequest(page: Page): Promise<void> {
  await page.goto(ALPHA);
  await openRequest(page, INTRANET_REQUEST);
}

test('signing in', async ({ browser }) => {
  const page = await newWindow(browser);
  /**
   * The sign-in pages' form: the column beside the brand's half of the window.
   *
   * @param current - The page.
   * @returns The form's column.
   */
  const form = (current: Page): Locator[] => [current.locator('#main > div')];
  await take(page, SECTION, [
    shotOf(
      'sign-in',
      async (current) => {
        await current.goto('/auth');
        await expect(current.getByRole('heading', { name: /^Sign in to/ })).toBeVisible();
      },
      form,
    ),
    shotOf(
      'second-step',
      async (current) => {
        await current.goto('/auth');
        await fillAndSubmitSignIn(current, AVERY);
        await expect(current).toHaveURL(/\/auth\/two-factor/);
        await expect(current.getByRole('textbox', { name: 'Code', exact: true })).toBeVisible();
      },
      form,
    ),
  ]);
  await page.context().close();
});

test("a company's screens, as its Admin sees them", async ({ browser }) => {
  const page = await newWindow(browser, await storageStateFor(browser, AVERY));
  await take(page, SECTION, [
    shotOf(
      'dashboard',
      async (current) => {
        await current.goto('/dashboard');
        await expect(card(current, /^Your compan/)).toBeVisible();
      },
      (current) => [current.locator('#main')],
      { ...CONTENT, maxHeight: 640 },
    ),
    shotOf(
      'company-list',
      async (current) => {
        await current.goto(ALPHA);
        await expect(current.getByRole('link', { name: INVOICES_REQUEST })).toBeVisible();
      },
      (current) => [current.locator('#main')],
      { ...CONTENT, maxHeight: 760 },
    ),
    shotOf(
      'search-results',
      async (current) => {
        // A word in Morgan's reply, so the result says where it was found, and by whom.
        await current.goto(`${ALPHA}?q=fixed`);
        await expect(current.getByText(/^In a reply by/).first()).toBeVisible();
      },
      (current) => [current.locator('#main')],
      { ...CONTENT, maxHeight: 760 },
    ),
    shotOf(
      'board-lanes',
      async (current) => {
        await current.goto('/requests/board');
        await expect(current.getByRole('group', { name: 'Lanes' })).toBeVisible();
      },
      (current) => [current.getByRole('group', { name: 'Lanes' })],
      // The board uses the room of a wider screen: all five lanes show from 1,600 pixels.
      { width: WIDE, margin: 0, maxHeight: 560 },
    ),
    shotOf('request-details', openInvoicesRequest, (current) => [
      card(current, 'Details'),
      card(current, 'Dates and deadlines'),
    ]),
    shotOf('conversation', openInvoicesRequest, (current) => [card(current, 'Conversation')], {
      maxHeight: 900,
    }),
    shotOf('file-tiles', openInvoicesRequest, (current) => [card(current, 'Description')]),
    shotOf(
      'file-viewer',
      async (current) => {
        await openInvoicesRequest(current);
        await card(current, 'Description')
          .getByRole('button', { name: /^Open invoice/ })
          .click();
        await expect(current.getByRole('dialog')).toBeVisible();
      },
      (current) => [current.getByRole('dialog')],
      DIALOG,
    ),
    shotOf(
      'mention',
      async (current) => {
        await openInvoicesRequest(current);
        await (await markdownEditor(current, 'Your reply')).click();
        await current.keyboard.type('Thanks! I’ll check the next invoice email. @Mo');
        await expect(current.getByRole('listbox', { name: 'People to mention' })).toBeVisible();
      },
      (current) => [
        current
          .locator('form')
          .filter({ has: current.getByRole('button', { name: 'Send reply' }) }),
        current.getByRole('listbox', { name: 'People to mention' }),
      ],
      // The list of people shows only while the editor has the focus.
      { keepFocus: true },
    ),
    shotOf('company-time', openIntranetRequest, (current) => [card(current, 'Time')]),
    shotOf(
      'company-hours',
      async (current) => {
        await current.goto(`${ALPHA}/hours`);
        await expect(card(current, 'Bundles')).toContainText('ORD-0042');
      },
      (current) => [card(current, 'Reserved hours'), card(current, 'Bundles')],
    ),
    shotOf(
      'company-hours-months',
      async (current) => {
        await current.goto(`${ALPHA}/hours`);
        await expect(card(current, 'By month').getByRole('application')).toBeVisible();
      },
      (current) => [card(current, 'By month'), card(current, 'Time')],
      { maxHeight: 1300 },
    ),
    shotOf(
      'members',
      async (current) => {
        await current.goto(`${ALPHA}/members`);
        await expect(card(current, 'Members')).toBeVisible();
      },
      (current) => [card(current, 'Members')],
    ),
    shotOf(
      'invite-links',
      async (current) => {
        await current.goto(`${ALPHA}/members`);
        await expect(card(current, 'Invite links')).toBeVisible();
      },
      (current) => [card(current, 'Invite links')],
    ),
    shotOf(
      'preferences',
      async (current) => {
        await current.goto('/account/preferences');
        await expect(card(current, 'Emails')).toBeVisible();
      },
      (current) => [current.locator('#main')],
      CONTENT,
    ),
    shotOf(
      'security',
      async (current) => {
        await current.goto('/account/security');
        await expect(card(current, 'Sign-in')).toBeVisible();
      },
      (current) => [card(current, 'Passkeys'), card(current, 'Sign-in')],
    ),
    shotOf(
      // Nothing is sent: the dialog shows 4 stars chosen.
      'rate-request',
      async (current) => {
        // By its number (the seed's second request): it's far down Alpha's list, behind a year of history.
        await current.goto('/requests/AD-2');
        await expect(current.getByRole('heading', { level: 1, name: DONE_REQUEST })).toBeVisible();
        await card(current, 'Details').getByRole('button', { name: 'Rate this request' }).click();
        const dialog = current.getByRole('dialog', { name: 'Rate this request' });
        await dialog.getByRole('radio', { name: '4 stars' }).check();
        await expect(dialog.getByRole('radio', { name: '4 stars' })).toBeChecked();
      },
      (current) => [current.getByRole('dialog')],
      DIALOG,
    ),
    shotOf(
      // Last: the form is left filled in.
      'new-request',
      async (current) => {
        await current.goto(`/requests/new?company=${DOCS_SEED_NAMES.companies.alpha.slug}`);
        await current
          .getByRole('textbox', { name: 'Title' })
          .fill('The invoice email still shows our old address');
        await current.getByRole('combobox', { name: 'Type' }).click();
        await current.getByRole('option', { name: /^Bug/ }).click();
        await write(
          current,
          'Description',
          'Since AD-3 the PDF has our new address, but the email that carries it still says Keizersgracht. Could you change the email too?',
        );
        // The company's required field, as the seed sets it up: the order AD-3 is about.
        await current.getByRole('textbox', { name: /^Order number/ }).fill('4500012288');
      },
      (current) => [
        current
          .locator('form')
          .filter({ has: current.getByRole('button', { name: 'Raise request' }) }),
      ],
    ),
  ]);
  await page.context().close();
});
