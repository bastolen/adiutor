/**
 * @file End-to-end tests for logged time (decision 0066): a staff Admin
 * turns logging time on and chooses its rounding in Settings; a Support staff
 * member logs time on a request, which the Time card and the conversation
 * show rounded up, and which the company doesn't see; a staff Admin logs
 * time that doesn't count for a colleague, from a dialog that opens and
 * closes with the keyboard; and Support corrects their time, sees how it was
 * logged and changed, and removes it with the keyboard, which leaves the
 * focus on the card's heading. Finance adds a bundle of reserved hours to a
 * company of its own (decision 0068), from a dialog that says what the
 * balance becomes, sees the balance on a request's Time card, changes the
 * bundle and sees how it changed, and removes it with the keyboard; Support
 * reads the Hours tab without changing anything. Once a company has
 * reserved hours (decision 0069), Support shows it time that doesn't count;
 * its Admin reads its Hours tab and, on a request, the time that counts or
 * is shown to it, and a Watcher reads the time on the request without an
 * Hours tab. The hours report on Reports adds up a company's time and
 * bundles for a month, which Finance downloads as CSV files and Support
 * reads without them. Once the `reserved-hours` job runs (decision 0071), a
 * company's Admin gets the email that hours were added, follows its footer
 * to the card on their Preferences page and turns these emails off. The
 * cards and the dialogs are scanned in light and dark mode.
 * Logging time is turned off again after the tests, as on a fresh install,
 * so later specs don't show the Time card.
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import type { Page } from '@playwright/test';

import expectAccessible from './support/axe';
import {
  createCompany,
  setLoggingTime,
  storeBundle,
  storeOwnRequest,
  storeRequest,
  storeTime,
} from './support/db';
import { FINANCE_STAFF, PLATFORM_ADMIN, REQUESTS_CLIENT, SUPPORT_STAFF } from './support/fixtures';
import {
  createFreshAccount,
  freshAddress,
  openSetting,
  setUpAuthenticator,
  settingRow,
  signIn,
  signOut,
  toasts,
} from './support/helpers';
import { waitForEmailAbout } from './support/outbox';
import { expect, test } from './support/test';

// Dialogs open without their animation, so axe never measures one halfway in.
test.use({ reducedMotion: 'reduce' });

test.beforeAll(async () => {
  await setLoggingTime(false);
});

test.afterAll(async () => {
  await setLoggingTime(false);
});

/**
 * Fills in and sends the Log time dialog, which must be open.
 *
 * @param page - The browser page.
 * @param time - What to log.
 * @param time.hours - The hours, empty for none.
 * @param time.minutes - The minutes, empty for none.
 * @param time.description - What was done.
 */
async function logTime(
  page: Page,
  { hours, minutes, description }: { hours: string; minutes: string; description: string },
): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Log time' });
  const worked = dialog.getByRole('group', { name: 'Time worked' });
  await worked.getByRole('spinbutton', { name: 'Hours' }).fill(hours);
  await worked.getByRole('spinbutton', { name: 'Minutes' }).fill(minutes);
  await dialog.getByRole('textbox', { name: 'What was done' }).fill(description);
  await dialog.getByRole('button', { name: 'Log time' }).click();
  await expect(toasts(page)).toContainText('Time logged.');
  await expect(dialog).toHaveCount(0);
}

test('a staff Admin turns logging time on and chooses how it’s rounded', async ({ page }) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/requests');
  const row = settingRow(page, 'Time and reserved hours');
  await expect(row).toContainText('Off');
  const dialog = await openSetting(page, 'Time and reserved hours');
  // Reserved hours are low below 2 hours to begin with.
  const low = dialog.getByRole('group', { name: 'Reserved hours are low below' });
  await expect(low.getByRole('spinbutton', { name: 'Hours' })).toHaveValue('2');
  await dialog.getByRole('checkbox', { name: 'Log time on requests' }).check();
  await dialog.getByRole('combobox', { name: 'Round time up to' }).click();
  await page.getByRole('option', { name: '15 minutes' }).click();
  await dialog.getByRole('button', { name: 'Save time settings' }).click();
  await expect(toasts(page)).toContainText('Time settings saved.');
  await expect(row).toContainText('Rounded up to 15 minutes. Reserved hours are low below 2 h.');

  // Each request type now says whether its time counts.
  await page
    .getByRole('region', { name: 'Request types' })
    .getByRole('button', { name: 'Add type' })
    .click();
  const add = page.getByRole('dialog', { name: 'Add a request type' });
  await expect(add.getByRole('checkbox', { name: 'Time counts' })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(add).toHaveCount(0);
});

