/**
 * @file The guide's pictures of deleting for good and of copies of a
 * company's data (decisions 0099, 0102 to 0104), from the docs seed: the
 * dialogs that delete a request and plan a company's deletion, which it opens
 * and never sends, the notice of Adiutor Epsilon's planned deletion, and
 * Adiutor Alpha's Data tab with the copies the seed made, as its Admin and as
 * a staff Admin. It changes nothing, so it runs with the other pictures.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import type { Page } from '@playwright/test';

import { DOCS_SEED_NAMES } from '../../scripts/seed-names';
import { storageStateFor } from '../support/helpers';
import { expect, test } from '../support/test';
import { GUIDE_SCREENS_DIR } from './settings';
import {
  ALEX,
  ALPHA,
  AVERY,
  card,
  CONTENT,
  DIALOG,
  newWindow,
  openRequest,
  shotOf,
  take,
} from './shots';

/** The seeded request whose Delete dialog is pictured; the dialog is never sent. */
const CHECKOUT_REQUEST = 'Checkout shows an error after paying';

/** The deactivated company whose Delete dialog is pictured. */
const GAMMA = DOCS_SEED_NAMES.companies.gamma;

/** The company whose deletion the seed planned. */
const EPSILON = DOCS_SEED_NAMES.companies.epsilon;

/** The title of the Data tab's card on Adiutor Alpha. */
const DATA_CARD = `Copy of ${DOCS_SEED_NAMES.companies.alpha.name}’s data`;

/** Opening dialogs and pages one after the other takes longer than the 30-second default. */
test.describe.configure({ timeout: 240_000 });

test.beforeAll(async () => {
  await mkdir(path.join(GUIDE_SCREENS_DIR, 'staff'), { recursive: true });
  await mkdir(path.join(GUIDE_SCREENS_DIR, 'using'), { recursive: true });
});

/**
 * The page's content column.
 *
 * @param page - The page.
 * @returns The column.
 */
const content = (page: Page) => [page.locator('#main')];

/**
 * The open dialog.
 *
 * @param page - The page.
 * @returns The dialog.
 */
const dialog = (page: Page) => [page.getByRole('dialog')];

test('deleting for good and the staff’s copy, as a staff Admin sees them', async ({ browser }) => {
  const page = await newWindow(browser, await storageStateFor(browser, ALEX));
  await take(page, 'staff', [
    shotOf(
      'delete-request',
      async (current) => {
        await current.goto('/requests');
        await openRequest(current, CHECKOUT_REQUEST);
        await current.getByRole('button', { name: 'Delete request…' }).click();
        await expect(current.getByRole('dialog')).toBeVisible();
      },
      dialog,
      DIALOG,
    ),
    shotOf(
      'delete-company',
      async (current) => {
        await current.goto(`/companies/${GAMMA.slug}/settings`);
        await current.getByRole('button', { name: 'Delete for good…' }).click();
        await expect(current.getByRole('dialog')).toBeVisible();
      },
      dialog,
      DIALOG,
    ),
    shotOf(
      'company-deletion-notice',
      async (current) => {
        await current.goto(`/companies/${EPSILON.slug}/settings`);
        await expect(current.getByRole('button', { name: 'Cancel the deletion' })).toBeVisible();
      },
      content,
      { ...CONTENT, maxHeight: 520 },
    ),
    shotOf(
      'company-data-staff',
      async (current) => {
        await current.goto(`${ALPHA}/data`);
        await expect(card(current, DATA_CARD)).toBeVisible();
      },
      (current) => [card(current, DATA_CARD)],
    ),
  ]);
});

test('the Data tab, as a company’s Admin sees it', async ({ browser }) => {
  const page = await newWindow(browser, await storageStateFor(browser, AVERY));
  await take(page, 'using', [
    shotOf(
      'company-data',
      async (current) => {
        await current.goto(`${ALPHA}/data`);
        await expect(card(current, DATA_CARD)).toBeVisible();
      },
      (current) => [card(current, DATA_CARD)],
    ),
  ]);
});
