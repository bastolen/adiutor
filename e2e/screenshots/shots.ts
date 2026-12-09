/**
 * @file What the guide's screenshot specs share (`e2e/screenshots/*.spec.ts`): the docs seed's
 * people, the browser window the pictures are taken in, and `take`, which opens each screen once
 * and pictures the part a page explains in light and dark, at twice the screen's pixels.
 */
import path from 'node:path';

import type { Browser, Locator, Page } from '@playwright/test';

import {
  ADMIN_TOTP_SECRET,
  ALPHA_ADMIN_TOTP_SECRET,
  DOCS_SEED_NAMES,
  MANAGER_TOTP_SECRET,
  SEED_PASSWORD,
  seedAddress,
} from '../../scripts/seed-names';
import { markdownEditor, randomClientIp, type StorageState } from '../support/helpers';
import { inOrder } from '../support/sequence';
import { expect } from '../support/test';
import { GUIDE_SCREENS_DIR } from './settings';

/** The two modes every picture is taken in. */
const MODES = ['light', 'dark'] as const;

/** Space around what a picture shows, in CSS pixels, unless a shot says otherwise. */
const MARGIN = 16;

/** The browser window the pictures are taken in: a laptop's, at twice its pixels. */
const WINDOW = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 } as const;

/** A window wide enough for a page that uses the room (the board, the staff's lists). */
export const WIDE = 1600;

/** Adiutor Alpha's address in the app. */
export const ALPHA = `/companies/${DOCS_SEED_NAMES.companies.alpha.slug}`;

/** Avery Alpha, the Admin of Adiutor Alpha, with an authenticator app. */
export const AVERY = {
  email: seedAddress(DOCS_SEED_NAMES, 'alpha.admin'),
  password: SEED_PASSWORD,
  totpSecret: ALPHA_ADMIN_TOTP_SECRET,
};

/** Alex Admin, a staff Admin, with an authenticator app. */
export const ALEX = {
  email: seedAddress(DOCS_SEED_NAMES, 'admin'),
  password: SEED_PASSWORD,
  totpSecret: ADMIN_TOTP_SECRET,
};

/** Morgan Manager, a staff Manager, with an authenticator app. */
export const MORGAN = {
  email: seedAddress(DOCS_SEED_NAMES, 'manager'),
  password: SEED_PASSWORD,
  totpSecret: MANAGER_TOTP_SECRET,
};

/** One picture: what to open, and what on it to show. */
export interface Shot {
  /** The picture's name: `sign-in` becomes `sign-in-light.png` and `sign-in-dark.png`. */
  name: string;
  /** Opens the page and gets it into the state the picture shows (once, for both modes). */
  open: (page: Page) => Promise<void>;
  /** What the picture shows: the area that holds every one of these. */
  frame: (page: Page) => Locator[];
  /** The most of it to show, in CSS pixels from its top, for parts taller than they need be. */
  maxHeight?: number;
  /** Space around it, in CSS pixels ({@link MARGIN} when left out). */
  margin?: number;
  /** A wider window than the laptop's, for a page that uses the room (the board). */
  width?: number;
  /** A taller window than the laptop's, for a dialog taller than it (adding a webhook). */
  height?: number;
  /** Whether the focus stays where `open` left it (an open mention list needs it). */
  keepFocus?: boolean;
}

/** How a shot is taken, beyond what it opens and shows. */
export type ShotOptions = Pick<Shot, 'maxHeight' | 'margin' | 'width' | 'height' | 'keepFocus'>;

/**
 * A picture ({@link Shot}), from its parts.
 *
 * @param name - Its name.
 * @param open - Opens the page and gets it into the state the picture shows.
 * @param frame - What the picture shows.
 * @param options - How it's taken.
 * @returns The picture.
 */
export function shotOf(
  name: string,
  open: Shot['open'],
  frame: Shot['frame'],
  options: ShotOptions = {},
): Shot {
  return { name, open, frame, ...options };
}

/** A dialog's picture: just the dialog, without the dimmed page around it. */
export const DIALOG: ShotOptions = { margin: 0 };

/** A picture of the page's content column: it has room of its own, so no margin into the menu. */
export const CONTENT: ShotOptions = { margin: 0 };

/**
 * A wide page's content (`WidePage`: the staff's lists): it grows past the content column, so the
 * picture frames the page's own block, which holds its heading, rather than the column.
 *
 * @param page - The page.
 * @returns The page's content.
 */
export function wideContent(page: Page): Locator[] {
  return [page.locator('#main > div').filter({ has: page.getByRole('heading', { level: 1 }) })];
}

/**
 * The area of the page that holds every given element, with a margin, in the page's coordinates
 * (for a screenshot of the whole page, so parts taller than the window fit).
 *
 * @param page - The page.
 * @param targets - What the picture shows.
 * @param maxHeight - The most of it to show, from its top.
 * @param margin - Space around it.
 * @returns The area, clipped to the page.
 */
async function areaAround(
  page: Page,
  targets: Locator[],
  maxHeight: number | undefined,
  margin: number,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const boxes = await Promise.all(
    targets.map(async (target) => {
      await expect(target).toBeVisible();
      return target.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return {
          left: box.left + window.scrollX,
          top: box.top + window.scrollY,
          right: box.right + window.scrollX,
          bottom: box.bottom + window.scrollY,
        };
      });
    }),
  );
  const pageSize = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
  }));
  const left = Math.max(0, Math.min(...boxes.map((box) => box.left)) - margin);
  const top = Math.max(0, Math.min(...boxes.map((box) => box.top)) - margin);
  const right = Math.min(pageSize.width, Math.max(...boxes.map((box) => box.right)) + margin);
  const bottom = Math.min(pageSize.height, Math.max(...boxes.map((box) => box.bottom)) + margin);
  const height = bottom - top;
  return {
    x: left,
    y: top,
    width: right - left,
    height: maxHeight === undefined ? height : Math.min(height, maxHeight + 2 * margin),
  };
}

