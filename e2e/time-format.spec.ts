/**
 * @file End-to-end tests for a person's own time format: the toggle on the
 * Preferences tab changes the clock on every page at once, also from the
 * keyboard alone, it comes along to another browser at sign-in, and "Use the
 * default" goes back to the default. The default itself is in
 * `settings.spec.ts`.
 */
import type { Page } from '@playwright/test';

import { savedTimeFormatOf, storeRequest } from './support/db';
import { COMPANY_SLUG } from './support/fixtures';
import { createFreshAccount, signIn, toasts, whenHydrated } from './support/helpers';
import { expect, test } from './support/test';

/** The password of the accounts these tests make. */
const PASSWORD = 'e2e-time-format-password';

/**
 * Stores a request from the afternoon, so its time shows which clock a page
 * uses.
 *
 * @param raisedBy - The account's address.
 * @returns The request's page.
 */
async function storeAfternoonRequest(raisedBy: string): Promise<string> {
  const number = await storeRequest({
    companySlug: COMPANY_SLUG,
    raisedBy,
    title: 'Raised in the afternoon',
    at: new Date('2026-11-18T14:05:00Z'),
  });
  return `/requests/AD-${number}`;
}

/**
 * The card on a request's page that shows when it was raised.
 *
 * @param page - The browser page.
 * @returns The card.
 */
const dates = (page: Page) => page.getByRole('region', { name: 'Dates' });

test('the toggle changes the clock on every page, and comes along to another browser', async ({
  page,
  browser,
}) => {
  const email = await createFreshAccount(page, { name: 'Clock Tester', password: PASSWORD });
  const request = await storeAfternoonRequest(email);
  await page.goto(request);
  await expect(dates(page)).toContainText('Nov 18, 2026, 14:05');

  await page.goto('/account/preferences');
  const toggle = page.getByRole('group', { name: 'Time format' });
  await expect(toggle).toHaveAccessibleDescription('Follows the default');
  await expect(toggle.getByRole('button', { name: '24-hour' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await toggle.getByRole('button', { name: '12-hour' }).click();

  await expect(toasts(page)).toContainText('Time format saved.');
  await expect(toggle).toHaveAccessibleDescription('Your choice');
  await expect(toggle.getByRole('button', { name: '12-hour' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await savedTimeFormatOf(email)).toBe('12h');
  await page.goto(request);
  await expect(dates(page)).toContainText(/Nov 18, 2026, 2:05\sPM/);

  // Another browser learns it at sign-in.
  const elsewhere = await browser.newContext();
  try {
    const other = await elsewhere.newPage();
    await signIn(other, { email, password: PASSWORD });
    await other.goto(request);
    await expect(dates(other)).toContainText(/Nov 18, 2026, 2:05\sPM/);
  } finally {
    await elsewhere.close();
  }
});

test('the toggle works from the keyboard alone, and goes back to the default', async ({ page }) => {
  const email = await createFreshAccount(page, { name: 'Keyboard Clock', password: PASSWORD });
  const request = await storeAfternoonRequest(email);
  await page.goto('/account/preferences');
  await whenHydrated(page);
  const toggle = page.getByRole('group', { name: 'Time format' });
  const twelve = toggle.getByRole('button', { name: '12-hour' });
  const reset = page.getByRole('button', { name: 'Use the default time format' });
  await expect(reset).toHaveCount(0);

  await page.getByRole('button', { name: 'Edit Time zone' }).focus();
  await page.keyboard.press('Tab');
  await expect(twelve).toBeFocused();
  await page.keyboard.press('Enter');

  // The page loads afresh, with the focus back on the side that's on now.
  await expect(toasts(page)).toContainText('Time format saved.');
  await expect(twelve).toHaveAttribute('aria-pressed', 'true');
  await expect(twelve).toBeFocused();

  await page.keyboard.press('Shift+Tab');
  await expect(reset).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(reset).toHaveCount(0);
  await expect(toggle).toHaveAccessibleDescription('Follows the default');
  await expect(toggle.getByRole('button', { name: '24-hour' })).toBeFocused();
  await expect.poll(() => savedTimeFormatOf(email)).toBeNull();
  await page.goto(request);
  await expect(dates(page)).toContainText('Nov 18, 2026, 14:05');
});
