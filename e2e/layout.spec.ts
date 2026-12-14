/**
 * @file End-to-end test of the width every signed-in page shares (decision
 * 0084): on a wide screen each page's column starts at the same place and
 * has the same width, so the heading and tabs stay put from page to page, and
 * a form with a page to itself starts there too.
 */
import type { Page } from '@playwright/test';

import { findUserId } from './support/db';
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
