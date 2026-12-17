/**
 * @file End-to-end tests of where pages put their content. The width every
 * signed-in page shares (decision 0084): on a wide screen each page's column
 * starts at the same place and has the same width, so the heading and tabs
 * stay put from page to page, and a form with a page to itself starts there
 * too. And the signed-out pages: their heading stays where it is when the form
 * below it changes, and the brand panel stays in view while a tall form
 * scrolls, on a screen it fits on. And every list's search is as tall as its
 * field, wherever the page puts it.
 */
import type { Page } from '@playwright/test';

import { findUserId, setProjects } from './support/db';
import { CLIENT_WATCHER, COMPANY_SLUG, PLATFORM_ADMIN, SEEDED_REQUESTS } from './support/fixtures';
import { inOrder } from './support/sequence';
import { signedInOnce } from './support/stored-sign-in';
import { expect, test } from './support/test';

/** Gives the staff Admin's sign-in cookies, signed in once for the spec. */
const adminCookies = signedInOnce(PLATFORM_ADMIN);

test.use({ reducedMotion: 'reduce' });

/**
 * Where a page's column starts and how wide it is, once the page has loaded.
 *
 * @param page - The browser page.
 * @param path - The page to open.
 * @returns The column's left edge and width, in pixels.
 */
async function columnBox(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // No part of it is still a placeholder.
  await expect(page.locator('#main [aria-busy="true"]')).toHaveCount(0);
  return page.evaluate(() => {
    const boxes = [...document.querySelectorAll('#main > *')]
      .map((element) => element.getBoundingClientRect())
      .filter((box) => box.width > 0);
    const left = Math.min(...boxes.map((box) => box.left));
    return { left, width: Math.max(...boxes.map((box) => box.right)) - left };
  });
}

test('every page has the same column on a wide screen', async ({ context, page }) => {
  await context.addCookies(adminCookies());
  await page.setViewportSize({ width: 1920, height: 1000 });
  const userId = await findUserId(CLIENT_WATCHER.email);

  const expected = await columnBox(page, '/requests');
  expect(expected.width).toBe(1200);

  await inOrder(
    [
      '/dashboard',
      '/requests/board',
      `/requests/AD-${SEEDED_REQUESTS.open.number}`,
      '/admin/users',
      `/admin/users/${userId}`,
      '/admin/companies',
      `/companies/${COMPANY_SLUG}/settings`,
      '/admin/reports',
      '/admin/logs',
      '/admin/settings',
      '/account',
      '/account/security',
    ],
    async (path) => {
      expect(await columnBox(page, path), path).toEqual(expected);
    },
  );

  // A form keeps a width that's comfortable to fill in, against the same edge.
  await inOrder(['/requests/new', '/admin/companies/new', '/admin/users/new'], async (path) => {
    const form = await columnBox(page, path);
    expect(form.left, path).toBe(expected.left);
    expect(form.width, path).toBeLessThan(expected.width);
  });
});

test('the search, Sort and the filters stay put when a longer value is chosen', async ({
  context,
  page,
}) => {
  await context.addCookies(adminCookies());
  await page.setViewportSize({ width: 1280, height: 900 });

  /**
   * Where the search, the Sort button and the first filter sit on a page of requests.
   *
   * @param path - The page, with its filters and sort.
   * @returns Their tops, rounded.
   */
  const tops = async (path: string) => {
    await page.goto(path);
    const main = page.getByRole('main');
    /**
     * The top of an element on the page.
     *
     * @param box - Its box, once measured.
     * @returns Its top, rounded; -1 when it isn't shown.
     */
    const top = async (box: Promise<{ y: number } | null>) => Math.round((await box)?.y ?? -1);
    return {
      search: await top(main.getByRole('search').boundingBox()),
      sort: await top(main.getByRole('button', { name: /^Sort requests/ }).boundingBox()),
      filter: await top(main.getByRole('button', { name: /^Company/ }).boundingBox()),
    };
  };

  const short = await tops('/requests');
  // A company with its URL name, and the longest sort.
  const long = await tops(`/requests?company=${COMPANY_SLUG}&sort=activity&dir=asc`);
  expect(long).toEqual(short);
  // Sort shares the search's row; the filters have one of their own under it.
  expect(short.sort).toBeLessThan(short.filter);
});

test('a search is as tall as its field on every list page with one', async ({
  context,
  page,
  putBack,
}) => {
  await context.addCookies(adminCookies());
  await page.setViewportSize({ width: 1280, height: 900 });
  // Projects and My tasks have a search too.
  putBack(() => setProjects(false));
  await setProjects(true);

  /**
   * The height of an element's box, rounded.
   *
   * @param box - Its box, once measured.
   * @returns Its height; -1 when it isn't shown.
   */
  const height = (box: { height: number } | null) => Math.round(box?.height ?? -1);

  // The search sits in a row: in a column, its basis would become its height.
  await inOrder(
    [
      '/requests',
      '/requests/board',
      '/admin/users',
      '/admin/companies',
      '/admin/logs',
      '/admin/logs/errors',
      '/projects',
      '/tasks',
    ],
    async (path) => {
      await page.goto(path);
      const search = page.getByRole('main').getByRole('search');
      const field = search.getByRole('searchbox');
      expect(height(await search.boundingBox()), path).toBe(height(await field.boundingBox()));
    },
  );
});

test('the sign-in page’s heading stays in place, and the brand panel in view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/auth');
  const heading = page.getByRole('heading', { level: 1 });
  const useLink = page.getByRole('button', { name: 'Sign in with an email link instead' });
  await expect(useLink).toBeVisible();
  const before = await heading.boundingBox();
  await useLink.click();
  await expect(page.getByLabel('Password')).toHaveCount(0);
  expect(await heading.boundingBox()).toEqual(before);

  // On a low laptop screen the form scrolls; the panel (hidden from assistive technology) doesn't.
  await page.getByRole('button', { name: 'Sign in with a password instead' }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 650 });
  const pitch = page.getByText('Get help without chasing emails.');
  // Measured only once the page has taken the new size.
  await expect(pitch).toBeInViewport({ ratio: 1 });
  const pitchBefore = await pitch.boundingBox();
  await page.mouse.move(300, 200);
  await page.mouse.wheel(0, 40);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(await pitch.boundingBox()).toEqual(pitchBefore);
});
