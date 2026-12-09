/**
 * @file End-to-end tests for logged time (decision 0066): a staff Admin
 * turns logging time on and chooses its rounding in Settings. Logging time
 * is turned off again after the tests, as on a fresh install.
 */
import { setLoggingTime } from './support/db';
import { PLATFORM_ADMIN } from './support/fixtures';
import { signIn, toasts } from './support/helpers';
import { expect, test } from './support/test';

test.beforeAll(async () => {
  await setLoggingTime(false);
});

test.afterAll(async () => {
  await setLoggingTime(false);
});

test('a staff Admin turns logging time on and chooses how it’s rounded', async ({ page }) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/requests');
  const card = page.getByRole('region', { name: 'Logged time' });
  await card.getByRole('checkbox', { name: 'Log time on requests' }).check();
  await card.getByRole('combobox', { name: 'Round time up to' }).click();
  await page.getByRole('option', { name: '15 minutes' }).click();
  await card.getByRole('button', { name: 'Save time settings' }).click();
  await expect(toasts(page)).toContainText('Time settings saved.');
});
