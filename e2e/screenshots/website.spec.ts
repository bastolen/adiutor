/**
 * @file The pictures of Adiutor in the README and on adiutor.dev: a request,
 * the board, a company's Hours tab, and a project's overview, its board and
 * one of its tasks, as Alex Admin of the docs seed sees them, in light and
 * dark, without the version line staff Admins see (`hideBuildInfo`). Each is
 * written once, 1600 pixels wide, to `sites/shared/screens/`: the README
 * shows the request and the two boards, the website all six.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import type { Page } from '@playwright/test';

import {
  ADMIN_TOTP_SECRET,
  DOCS_SEED_NAMES,
  SEED_PASSWORD,
  seedAddress,
} from '../../scripts/seed-names';
import { storageStateFor } from '../support/helpers';
import { inOrder } from '../support/sequence';
import { expect, test } from '../support/test';
import { SHARED_SCREENS_DIR } from './settings';
import { ALPHA, card, hideBuildInfo, loadImages } from './shots';

/** The two modes every picture is taken in. */
const MODES = ['light', 'dark'] as const;

/** One picture: the page it shows and the browser window it's taken in. */
interface Shot {
  /** The picture's name: `request` becomes `request-light.png` and `request-dark.png`. */
  name: string;
  /** Opens the page, signed in, and waits until it shows what the picture is of. */
  open: (page: Page) => Promise<void>;
  /** The window, in CSS pixels: times `scale`, it's 1600 pixels wide. */
  viewport: { width: number; height: number };
  /** Device pixels per CSS pixel. */
  scale: number;
}

/** The pictures, in the order they're taken. */
const SHOTS: Shot[] = [
  {
    name: 'request',
    /**
     * Opens a reopened request, with replies from both sides and its details.
     *
     * @param page - The signed-in page.
     */
    open: async (page) => {
      await page.goto('/requests');
      // Opened by its address, not a click, so the mouse doesn't rest on the page it opens.
      const href = await page
        .getByRole('link', { name: 'Wrong address on invoices' })
        .getAttribute('href');
      expect(href).not.toBeNull();
      await page.goto(href ?? '');
      await expect(
        page.getByRole('heading', { level: 1, name: 'Wrong address on invoices' }),
      ).toBeVisible();
    },
    viewport: { width: 1600, height: 1000 },
    scale: 1,
  },
  {
    name: 'board',
    /**
     * Opens the board of every company's requests.
     *
     * @param page - The signed-in page.
     */
    open: async (page) => {
      await page.goto('/requests/board');
      await expect(page.getByRole('heading', { level: 1, name: 'Requests' })).toBeVisible();
    },
    viewport: { width: 1280, height: 934 },
    scale: 1.25,
  },
  {
    name: 'hours',
    /**
     * Opens Adiutor Alpha's Hours tab: what's left of its reserved hours, and its bundles.
     *
     * @param page - The signed-in page.
     */
    open: async (page) => {
      await page.goto(`${ALPHA}/hours`);
      await expect(card(page, 'Reserved hours')).toContainText('left');
    },
    viewport: { width: 1280, height: 934 },
    scale: 1.25,
  },
  {
    name: 'project-overview',
    /**
     * Opens the overview of the project "Website relaunch": its numbers and its milestones.
     *
     * @param page - The signed-in page.
     */
    open: async (page) => {
      await page.goto('/projects/WEB');
      await expect(card(page, 'Milestones')).toContainText('Launch');
    },
    viewport: { width: 1600, height: 1100 },
    scale: 1,
  },
  {
    name: 'project-board',
    /**
     * Opens that project's board of tasks.
     *
     * @param page - The signed-in page.
     */
    open: async (page) => {
      await page.goto('/projects/WEB/board');
      await expect(page.getByRole('button', { name: 'Move WEB-4' })).toBeVisible();
    },
    viewport: { width: 1600, height: 1000 },
    scale: 1,
  },
  {
    name: 'task',
    /**
     * Opens one of its tasks, with a checklist, subtasks and its details.
     *
     * @param page - The signed-in page.
     */
    open: async (page) => {
      await page.goto('/tasks/WEB-5');
      await expect(card(page, 'Details')).toContainText('Launch');
    },
    viewport: { width: 1600, height: 1100 },
    scale: 1,
  },
];

test('the README and the website', async ({ browser }) => {
  const signedIn = await storageStateFor(browser, {
    email: seedAddress(DOCS_SEED_NAMES, 'admin'),
    password: SEED_PASSWORD,
    totpSecret: ADMIN_TOTP_SECRET,
  });
  await mkdir(SHARED_SCREENS_DIR, { recursive: true });
  await inOrder(SHOTS, async (shot) => {
    const context = await browser.newContext({
      storageState: signedIn,
      viewport: shot.viewport,
      deviceScaleFactor: shot.scale,
    });
    const page = await context.newPage();
    await inOrder(MODES, async (colorScheme) => {
      await page.emulateMedia({ colorScheme });
      await shot.open(page);
      // Everything has loaded, as the guide's pictures wait for (`take`).
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
      await hideBuildInfo(page);
      await loadImages([page.locator('body')]);
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      await page.screenshot({
        path: path.join(SHARED_SCREENS_DIR, `${shot.name}-${colorScheme}.png`),
        animations: 'disabled',
        caret: 'hide',
      });
    });
    await context.close();
  });
});