test('Support logs time on a request, rounded up, which a company without reserved hours doesn’t see', async ({
  page,
}) => {
  await setLoggingTime(true, 15);
  const number = await storeOwnRequest({ title: 'E2E The scanner jams' });
  await signIn(page, SUPPORT_STAFF);
  await page.goto(`/requests/AD-${number}`);
  const card = page.getByRole('region', { name: 'Time', exact: true });
  await expect(card).toContainText('No time logged yet.');

  await card.getByRole('button', { name: 'Log time' }).click();
  const dialog = page.getByRole('dialog', { name: 'Log time' });
  await expect(dialog).toContainText('The time is rounded up to 15 minutes.');
  // Support logs their own time: nobody to choose.
  await expect(dialog.getByRole('combobox', { name: 'Who worked' })).toHaveCount(0);
  await expect(dialog.getByRole('checkbox', { name: 'Counts' })).toBeChecked();
  await expectAccessible(page, '[role="dialog"]');
  await logTime(page, { hours: '1', minutes: '10', description: 'Cleaned the rollers.' });

  await expect(card).toContainText('1 h 15 min logged, all of it counting.');
  await expect(card).toContainText('Cleaned the rollers.');
  await expect(card).toContainText('Typed as 1 h 10 min');
  await expect(page.getByText(/^Logged 1 h 15 min worked on /)).toBeVisible();
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(card).toContainText('Cleaned the rollers.');
  await expectAccessible(page);

  await signOut(page);
  await signIn(page, REQUESTS_CLIENT);
  await page.goto(`/requests/AD-${number}`);
  await expect(page.getByRole('heading', { level: 1, name: 'E2E The scanner jams' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Time', exact: true })).toHaveCount(0);
  await expect(page.getByText('Cleaned the rollers.')).toHaveCount(0);
  await expect(page.getByText(/^Logged 1 h 15 min/)).toHaveCount(0);
});

test('a staff Admin logs time that doesn’t count for a colleague', async ({ page }) => {
  await setLoggingTime(true, 15);
  const number = await storeOwnRequest({ title: 'E2E Show the new printer' });
  await signIn(page, PLATFORM_ADMIN);
  await page.goto(`/requests/AD-${number}`);
  const card = page.getByRole('region', { name: 'Time', exact: true });

  // The dialog opens from the keyboard, and Escape gives the focus back to its button.
  const button = card.getByRole('button', { name: 'Log time' });
  await button.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Log time' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();

  await button.click();
  await expect(dialog.getByRole('combobox', { name: 'Who worked' })).toHaveText('You');
  await dialog.getByRole('combobox', { name: 'Who worked' }).click();
  await page.getByRole('option', { name: SUPPORT_STAFF.name }).click();
  await dialog.getByRole('checkbox', { name: 'Counts' }).uncheck();
  await logTime(page, { hours: '2', minutes: '', description: 'Showed them the new printer.' });

  await expect(card).toContainText('2 h logged, none of it counting.');
  await expect(card).toContainText('Not counted');
  await expect(card).toContainText(SUPPORT_STAFF.name);
  await expect(page.getByText(`Logged 2 h that ${SUPPORT_STAFF.name} worked on`)).toBeVisible();
});

test('Support corrects their time, sees how it changed, and removes it', async ({ page }) => {
  await setLoggingTime(true, 15);
  const number = await storeOwnRequest({ title: 'E2E The label printer smudges' });
  await signIn(page, SUPPORT_STAFF);
  await page.goto(`/requests/AD-${number}`);
  const card = page.getByRole('region', { name: 'Time', exact: true });
  await card.getByRole('button', { name: 'Log time' }).click();
  await logTime(page, { hours: '1', minutes: '10', description: 'Cleaned the print head.' });

  await card.getByRole('button', { name: /^Change 1 h 15 min by / }).click();
  const change = page.getByRole('dialog', { name: 'Change logged time' });
  await expect(change).toContainText('The time stays rounded up to 15 minutes');
  const worked = change.getByRole('group', { name: 'Time worked' });
  await expect(worked.getByRole('spinbutton', { name: 'Hours' })).toHaveValue('1');
  await expect(worked.getByRole('spinbutton', { name: 'Minutes' })).toHaveValue('10');
  await expect(change.getByRole('textbox', { name: 'What was done' })).toHaveValue(
    'Cleaned the print head.',
  );
  await worked.getByRole('spinbutton', { name: 'Hours' }).fill('');
  await worked.getByRole('spinbutton', { name: 'Minutes' }).fill('40');
  await change.getByRole('button', { name: 'Save changes' }).click();
  await expect(toasts(page)).toContainText('Time changed.');
  await expect(change).toHaveCount(0);
  await expect(card).toContainText('45 min logged, all of it counting.');
  await expect(page.getByText(/^Changed time logged for .* to 45 min\.$/)).toBeVisible();

  // How it was logged and changed, newest first; Escape gives the focus back to the mark.
  const mark = card.getByRole('button', { name: 'Changed' });
  await mark.click();
  const changes = page.getByRole('dialog', { name: 'Changes to this time' });
  const versions = changes.getByRole('listitem');
  await expect(versions).toHaveCount(2);
  await expect(versions.first()).toContainText('Current');
  await expect(versions.first()).toContainText('45 min');
  await expect(versions.last()).toContainText('1 h 15 min');
  await expectAccessible(page, '[role="dialog"]');
  await page.keyboard.press('Escape');
  await expect(changes).toHaveCount(0);
  await expect(mark).toBeFocused();

  // Removing it from the keyboard leaves the focus on the card's heading.
  await card.getByRole('button', { name: /^Remove 45 min by / }).focus();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('alertdialog', { name: 'Remove logged time?' });
  await expect(confirm).toContainText('no longer shows or counts');
  await expectAccessible(page, '[role="alertdialog"]');
  await confirm.getByRole('button', { name: 'Remove time' }).click();
  await expect(toasts(page)).toContainText('Time removed.');
  await expect(card).toContainText('No time logged yet.');
  await expect(card.getByRole('heading', { name: 'Time' })).toBeFocused();
  await expect(page.getByText(/^Removed 45 min logged for /)).toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(page.getByText(/^Removed 45 min logged for /)).toBeVisible();
  await expectAccessible(page);
});

test('Finance keeps a company’s reserved hours, and Support reads them', async ({ page }) => {
  await setLoggingTime(true, 15);
  const slug = `adiutor-tests-hours-${randomUUID().slice(0, 8)}`;
  await createCompany({ name: 'Adiutor Tests Hours', slug });
  const number = await storeRequest({
    companySlug: slug,
    raisedBy: REQUESTS_CLIENT.email,
    title: 'E2E The projector flickers',
  });
  await storeTime(number, SUPPORT_STAFF.email, {
    minutes: 120,
    day: '2026-06-01',
    description: 'Replaced the projector’s cable.',
  });
  await signIn(page, FINANCE_STAFF);
  await page.goto(`/companies/${slug}/hours`);
  const balance = page.getByRole('region', { name: 'Reserved hours' });
  const bundles = page.getByRole('region', { name: 'Bundles' });
  await expect(balance).toContainText('Adiutor Tests Hours has no bundle that has started yet');
  await expect(bundles).toContainText('No bundles yet');
  const time = page.getByRole('region', { name: 'Time', exact: true });
  await expect(time.getByRole('row', { name: /E2E The projector flickers/ })).toContainText('2 h');

  // The dialog says what the balance becomes: the 2 hours since June come off at once.
  await balance.getByRole('button', { name: 'Add bundle' }).click();
  const add = page.getByRole('dialog', { name: 'Add a bundle of reserved hours' });
  await add.getByRole('spinbutton', { name: 'Hours' }).fill('3');
  await add.getByLabel('First day').fill('2026-01-01');
  await expect(add).toContainText('With this, Adiutor Tests Hours has 1 h left today.');
  await add.getByRole('textbox', { name: 'Reference' }).fill('INV-E2E-1');
  await expectAccessible(page, '[role="dialog"]');
  await add.getByRole('button', { name: 'Add bundle' }).click();
  await expect(toasts(page)).toContainText('Bundle added.');
  await expect(add).toHaveCount(0);
  await expect(balance).toContainText('1 h left');
  await expect(balance).toContainText('Low');
  await expect(bundles).toContainText('Reference: INV-E2E-1');
  await expect(bundles).toContainText('2 h used, 1 h left.');

  // A request's Time card says what's left, with a link back to the tab.
  await page.goto(`/requests/AD-${number}`);
  const card = page.getByRole('region', { name: 'Time', exact: true });
  await expect(card).toContainText(
    'Adiutor Tests Hours has 1 h of reserved hours left, which is low.',
  );
  await card.getByRole('link', { name: 'reserved hours' }).click();
  await expect(page).toHaveURL(new RegExp(`/companies/${slug}/hours$`));

  await bundles
    .getByRole('button', { name: /^Change the bundle of 3 h from .+, reference INV-E2E-1$/ })
    .click();
  const change = page.getByRole('dialog', { name: 'Change the bundle' });
  await expect(change.getByRole('spinbutton', { name: 'Hours' })).toHaveValue('3');
  await change.getByRole('spinbutton', { name: 'Hours' }).fill('5');
  await expect(change).toContainText('With this, Adiutor Tests Hours has 3 h left today.');
  await change.getByRole('button', { name: 'Save changes' }).click();
  await expect(toasts(page)).toContainText('Bundle changed.');
  await expect(balance).toContainText('3 h left');
  await expect(balance).not.toContainText('Low');

  // How it was added and changed, newest first; Escape gives the focus back to the mark.
  const mark = bundles.getByRole('button', { name: 'Changed' });
  await mark.click();
  const changes = page.getByRole('dialog', { name: 'Changes to this bundle' });
  await expect(changes.getByRole('listitem')).toHaveCount(2);
  await expect(changes.getByRole('listitem').first()).toContainText('5 h');
  await expect(changes.getByRole('listitem').last()).toContainText('3 h');
  await expectAccessible(page, '[role="dialog"]');
  await page.keyboard.press('Escape');
  await expect(changes).toHaveCount(0);
  await expect(mark).toBeFocused();
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(balance).toContainText('3 h left');
  await expectAccessible(page);

  // Removing it from the keyboard leaves the focus on the card's heading.
  await bundles
    .getByRole('button', { name: /^Remove the bundle of 5 h from .+, reference INV-E2E-1$/ })
    .focus();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('alertdialog', { name: 'Remove this bundle?' });
  await expect(confirm).toContainText('counts for nothing from now on');
  await confirm.getByRole('button', { name: 'Remove bundle' }).click();
  await expect(toasts(page)).toContainText('Bundle removed.');
  await expect(bundles.getByRole('heading', { name: 'Bundles' })).toBeFocused();
  await expect(bundles).toContainText('Removed');
  await expect(balance).toContainText('Adiutor Tests Hours has no bundle that has started yet');
  // By month, the removed bundle counts for nothing in January, and June keeps its time.
  const months = page.getByRole('region', { name: 'By month', exact: true });
  await expect(months.getByRole('row').filter({ hasText: 'June 2026' })).toContainText('2 h');
  await expect(months.getByRole('row').filter({ hasText: 'January 2026' })).not.toContainText(
    '5 h',
  );

  // Support reads the tab and changes nothing.
  await signOut(page);
  await signIn(page, SUPPORT_STAFF);
  await page.goto(`/companies/${slug}/hours`);
  await expect(bundles).toContainText('Removed');
  await expect(page.getByRole('button', { name: 'Add bundle' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Change the bundle/ })).toHaveCount(0);
});

test('the hours report adds up a company’s time and bundles, which Finance downloads', async ({
  page,
}) => {
  // Two people, two downloads and two scans in one test.
  test.setTimeout(90_000);
  await setLoggingTime(true);
  const slug = `adiutor-tests-report-${randomUUID().slice(0, 8)}`;
  const name = `Adiutor Tests Report ${slug.slice(-8)}`;
  await createCompany({ name, slug });
  // The first of this month, which is always one of the report's months.
  const day = `${new Date().toISOString().slice(0, 7)}-01`;
  const month = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
  await storeBundle(slug, { minutes: 600, startsOn: day, reference: 'INV-E2E-REPORT' });
  const number = await storeRequest({
    companySlug: slug,
    raisedBy: REQUESTS_CLIENT.email,
    title: 'E2E The scanner jams',
  });
  await storeTime(number, SUPPORT_STAFF.email, {
    minutes: 90,
    day,
    description: 'Cleared the scanner’s rollers.',
  });
  await storeTime(number, SUPPORT_STAFF.email, {
    minutes: 30,
    day,
    description: 'Explained the settings.',
    counts: false,
  });

  await signIn(page, FINANCE_STAFF);
  await page.goto('/admin/reports');
  await page
    .getByRole('navigation', { name: 'Report sections' })
    .getByRole('link', { name: 'Hours' })
    .click();
  await expect(page).toHaveURL(/\/admin\/reports\/hours$/);
  await expect(page.getByRole('region', { name: 'By month', exact: true })).toBeVisible();
  // Each card draws its numbers above its table.
  await expect(
    page.getByRole('application', { name: /^Hours reserved and time logged per month/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('application', {
      name: /^The reserved hours each company on this page has left/,
    }),
  ).toBeVisible();

  // The month narrows the companies and the file of time.
  const companies = page.getByRole('region', { name: 'By company', exact: true });
  await companies.getByRole('button', { name: /^Month/ }).click();
  await page.getByRole('menuitemradio', { name: month }).click();
  await expect(companies).toContainText(`in ${month}`);
  const row = companies.getByRole('row', { name: new RegExp(name) });
  await expect(row).toContainText('10 h');
  await expect(row).toContainText('2 h');
  await expect(row).toContainText('1 h 30 min');
  await expect(row).toContainText('30 min');
  const timeFile = page.waitForEvent('download');
  await companies
    .getByRole('link', { name: `Download the time of ${month} as a CSV file` })
    .click();
  const time = await timeFile;
  expect(time.suggestedFilename()).toBe(`time-${day.slice(0, 7)}.csv`);
  const timeText = await readFile(await time.path(), 'utf8');
  expect(timeText.startsWith('﻿"Day","Company"')).toBe(true);
  expect(timeText).toContain(`"${name}","${slug}"`);
  expect(timeText).toContain('90,90,"Yes","Yes","Cleared the scanner’s rollers."');
  expect(timeText).toContain('30,30,"No","No","Explained the settings."');

  // What's left today, and every bundle in a file.
  const balances = page.getByRole('region', { name: 'Reserved hours left', exact: true });
  await expect(balances.getByRole('row', { name: new RegExp(name) })).toContainText('8 h 30 min');
  const bundlesFile = page.waitForEvent('download');
  await balances.getByRole('link', { name: 'Download every bundle as a CSV file' }).click();
  const bundles = await readFile(await (await bundlesFile).path(), 'utf8');
  expect(bundles).toContain(
    `"${name}","${slug}",600,"${day}",,"INV-E2E-REPORT",,"Current",90,510,0,"No"`,
  );

  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(balances).toBeVisible();
  await expectAccessible(page);

  // Support reads the report without its files.
  await signOut(page);
  await signIn(page, SUPPORT_STAFF);
  await page.goto('/admin/reports/hours');
  await expect(balances.getByRole('row', { name: new RegExp(name) })).toContainText('8 h 30 min');
  await expect(page.getByRole('link', { name: /CSV file/ })).toHaveCount(0);
  expect((await page.request.get('/admin/reports/hours/bundles')).status()).toBe(404);
});

test('a company with reserved hours sees the time shown to it, its Admin also its Hours tab', async ({
  page,
  browser,
}) => {
  // Two new accounts, an authenticator and five scans: room beyond the 30-second default on CI.
  test.setTimeout(90_000);
  await setLoggingTime(true, 15);
  const slug = `adiutor-tests-reserved-${randomUUID().slice(0, 8)}`;
  const companyId = await createCompany({ name: 'Adiutor Tests Reserved', slug });
  const adminEmail = freshAddress('reserved-admin');
  await createFreshAccount(page, {
    companyId,
    email: adminEmail,
    name: 'Reserved Admin Tester',
    password: 'reserved-admin-password',
    role: 'admin',
    landsOn: '/account/security?setup=required',
  });
  // The Admin stays signed in: signing in again would take their authenticator's code.
  await setUpAuthenticator(page, 'reserved-admin-password');
  const number = await storeRequest({
    companySlug: slug,
    raisedBy: adminEmail,
    title: 'E2E The badge reader beeps',
  });
  await storeBundle(slug, { minutes: 600, startsOn: '2026-05-01', reference: 'INV-E2E-2' });
  // Before the bundle, and time that doesn't count: the company sees neither.
  await storeTime(number, SUPPORT_STAFF.email, {
    minutes: 45,
    day: '2026-04-01',
    description: 'Looked at the old badge reader.',
  });
  await storeTime(number, SUPPORT_STAFF.email, {
    minutes: 120,
    day: '2026-06-01',
    description: 'Replaced the badge reader.',
  });
  await storeTime(number, SUPPORT_STAFF.email, {
    minutes: 30,
    day: '2026-06-02',
    description: 'Tidied the cabling.',
    counts: false,
  });

  // Support logs time that doesn't count and shows it to the company, in a window of their own
  // (axe needs a page of a context, and the dialog's scan the reduced motion this spec uses).
  const staffContext = await browser.newContext({ reducedMotion: 'reduce' });
  const staff = await staffContext.newPage();
  try {
    await signIn(staff, SUPPORT_STAFF);
    await staff.goto(`/requests/AD-${number}`);
    const staffCard = staff.getByRole('region', { name: 'Time', exact: true });
    await staffCard.getByRole('button', { name: 'Log time' }).click();
    const dialog = staff.getByRole('dialog', { name: 'Log time' });
    await expect(dialog).toContainText(
      'Adiutor Tests Reserved sees time that counts, and time you show to it, from the first day of its reserved hours.',
    );
    const show = dialog.getByRole('checkbox', { name: 'Show to Adiutor Tests Reserved' });
    await expect(show).toHaveCount(0);
    await dialog.getByRole('checkbox', { name: 'Counts' }).uncheck();
    await show.check();
    await expectAccessible(staff, '[role="dialog"]');
    await logTime(staff, { hours: '', minutes: '10', description: 'Showed the new badges.' });
    await expect(
      staffCard.getByRole('listitem').filter({ hasText: 'Showed the new badges.' }),
    ).toContainText('Shown to Adiutor Tests Reserved');
  } finally {
    await staffContext.close();
  }

  // Its Admin reads the time that counts or is shown to it, as typed when it doesn't count.
  await page.goto(`/requests/AD-${number}`);
  const card = page.getByRole('region', { name: 'Time', exact: true });
  await expect(card).toContainText(
    "2 h of it is taken off Adiutor Tests Reserved's reserved hours.",
  );
  const shown = card.getByRole('listitem').filter({ hasText: 'Showed the new badges.' });
  await expect(shown).toContainText('10 min');
  await expect(shown).toContainText('Not counted');
  await expect(card).toContainText('Replaced the badge reader.');
  await expect(card).not.toContainText('Tidied the cabling.');
  await expect(card).not.toContainText('Looked at the old badge reader.');
  await expect(card.getByRole('button')).toHaveCount(0);
  await expectAccessible(page);

  // And its Hours tab: the balance, the bundle with its reference, and the time it sees.
  await page.goto(`/companies/${slug}`);
  await page
    .getByRole('navigation', { name: 'Company sections' })
    .getByRole('link', { name: 'Hours' })
    .click();
  const balance = page.getByRole('region', { name: 'Reserved hours' });
  await expect(balance).toContainText('8 h left');
  await expect(page.getByRole('region', { name: 'Bundles' })).toContainText('Reference: INV-E2E-2');
  await expect(page.getByRole('button', { name: 'Add bundle' })).toHaveCount(0);
  const time = page.getByRole('region', { name: 'Time', exact: true });
  await expect(time.getByRole('row', { name: /E2E The badge reader beeps/ })).toHaveCount(2);
  // By month: the hours reserved in May and the time counted in June, as a graph above a table,
  // without the time that doesn't count.
  const months = page.getByRole('region', { name: 'By month', exact: true });
  await expect(
    months.getByRole('application', {
      name: /^Hours reserved for Adiutor Tests Reserved and time counted on its requests per month/,
    }),
  ).toBeVisible();
  await expect(months.getByRole('columnheader')).toHaveText(['Month', 'Reserved', 'Counted']);
  await expect(months.getByRole('row').filter({ hasText: 'May 2026' })).toContainText('10 h');
  await expect(months.getByRole('row').filter({ hasText: 'June 2026' })).toContainText('2 h');
  await expectAccessible(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(balance).toContainText('8 h left');
  await expectAccessible(page);
  await page.goto(`/requests/AD-${number}`);
  await expect(card).toContainText('Replaced the badge reader.');
  await expectAccessible(page);
  await signOut(page);

  // A Watcher reads the time on the request, without an Hours tab.
  await page.emulateMedia({ colorScheme: 'light' });
  await createFreshAccount(page, {
    companyId,
    name: 'Reserved Watcher Tester',
    password: 'reserved-watcher-password',
    role: 'watcher',
  });
  await page.goto(`/requests/AD-${number}`);
  await expect(card).toContainText('Replaced the badge reader.');
  await page.goto(`/companies/${slug}`);
  await expect(
    page.getByRole('navigation', { name: 'Company sections' }).getByRole('link', { name: 'Hours' }),
  ).toHaveCount(0);
  await page.goto(`/companies/${slug}/hours`);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
});

test('a company’s Admin hears that hours were added, and turns these emails off', async ({
  page,
  browser,
}) => {
  // A new account with an authenticator, a staff window and two scans.
  test.setTimeout(90_000);
  await setLoggingTime(true, 15);
  const slug = `adiutor-tests-mail-${randomUUID().slice(0, 8)}`;
  const companyId = await createCompany({ name: 'Adiutor Tests Mail', slug });
  const adminEmail = freshAddress('hours-mail-admin');
  await createFreshAccount(page, {
    companyId,
    email: adminEmail,
    name: 'Hours Mail Admin Tester',
    password: 'hours-mail-admin-password',
    role: 'admin',
    landsOn: '/account/security?setup=required',
  });
  // The Admin stays signed in: signing in again would take their authenticator's code.
  await setUpAuthenticator(page, 'hours-mail-admin-password');
  await storeBundle(slug, { minutes: 1200, startsOn: '2026-12-01', reference: 'RES-E2E-MAIL' });

  // A staff Admin runs the hourly check now, in a window of their own.
  const staffContext = await browser.newContext();
  const staff = await staffContext.newPage();
  try {
    await signIn(staff, PLATFORM_ADMIN);
    await staff.goto('/admin/logs/jobs');
    await staff.getByRole('button', { name: 'Run now: reserved-hours' }).click();
    await expect(toasts(staff).getByText('reserved-hours ran.')).toBeVisible();
  } finally {
    await staffContext.close();
  }

  const email = await waitForEmailAbout(adminEmail, 'Reserved hours added for Adiutor Tests Mail');
  expect(email.text).toContain('A bundle of 20 h was added for Adiutor Tests Mail');
  expect(email.text).toContain('RES-E2E-MAIL');
  expect(email.text).toContain(`/companies/${slug}/hours`);
  expect(email.html).toContain('/account/preferences#emails');

  // The footer's link leads to the card, where the Admin turns them off.
  await page.goto('/account/preferences#emails');
  const card = settingRow(page, 'Emails about reserved hours');
  await expect(card).toContainText('On');
  await expect(card).toContainText('your company’s reserved hours');
  await expectAccessible(page);
  await card.getByRole('button', { name: 'Turn off' }).click();
  await page
    .getByRole('alertdialog', { name: 'Turn off emails about reserved hours?' })
    .getByRole('button', { name: 'Turn off' })
    .click();
  await expect(toasts(page)).toContainText('Emails about reserved hours turned off.');
  await expect(card).toContainText('Off');
  await expect(card.getByRole('button', { name: 'Turn on' })).toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(card).toContainText('Off');
  await expectAccessible(page);
});