/**
 * Loads and decodes every image in what a picture shows, lazy ones included (file previews load
 * only near the screen), so none is missing from the picture.
 *
 * @param targets - What the picture shows.
 */
async function loadImages(targets: Locator[]): Promise<void> {
  await Promise.all(
    targets.map((target) =>
      target.evaluate(async (element) => {
        const images = [...element.querySelectorAll('img')];
        images.forEach((image) => {
          // A lazy image the picture shows loads now, wherever it is on the page.
          // eslint-disable-next-line no-param-reassign -- The page's own image, made to load.
          image.loading = 'eager';
        });
        await Promise.all(images.map((image) => image.decode().catch(() => undefined)));
      }),
    ),
  );
}

/**
 * Leaves the version line out of a picture (`data-build-info`, decision 0067): it tells staff
 * Admins which commit runs, so it would change with every build the pictures are taken from. It's
 * hidden as if it weren't there, which is how the sidebar of the docs seed's staff (named Adiutor)
 * looks without it.
 *
 * @param page - The page about to be pictured.
 */
export async function hideBuildInfo(page: Page): Promise<void> {
  await page.addStyleTag({ content: '[data-build-info] { display: none !important; }' });
}

/**
 * Takes pictures on one page, in both modes, into a section's folder: each shot is opened once,
 * nothing is left focused or hovered, the version line is left out (`hideBuildInfo`), then it's
 * pictured in light and in dark (the theme follows the system's mode, which the browser switches
 * without a reload).
 *
 * @param page - The page, signed in as whoever the pictures show.
 * @param section - The guide's section, the folder the pictures go in (e.g. `using`).
 * @param shots - The pictures, in the order they're taken.
 */
export async function take(page: Page, section: string, shots: Shot[]): Promise<void> {
  await inOrder(shots, async (shot) => {
    await page.setViewportSize({
      width: shot.width ?? WINDOW.viewport.width,
      height: shot.height ?? WINDOW.viewport.height,
    });
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await shot.open(page);
    await hideBuildInfo(page);
    if (!shot.keepFocus) {
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
    }
    // Nothing hovered: the pointer waits in the window's corner, away from every control.
    await page.mouse.move(
      (shot.width ?? WINDOW.viewport.width) - 1,
      (shot.height ?? WINDOW.viewport.height) - 1,
    );
    await inOrder(MODES, async (colorScheme) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await loadImages(shot.frame(page));
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        });
      });
      await page.screenshot({
        path: path.join(GUIDE_SCREENS_DIR, section, `${shot.name}-${colorScheme}.png`),
        fullPage: true,
        clip: await areaAround(page, shot.frame(page), shot.maxHeight, shot.margin ?? MARGIN),
        animations: 'disabled',
        caret: 'hide',
      });
    });
  });
}

/**
 * Opens a new window for the pictures: signed in with the given cookies, or signed out, from an
 * address of its own (the sign-in limits count per address).
 *
 * @param browser - The browser.
 * @param storageState - The sign-in cookies, or nothing to stay signed out.
 * @returns The window's page.
 */
export async function newWindow(browser: Browser, storageState?: StorageState): Promise<Page> {
  const context = await browser.newContext({
    ...WINDOW,
    // A window opened here doesn't get the config's `use`: the language and zone are set again,
    // so dates (and the browser's own date fields) show as in English (US).
    locale: 'en-US',
    timezoneId: 'Europe/Amsterdam',
    storageState,
    extraHTTPHeaders: { 'X-Forwarded-For': randomClientIp() },
  });
  return context.newPage();
}

/**
 * Opens a request from a list by its title, by its address rather than a click, so the pointer
 * doesn't rest on the page it opens.
 *
 * @param page - The page, on a list that shows the request.
 * @param title - The request's title.
 */
export async function openRequest(page: Page, title: string): Promise<void> {
  const href = await page
    .getByRole('link', { name: title, exact: true })
    .first()
    .getAttribute('href');
  expect(href).not.toBeNull();
  await page.goto(href ?? '');
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
}

/**
 * A card on the page, by its exact title (a pattern for a title with a count or a name in it).
 *
 * @param page - The page.
 * @param title - The card's title.
 * @returns The card.
 */
export function card(page: Page, title: string | RegExp): Locator {
  return page.getByRole('region', { name: title, exact: typeof title === 'string' });
}

/**
 * Writes in a Markdown field (a reply, a description) once its editor has taken over.
 *
 * @param page - The page.
 * @param field - The field's label.
 * @param text - What to write.
 */
export async function write(page: Page, field: string, text: string): Promise<void> {
  await (await markdownEditor(page, field)).fill(text);
}

/**
 * Opens a user's page, or one of its tabs, from the users list (as a staff member).
 *
 * @param page - The page, signed in as staff who see users.
 * @param name - The user's name.
 * @param tab - The tab's path after the user's address (`/manage`), or nothing for the Overview.
 */
export async function openUserPage(page: Page, name: string, tab = ''): Promise<void> {
  await page.goto('/admin/users');
  const href = await page.getByRole('link', { name, exact: true }).first().getAttribute('href');
  expect(href).not.toBeNull();
  await page.goto(`${href ?? ''}${tab}`);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}
