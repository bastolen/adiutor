/**
 * @file End-to-end tests for logged time (decision 0066): a staff Admin
 * turns logging time on and chooses its rounding in Settings; a Support staff
 * member logs time on a request, which the Time card and the conversation
 * show rounded up, and which the company doesn't see; a staff Admin logs
 * time that doesn't count for a colleague, from a dialog that opens and
 * closes with the keyboard; and Support corrects their time, sees how it was
 * logged and changed, and removes it with the keyboard, which leaves the
 * focus on the card's heading. The card and the dialogs are scanned in light
 * and dark mode. Logging time is turned off again after the tests, as on a
 * fresh install, so later specs don't show the Time card.
 */
import type { Page } from '@playwright/test';

import expectAccessible from './support/axe';
import { setLoggingTime, storeOwnRequest } from './support/db';
import { PLATFORM_ADMIN, REQUESTS_CLIENT, SUPPORT_STAFF } from './support/fixtures';
import { signIn, signOut, toasts } from './support/helpers';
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
  const card = page.getByRole('region', { name: 'Time and prepaid hours' });
  // Prepaid hours are low below 2 hours to begin with.
  const low = card.getByRole('group', { name: 'Prepaid hours are low below' });
  await expect(low.getByRole('spinbutton', { name: 'Hours' })).toHaveValue('2');
  await card.getByRole('checkbox', { name: 'Log time on requests' }).check();
  await card.getByRole('combobox', { name: 'Round time up to' }).click();
  await page.getByRole('option', { name: '15 minutes' }).click();
  await card.getByRole('button', { name: 'Save time settings' }).click();
  await expect(toasts(page)).toContainText('Time settings saved.');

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

test('Support logs time on a request, rounded up, which the company doesn’t see', async ({
  page,
}) => {
  await setLoggingTime(true, 15);
  const number = await storeOwnRequest({ title: 'E2E The scanner jams' });
  await signIn(page, SUPPORT_STAFF);
  await page.goto(`/requests/${number}`);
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
  await page.goto(`/requests/${number}`);
  await expect(page.getByRole('heading', { level: 1, name: 'E2E The scanner jams' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Time', exact: true })).toHaveCount(0);
  await expect(page.getByText('Cleaned the rollers.')).toHaveCount(0);
  await expect(page.getByText(/^Logged 1 h 15 min/)).toHaveCount(0);
});

test('a staff Admin logs time that doesn’t count for a colleague', async ({ page }) => {
  await setLoggingTime(true, 15);
  const number = await storeOwnRequest({ title: 'E2E Show the new printer' });
  await signIn(page, PLATFORM_ADMIN);
  await page.goto(`/requests/${number}`);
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
  await page.goto(`/requests/${number}`);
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
