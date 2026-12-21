/**
 * @file End-to-end tests for the guided setup (decision 0097): the first
 * Admin's account, their second step and the basics, on a fresh install. The
 * first tests empty the test database, and it's seeded again afterwards so
 * the other specs keep their data.
 */
import type { Page } from '@playwright/test';

import expectAccessible from './support/axe';
import {
  defaultTimeZoneNow,
  forgetLimitsOf,
  removeStaffSettings,
  savedTimeZoneOf,
} from './support/db';
import { PLATFORM_ADMIN } from './support/fixtures';
import {
  adminStorageState,
  fillAndSubmitSignIn,
  pressUntilFocused,
  toasts,
  useOwnClientIp,
  useVirtualAuthenticator,
} from './support/helpers';
import seedTestDatabase, { emptyTestDatabase } from './support/seed';
import { expect, test } from './support/test';

/** The first Admin. */
const ADMIN = { name: 'Setup Admin', email: 'setup@adiutor.test', password: 'setup-password-1' };

/** A phone's size, where the steps are behind a button. */
const PHONE = { width: 390, height: 844 };

/**
 * Scans the step in light and dark mode, and checks that a phone's width
 * holds it without scrolling sideways, with its steps in a sheet.
 *
 * @param page - The browser page, on a step.
 */
async function expectStepAccessible(page: Page): Promise<void> {
  const { width, height } = page.viewportSize() ?? PHONE;
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expectAccessible(page);

  await page.setViewportSize(PHONE);
  await expectAccessible(page);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  const steps = page.getByRole('button', { name: 'Steps' });
  await steps.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Setup steps' });
  await expect(sheet).toBeVisible();
  await expectAccessible(page, '[role="dialog"]');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(steps).toBeFocused();
  await page.setViewportSize({ width, height });
}

/**
 * The list of steps in the sidebar.
 *
 * @param page - The browser page, on a step.
 * @returns The list.
 */
function stepList(page: Page) {
  return page.getByRole('navigation', { name: 'Setup steps' });
}

