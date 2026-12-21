/**
 * @file End-to-end tests for the guided setup (decision 0097): the first
 * Admin's account, their second step, the basics, the steps that can be
 * skipped, the server check and the page that says it's finished, on a fresh
 * install. The first test empties the test database, and
 * it's seeded again afterwards so the other specs keep their data.
 */
import type { Page } from '@playwright/test';

import expectAccessible from './support/axe';
import {
  backdateMfaConfirmation,
  defaultTimeZoneNow,
  forgetLimitsOf,
  removeStaffSettings,
  savedTimeZoneOf,
} from './support/db';
import { PLATFORM_ADMIN } from './support/fixtures';
import {
  adminStorageState,
  fillAndSubmitSignIn,
  openSetting,
  pressUntilFocused,
  sendInvitation,
  settingRow,
  toasts,
  useOwnClientIp,
  useVirtualAuthenticator,
} from './support/helpers';
import { waitForEmail, waitForEmailAbout } from './support/outbox';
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

/**
 * Checks which step the page is on: its address, its heading, which has
 * focus, and its title.
 *
 * @param page - The browser page.
 * @param path - The step's address.
 * @param name - The step's name.
 */
async function expectStep(page: Page, path: string, name: string): Promise<void> {
  await expect(page).toHaveURL(path);
  await expect(page.getByRole('heading', { level: 1, name })).toBeFocused();
  await expect(page).toHaveTitle(`${name} · Setup · Adiutor Tests`);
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
      await expect(page.getByText('Step 1 of 9 · Required')).toBeVisible();
      await expect(stepList(page).getByRole('link')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Account menu/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Theme and language/ })).toBeVisible();
      await expect(page.getByText("This isn't the server's address")).toHaveCount(0);
      await expectStepAccessible(page);

      // A passkey made at another address wouldn't work at the server's own.
      const { origin, port } = new URL(page.url());
      const elsewhereContext = await browser.newContext();
      const elsewhere = await elsewhereContext.newPage();
      await elsewhere.goto(`http://127.0.0.1:${port}/setup`);
      const warning = elsewhere.getByRole('region', { name: "This isn't the server's address" });
      await expect(warning).toContainText(`the server is set to ${origin}.`);
      await expect(warning.getByRole('link', { name: `Open ${origin}` })).toHaveAttribute(
        'href',
        `${origin}/setup`,
      );
      await expectAccessible(elsewhere);
      await elsewhereContext.close();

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

      // Who's signed in shows from here, as in the app, with the same menu.
      const account = page.getByRole('button', { name: /^Account menu/ });
      await expect(account).toContainText(ADMIN.name);
      await expect(account).toContainText(ADMIN.email);
      await expect(page.getByRole('button', { name: /^Theme and language/ })).toHaveCount(0);
      await account.press('Enter');
      await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
      await expectAccessible(page, '[role="menu"]');
      await page.keyboard.press('Escape');
      await expect(account).toBeFocused();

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

      // On a phone the account menu is in the sheet with the steps, which closes with the page.
      const viewport = page.viewportSize() ?? PHONE;
      await page.setViewportSize(PHONE);
      await page.getByRole('button', { name: 'Steps' }).press('Enter');
      const sheet = page.getByRole('dialog', { name: 'Setup steps' });
      await sheet.getByRole('button', { name: /^Account menu/ }).press('Enter');
      const settings = page.getByRole('menuitem', { name: 'Account settings' });
      await expect(settings).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL('/account');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.setViewportSize(viewport);
      await page.getByRole('link', { name: 'Go to the dashboard' }).click();
      await expect(page).toHaveURL('/setup/basics');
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

      // On the next step, in the language the Admin was reading, under the new name.
      await expectStep(page, '/setup/email', 'Email and sign-in');
      await expect(toasts(page)).toContainText('Basics saved.');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en-US');
      expect(await defaultTimeZoneNow()).toBe('Europe/Amsterdam');
      expect(await savedTimeZoneOf(ADMIN.email)).toBe('Europe/Amsterdam');

      // Visitors without a choice get the default language chosen here.
      const visitor = await browser.newContext();
      const visitorPage = await visitor.newPage();
      await visitorPage.goto('/auth');
      await expect(visitorPage.locator('html')).toHaveAttribute('lang', 'nl-NL');
      await visitor.close();
    });

    await test.step('the rest can wait: the dashboard says what is left', async () => {
      await expect(page.getByText('Step 4 of 9 · Optional')).toBeVisible();
      await page.getByRole('link', { name: 'Finish later' }).click();
      await expect(page).toHaveURL('/dashboard');
      await expect(page).toHaveTitle('Dashboard · Adiutor Tests');
      const notice = page.getByRole('region', { name: 'Setup' });
      await expect(notice).toContainText('Finish setting up Adiutor Tests');
      await expect(notice).toContainText(
        '6 steps left: Email and sign-in, Branding, Requests and features, Extras, People, and Server check.',
      );
      await expectAccessible(page);
      await notice.getByRole('link', { name: 'Continue setup' }).click();
      await expectStep(page, '/setup/email', 'Email and sign-in');

      // On a phone, it's at the foot of the steps.
      const viewport = page.viewportSize() ?? PHONE;
      await page.setViewportSize(PHONE);
      await expect(page.getByRole('link', { name: 'Finish later' })).toBeHidden();
      await page.getByRole('button', { name: 'Steps' }).click();
      const sheet = page.getByRole('dialog', { name: 'Setup steps' });
      await expect(sheet.getByRole('link', { name: 'Finish later' })).toBeVisible();
      await page.keyboard.press('Escape');
      await page.setViewportSize(viewport);
    });

    await test.step('nobody can be invited without a mail server', async () => {
      // The optional steps open in any order.
      await stepList(page).getByRole('link', { name: 'People' }).click();
      await expectStep(page, '/setup/people', 'People');
      const warning = page.getByRole('region', { name: 'No mail server yet' });
      await expect(warning).toBeVisible();
      await expect(page.getByText('1 person has staff access.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Invite' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Create invite link' })).toHaveCount(0);
      await expect(page.getByLabel('Company name')).toHaveCount(0);
      await expect(
        page.getByText('You can add a company once the mail server is set up.'),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: 'Skip for now' })).toBeVisible();
      await expectStepAccessible(page);

      await warning.getByRole('link', { name: 'Go to Email and sign-in' }).click();
      await expectStep(page, '/setup/email', 'Email and sign-in');
    });

    await test.step('a mail server is set up, confirming with the second step first', async () => {
      await expect(page.getByRole('button', { name: 'Skip for now' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();
      await expectStepAccessible(page);

      await backdateMfaConfirmation(ADMIN.email, 20);
      await page.reload();
      await page.getByRole('button', { name: 'Set up Mail server' }).click();
      await expect(page).toHaveURL(
        '/auth/verify?callbackURL=%2Fsetup%2Femail%23setup-email&for=change',
      );
      await page.getByRole('button', { name: 'Confirm with a passkey' }).click();
      // Back on the setup's own card, not the one in Settings.
      await expect(page).toHaveURL('/setup/email#setup-email');
      await expect(page.getByRole('heading', { name: 'Email', exact: true })).toBeFocused();

      const dialog = await openSetting(page, 'Mail server');
      await dialog.getByRole('textbox', { name: 'Server' }).fill('smtp.adiutor.test');
      await dialog.getByRole('textbox', { name: 'Sender name' }).fill('Adiutor Tests');
      await dialog.getByRole('textbox', { name: 'Sender address' }).fill('no-reply@adiutor.test');
      await dialog.getByRole('button', { name: 'Test and save mail server' }).click();
      await expect(toasts(page)).toContainText('Mail server saved.');
      await expect(settingRow(page, 'Mail server')).toContainText('smtp.adiutor.test');

      // Something is set now, so there's nothing left to skip.
      await expect(page.getByRole('button', { name: 'Skip for now' })).toHaveCount(0);
      await page.getByRole('button', { name: 'Continue' }).click();
      await expectStep(page, '/setup/branding', 'Branding');
      await expect(
        stepList(page).getByRole('link', { name: 'Email and sign-in Done' }),
      ).toBeVisible();
    });

    await test.step('a step can be skipped, with the keyboard alone', async () => {
      await expect(page.getByRole('heading', { level: 2, name: 'Branding' })).toBeVisible();
      await expect(settingRow(page, 'Light and dark mode')).toBeVisible();
      await expectStepAccessible(page);
      await pressUntilFocused(page, 'Tab', page.getByRole('button', { name: 'Skip for now' }), {
        presses: 30,
      });
      await page.keyboard.press('Enter');
      await expectStep(page, '/setup/requests', 'Requests and features');
      await expect(stepList(page).getByRole('link', { name: 'Branding Skipped' })).toBeVisible();

      await expect(settingRow(page, 'Projects')).toBeVisible();
      await expect(page.getByRole('heading', { level: 2, name: 'Attachments' })).toBeVisible();
      await expectStepAccessible(page);
      await page.getByRole('link', { name: 'Back' }).click();
      await expectStep(page, '/setup/branding', 'Branding');
      await stepList(page).getByRole('link', { name: 'Requests and features' }).click();
      await expectStep(page, '/setup/requests', 'Requests and features');
    });

    await test.step('a step is done with its defaults too', async () => {
      await expect(page.getByRole('button', { name: 'Skip for now' })).toBeVisible();
      await page.getByRole('button', { name: 'Continue' }).click();
      await expectStep(page, '/setup/extras', 'Extras');
      await expect(
        stepList(page).getByRole('link', { name: 'Requests and features Done' }),
      ).toBeVisible();
    });

    await test.step('the extras add with the dialogs of Settings', async () => {
      await expect(settingRow(page, 'Tags')).toContainText('None yet');
      await expect(settingRow(page, 'Business hours')).toContainText('Monday');
      await expectStepAccessible(page);
      await expect(page.getByRole('button', { name: 'Skip for now' })).toBeVisible();

      await page.getByRole('button', { name: 'Add tag' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Name').fill('Hardware');
      await dialog.getByRole('button', { name: 'Add tag' }).click();
      await expect(settingRow(page, 'Tags')).toContainText('Hardware');
      await page.getByRole('button', { name: 'Continue' }).click();
      await expectStep(page, '/setup/people', 'People');
    });

    await test.step('the first people are invited', async () => {
      await expect(page.getByRole('region', { name: 'No mail server yet' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Create invite link' })).toBeVisible();
      await expectStepAccessible(page);

      await sendInvitation(page, 'setup-support@adiutor.test', 'Support');
      await expect(page.getByText("1 invitation hasn't been accepted yet.")).toBeVisible();
      await waitForEmail('setup-support@adiutor.test');

      await page.getByLabel('Company name').fill('Adiutor Tests Setup');
      await page.getByLabel("Email of the company's admin").fill('setup-company@adiutor.test');
      await page.getByRole('button', { name: 'Add company' }).click();
      await expect(
        toasts(page).getByText('Company added. Invitation sent to setup-company@adiutor.test.'),
      ).toBeVisible();
      // The form is ready for another one, with the keyboard where it was.
      await expect(page.getByLabel('Company name')).toHaveValue('');
      await expect(page.getByRole('button', { name: 'Add company' })).toBeFocused();
      await expect(page.getByText('Added: Adiutor Tests Setup')).toBeVisible();
      await expectStepAccessible(page);

      await page.getByRole('button', { name: 'Continue' }).click();
      await expectStep(page, '/setup/checks', 'Server check');
    });

    await test.step('the server is checked, with a test email', async () => {
      await expect(page.getByText('Step 9 of 9 · Last step')).toBeVisible();
      await expect(settingRow(page, 'Address')).toContainText('Fine');
      await expect(settingRow(page, 'Background jobs')).toContainText('The last tick started');
      await expect(settingRow(page, 'Your IP address')).toContainText('Fine');
      await expect(settingRow(page, 'File storage')).toBeVisible();
      const mailServer = settingRow(page, 'Mail server');
      await expect(mailServer).toContainText('Sends through smtp.adiutor.test');
      await expectStepAccessible(page);

      await mailServer.getByRole('button', { name: 'Send a test email' }).click();
      await expect(toasts(page)).toContainText(`Test email sent to ${ADMIN.email}.`);
      const email = await waitForEmailAbout(ADMIN.email, 'through this mail server');
      expect(email.text).toContain('through smtp.adiutor.test:465, its mail server');

      const again = page.getByRole('button', { name: 'Check again' });
      await again.click();
      await expect(toasts(page)).toContainText('The server was checked again.');
      await expect(again).toBeFocused();
    });

    await test.step('until it is finished, the dashboard and the last page lead back', async () => {
      await page.getByRole('link', { name: 'Finish later' }).click();
      const notice = page.getByRole('region', { name: 'Setup' });
      await expect(notice).toContainText('1 step left: Server check.');
      await page.goto('/setup/done');
      await expectStep(page, '/setup/checks', 'Server check');
    });

    await test.step('finishing it, with the keyboard alone, names what was skipped', async () => {
      await pressUntilFocused(page, 'Tab', page.getByRole('button', { name: 'Finish setup' }), {
        presses: 40,
      });
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL('/setup/done');
      await expect(page).toHaveTitle('Setup finished · Adiutor Tests');
      await expect(
        page.getByRole('heading', { level: 1, name: 'Adiutor Tests is ready' }),
      ).toBeFocused();
      await expect(stepList(page).getByRole('link', { name: 'Server check Done' })).toBeVisible();
      await expect(page.getByRole('link', { name: /^Open step: / })).toHaveCount(1);
      await expectStepAccessible(page);

      await settingRow(page, 'Branding').getByRole('link', { name: 'Open step: Branding' }).click();
      await expectStep(page, '/setup/branding', 'Branding');
      await page.goBack();
      await page.getByRole('main').getByRole('link', { name: 'Go to your dashboard' }).click();
      await expect(page).toHaveURL('/dashboard');
      await expect(page.getByRole('region', { name: 'Setup' })).toHaveCount(0);
    });

    await test.step('the setup guide opens again from Settings', async () => {
      await page.goto('/admin/settings/staff');
      await page.getByRole('link', { name: 'Setup guide' }).click();
      await expect(page).toHaveURL('/setup/basics');
      await expect(page.getByLabel('Name shown to users')).toHaveValue('Adiutor Tests');
      await expect(stepList(page).getByRole('link', { name: 'Extras Done' })).toBeVisible();
      await expect(stepList(page).getByRole('link', { name: 'Branding Skipped' })).toBeVisible();

      // A skipped step counts as done once something in it is set after all.
      await stepList(page).getByRole('link', { name: 'Branding Skipped' }).click();
      await expectStep(page, '/setup/branding', 'Branding');
      const dialog = await openSetting(page, 'Light and dark mode');
      await dialog.getByRole('radio', { name: /^Light mode only/ }).check();
      await dialog.getByRole('button', { name: /^Save/ }).click();
      await page.getByRole('button', { name: 'Continue' }).click();
      await expectStep(page, '/setup/requests', 'Requests and features');
      await expect(stepList(page).getByRole('link', { name: 'Branding Done' })).toBeVisible();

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

    // Its steps all count as done, and lead through what's there without storing anything.
    await expect(stepList(page).getByRole('link', { name: / Done$/ })).toHaveCount(8);
    await stepList(page).getByRole('link', { name: 'People Done' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'People' })).toBeFocused();
    await expect(page.getByText(/^Added: Adiutor Tests/)).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Server check' })).toBeFocused();
    await page.getByRole('button', { name: 'Finish setup' }).click();
    await expect(page).toHaveURL('/setup/done');
    await expect(page.getByRole('heading', { name: 'Skipped for now' })).toHaveCount(0);
    await page.goto('/dashboard');
    await expect(page.getByRole('region', { name: 'Setup' })).toHaveCount(0);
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
