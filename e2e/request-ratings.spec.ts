/**
 * @file End-to-end tests for ratings of done requests (decision 0079): a
 * staff Admin turns them on and off in Settings; a Client rates a done request from
 * its Details and changes the rating, which the history and the staff see,
 * and the Requests report counts; and the email that says a request is done
 * asks for a rating with links that open the dialog with their stars chosen.
 * Ratings are off again after each test, as on a fresh install.
 */
import { randomUUID } from 'node:crypto';

import { setRatings, storeOwnRequest } from './support/db';
import { PLATFORM_ADMIN, REQUESTS_CLIENT, SUPPORT_STAFF } from './support/fixtures';
import { clickLinkInEmail, settingRow, signIn, signOut, toasts } from './support/helpers';
import { waitForEmailAbout } from './support/outbox';
import { expect, test } from './support/test';

test.afterEach(async () => {
  await setRatings(false);
});

test('a staff Admin turns ratings on and off in Settings', async ({ page }) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/requests');
  const row = settingRow(page, 'Ratings');
  await expect(row).toContainText('Off');

  await row.getByRole('button', { name: 'Turn on Ratings' }).click();
  await expect(toasts(page)).toContainText('Ratings are on.');
  const turnOff = row.getByRole('button', { name: 'Turn off Ratings' });
  await expect(turnOff).toBeFocused();

  // Turning them off asks first.
  await turnOff.click();
  const question = page.getByRole('alertdialog', { name: 'Turn off ratings?' });
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(turnOff).toBeFocused();
  await turnOff.click();
  await question.getByRole('button', { name: 'Turn off' }).click();
  await expect(toasts(page)).toContainText('Ratings are off.');
  await expect(row.getByRole('button', { name: 'Turn on Ratings' })).toBeFocused();
});

test('a Client rates a done request and changes it, which the staff see', async ({ page }) => {
  await setRatings(true);
  const title = `Rated ${randomUUID().slice(0, 8)}`;
  const number = await storeOwnRequest({ title, status: 'done' });
  await signIn(page, REQUESTS_CLIENT);
  await page.goto(`/requests/AD-${number}`);
  const details = page.getByRole('region', { name: 'Details' });
  await expect(details).toContainText('Not rated yet');

  await details.getByRole('button', { name: 'Rate this request' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rate this request' });
  await dialog.getByRole('radio', { name: '4 stars' }).check();
  await dialog.getByRole('textbox', { name: 'Comment' }).fill('Quick and clear.');
  await dialog.getByRole('button', { name: 'Send rating' }).click();
  await expect(toasts(page)).toContainText('Thanks for your rating.');
  await expect(details.getByRole('img', { name: '4 of 5 stars' })).toBeVisible();
  await expect(details).toContainText('Quick and clear.');
  await expect(details).toContainText(`By ${REQUESTS_CLIENT.name}`);

  // Changed: the dialog starts from it.
  await details.getByRole('button', { name: 'Change rating' }).click();
  await expect(dialog.getByRole('radio', { name: '4 stars' })).toBeChecked();
  await dialog.getByRole('radio', { name: '5 stars' }).check();
  await dialog.getByRole('button', { name: 'Send rating' }).click();
  await expect(details.getByRole('img', { name: '5 of 5 stars' })).toBeVisible();
  const conversation = page.getByRole('region', { name: 'Conversation' });
  await expect(conversation).toContainText('Rated this request 4 stars out of 5.');
  await expect(conversation).toContainText('Changed the rating from 4 to 5 stars.');
  await signOut(page);

  // The staff see it, without a way to rate, and the report counts it.
  await signIn(page, SUPPORT_STAFF);
  await page.goto(`/requests/AD-${number}`);
  await expect(details.getByRole('img', { name: '5 of 5 stars' })).toBeVisible();
  await expect(details.getByRole('button', { name: /rating|Rate/ })).toHaveCount(0);
  await page.goto('/admin/reports/requests');
  const latest = page.getByRole('region', { name: 'Latest ratings' });
  await expect(latest.getByRole('link', { name: new RegExp(title) })).toBeVisible();
});

test('the email that says a request is done asks for a rating, opening the dialog', async ({
  page,
}) => {
  await setRatings(true);
  const title = `Rate from the email ${randomUUID().slice(0, 8)}`;
  const number = await storeOwnRequest({ title, status: 'in_progress' });
  await signIn(page, SUPPORT_STAFF);
  await page.goto(`/requests/AD-${number}`);
  const status = page.getByRole('combobox', { name: 'Status' });
  await status.click();
  await page.getByRole('option', { name: 'Done' }).click();
  await expect(toasts(page)).toContainText('Request marked as done.');
  await signOut(page);

  const email = await waitForEmailAbout(REQUESTS_CLIENT.email, title);
  expect(email.text).toContain('How did it go? Rate this request:');
  const link = /4 stars\s*\[?(https?:\/\/[^\s\]]+)/.exec(email.text)?.[1];
  expect(link).toMatch(/rate=4#request-rating$/);

  await clickLinkInEmail(page, link ?? '');
  const dialog = page.getByRole('dialog', { name: 'Rate this request' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('radio', { name: '4 stars' })).toBeChecked();
  // Nothing is saved yet, and the stars leave the address, so a reload doesn't open it again.
  await expect(page).toHaveURL(new RegExp(`/requests/AD-${number}#request-rating$`));
  await page.keyboard.press('Escape');
  await expect(
    page
      .getByRole('region', { name: 'Details' })
      .getByRole('button', { name: 'Rate this request' }),
  ).toBeFocused();
  await page.reload();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Details' })).toContainText('Not rated yet');
});