test.describe('first run', () => {
  /** Set up from a browser in Amsterdam, whose zone becomes Adiutor's default and the Admin's. */
  test.use({ timezoneId: 'Europe/Amsterdam' });

  test.beforeAll(async () => {
    await emptyTestDatabase();
  });

  test.afterAll(async () => {
    await seedTestDatabase();
  });

  test('takes the first Admin from their account to the dashboard, and nobody else', async ({
    browser,
    page,
  }) => {
    // One visit from a fresh install to the dashboard: there is only one first run.
    test.slow();
    await useVirtualAuthenticator(page);
    const stranger = await browser.newContext({ locale: 'nl-NL' });
    const strangerPage = await stranger.newPage();
    const otherDevice = await browser.newContext();
    const otherPage = await otherDevice.newPage();
    await useOwnClientIp(otherPage);

    await test.step('sign-in leads to the first step, which is open to anyone', async () => {
      await page.goto('/auth');
      await expect(page).toHaveURL('/setup');
      await expect(page).toHaveTitle('Set up Adiutor');
      await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeFocused();
      await expect(page.getByText('Step 1 of 3 · Required')).toBeVisible();
      await expect(stepList(page).getByRole('link')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
      await expectStepAccessible(page);

      // Before setup there's no default language, so a page follows what the browser asks for.
      await strangerPage.goto('/setup');
      await expect(strangerPage.locator('html')).toHaveAttribute('lang', 'nl-NL');

      // The later steps are the Admin's: without a session they lead to sign in, and from there
      // to the first step.
      await strangerPage.goto('/setup/basics');
      await expect(strangerPage).toHaveURL('/setup');
    });

    await test.step('the account is made with the keyboard alone', async () => {
      const name = page.getByLabel('Your name');
      await name.focus();
      await page.keyboard.type(ADMIN.name);
      await page.keyboard.press('Tab');
      await page.keyboard.type(ADMIN.email);
      await page.keyboard.press('Tab');
      await page.keyboard.type(ADMIN.password);
      await pressUntilFocused(page, 'Tab', page.getByRole('button', { name: 'Create account' }));
      await page.keyboard.press('Enter');

      await expect(page).toHaveURL('/setup/security');
      await expect(
        page.getByRole('heading', { level: 1, name: 'Two-step verification' }),
      ).toBeFocused();
      await expect(page).toHaveTitle('Two-step verification · Setup · Adiutor');
    });

    await test.step('whoever was filling in the first step too is told, and can’t any more', async () => {
      await strangerPage.getByLabel('Je naam').fill('Late Visitor');
      await strangerPage.getByLabel('E-mailadres').fill('late@adiutor.test');
      await strangerPage.getByLabel('Wachtwoord').fill('late-password-1');
      await strangerPage.getByRole('button', { name: 'Account aanmaken' }).click();
      await expect(strangerPage.getByRole('main').getByRole('alert')).toHaveText(
        'Deze installatie is zojuist ingesteld. Heb jij dat gedaan? Log dan in.',
      );
      await strangerPage.getByRole('link', { name: 'Naar inloggen' }).click();
      await expect(strangerPage).toHaveURL('/auth');

      // Adiutor has a default language now, which is the Admin's page's.
      await strangerPage.goto('/setup');
      await expect(strangerPage.getByRole('heading', { level: 1 })).toHaveText('Page not found');
      await expect(strangerPage.getByRole('navigation')).toHaveCount(0);
      await strangerPage.goto('/setup/basics');
      await expect(strangerPage).toHaveURL(/\/auth\?callbackURL=%2Fsetup%2Fbasics$/);
    });

    await test.step('every page leads back to two-step verification', async () => {
      const forward = page.getByRole('button', { name: 'Continue' });
      await expect(forward).toHaveAccessibleDescription(
        'Add a passkey or an authenticator app to continue.',
      );
      await expect(forward).toHaveAttribute('aria-disabled', 'true');
      await expectStepAccessible(page);

      await page.goto('/dashboard');
      await expect(page).toHaveURL('/setup/security');
      await page.goto('/setup/basics');
      await expect(page).toHaveURL('/setup/security');
      await page.goto('/setup');
      await expect(page).toHaveURL('/setup/security');
    });

    await test.step('the Admin can go on in another browser', async () => {
      await otherPage.goto('/auth');
      await fillAndSubmitSignIn(otherPage, ADMIN);
      await expect(otherPage).toHaveURL('/setup/security');
    });

    await test.step('a passkey opens the way to the basics', async () => {
      await page.getByRole('button', { name: 'Add passkey' }).click();
      const dialog = page.getByRole('dialog', { name: 'Add a passkey' });
      await dialog.getByLabel('Name').fill('Test laptop');
      await dialog.getByRole('button', { name: 'Create passkey' }).click();
      await expect(toasts(page)).toContainText('Test laptop was added.');

      // The other browser's session never had the second step the account has now.
      await otherPage.goto('/setup/basics');
      await expect(otherPage).toHaveURL(/\/auth\/verify/);
      await otherPage.goto('/setup');
      await expect(otherPage).toHaveURL(/\/auth\/verify/);

      await page.getByRole('link', { name: 'Continue' }).click();
      await expect(page).toHaveURL('/setup/basics');
      await expect(page.getByRole('heading', { level: 1, name: 'Basics' })).toBeFocused();
      await expect(page).toHaveTitle('Basics · Setup · Adiutor');
      await expect(
        stepList(page).getByRole('link', { name: 'Two-step verification Done' }),
      ).toBeVisible();
    });

    await test.step('every page leads back to the basics, but the account pages', async () => {
      await expectStepAccessible(page);
      await page.goto('/dashboard');
      await expect(page).toHaveURL('/setup/basics');
      await page.goto('/setup');
      await expect(page).toHaveURL('/setup/basics');
      await page.goto('/account/security');
      await expect(page).toHaveURL('/account/security');
      await page.goto('/setup/basics');
    });

    await test.step('the basics start from what’s known, and are saved together', async () => {
      const name = page.getByLabel('Name shown to users');
      await expect(name).toHaveValue('Adiutor');
      await expect(page.getByRole('combobox', { name: 'Default time zone' })).toContainText(
        'Amsterdam',
      );
      await expect(page.getByText(/^Taken from your browser\./)).toBeVisible();
      await expect(page.getByRole('radio', { name: /24-hour/ })).toBeChecked();

      await name.fill('Adiutor Tests');
      const defaultLanguage = page.getByRole('combobox', { name: 'Default language' });
      await expect(defaultLanguage).toHaveText('English (US)');
      await defaultLanguage.click();
      await page.getByRole('option', { name: 'Nederlands' }).click();
      await page.getByRole('button', { name: 'Save and continue' }).click();

      // On the dashboard, in the language the Admin was reading, under the new name.
      await expect(page).toHaveURL('/dashboard');
      await expect(page.getByText('Basics saved.')).toBeVisible();
      await expect(page).toHaveTitle('Dashboard · Adiutor Tests');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en-US');
      // Nothing is left, so there's nothing to finish.
      await expect(page.getByRole('region', { name: 'Setup' })).toHaveCount(0);
      expect(await defaultTimeZoneNow()).toBe('Europe/Amsterdam');
      expect(await savedTimeZoneOf(ADMIN.email)).toBe('Europe/Amsterdam');

      // Visitors without a choice get the default language chosen here.
      const visitor = await browser.newContext();
      const visitorPage = await visitor.newPage();
      await visitorPage.goto('/auth');
      await expect(visitorPage.locator('html')).toHaveAttribute('lang', 'nl-NL');
      await visitor.close();
    });

    await test.step('the setup guide opens again from Settings', async () => {
      await page.goto('/admin/settings/staff');
      await page.getByRole('link', { name: 'Setup guide' }).click();
      await expect(page).toHaveURL('/setup/basics');
      await expect(page.getByLabel('Name shown to users')).toHaveValue('Adiutor Tests');
      await stepList(page).getByRole('link', { name: 'Two-step verification Done' }).click();
      await expect(page).toHaveURL('/setup/security');
      await page.getByRole('link', { name: 'Go to your dashboard' }).click();
      await expect(page).toHaveURL('/dashboard');
    });

    await stranger.close();
    await otherDevice.close();
  });
});

test.describe('an installation set up before the guided setup', () => {
  test('never sends its Admin there, and still has the guide', async ({ browser }) => {
    await forgetLimitsOf(PLATFORM_ADMIN.email);
    const context = await browser.newContext({ storageState: await adminStorageState(browser) });
    const page = await context.newPage();
    await page.goto('/dashboard');
    await expect(page).toHaveURL('/dashboard');
    await expect(page.getByRole('region', { name: 'Setup' })).toHaveCount(0);

    await page.goto('/setup');
    await expect(page).toHaveURL('/setup/basics');
    await expect(page.getByText(/^Taken from your browser\./)).toHaveCount(0);
    await context.close();
  });

  test("isn't offered the first step once accounts exist, even if nothing is set up", async ({
    page,
  }) => {
    // E.g. the staff settings row was lost: accounts exist, but there's no settings row.
    await seedTestDatabase();
    await removeStaffSettings();
    try {
      await page.goto('/auth');
      await expect(page).toHaveURL(/\/auth/);
      await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
      await page.goto('/setup');
      await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
      // Without the staff's settings there's no name of theirs either, so the title has Adiutor's.
      await expect(page).toHaveTitle('Not found · Adiutor');
    } finally {
      await seedTestDatabase();
    }
  });
});
