/**
 * @file End-to-end tests for deleting for good (decision 0099): a staff Admin
 * deletes a request after typing its number, lands on the list and finds
 * nothing at its address, nor does the company; and deletes an earlier
 * version of a text in the "Earlier versions" dialog, which stays open and
 * keeps the keyboard's place. Other staff are offered neither. The dialogs
 * are scanned for accessibility in both modes. Each test stores a request of
 * its own.
 */
import expectAccessible from './support/axe';
import { storeOwnRequest } from './support/db';
import { PLATFORM_ADMIN, REQUESTS_CLIENT, SUPPORT_STAFF } from './support/fixtures';
import { markdownEditor, toasts } from './support/helpers';
import { signedInOnce } from './support/stored-sign-in';
import { expect, test } from './support/test';

const adminCookies = signedInOnce(PLATFORM_ADMIN);
const staffCookies = signedInOnce(SUPPORT_STAFF);
const clientCookies = signedInOnce(REQUESTS_CLIENT);

// Without animations, so a dialog is scanned as it is, not while it fades in.
test.use({ reducedMotion: 'reduce' });

test('a staff Admin deletes a request for good, after typing its number', async ({
  browser,
  page,
}) => {
  const number = await storeOwnRequest({ title: 'E2E deletion: my password is swordfish' });
  const other = await storeOwnRequest({ title: 'E2E deletion: this one stays' });
  await page.context().addCookies(adminCookies());

  await page.goto(`/requests/AD-${number}`);
  const open = page.getByRole('button', { name: 'Delete request…' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: `Delete AD-${number} for good?` });
  await expect(dialog).toContainText("This can't be undone.");
  const field = dialog.getByRole('textbox', { name: "This request's number" });
  await expect(field).toHaveAccessibleDescription(`Type AD-${number} to confirm.`);
  for (const colorScheme of ['light', 'dark'] as const) {
    // eslint-disable-next-line no-await-in-loop -- one mode after the other
    await page.emulateMedia({ colorScheme });
    // eslint-disable-next-line no-await-in-loop -- one mode after the other
    await expectAccessible(page, '[role="dialog"]');
  }

  // Closed with the keyboard, nothing happened, and the focus is back on the button.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();

  // Another request's number is refused, and the dialog keeps what was typed.
  await page.keyboard.press('Enter');
  await field.fill(String(other));
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText("That isn't this request's number.");
  await expect(field).toHaveValue(String(other));

  await field.fill(`AD-${number}`);
  await dialog.getByRole('button', { name: 'Delete for good' }).click();
  await expect(toasts(page)).toContainText('Request deleted.');
  await expect(page).toHaveURL(/\/requests$/);
  // The page loaded afresh: what was deleted isn't kept in the browser either.
  expect(await page.content()).not.toContain('swordfish');

  // The audit log says which one it was, by its number only.
  await page.goto('/admin/logs');
  await expect(
    page.getByRole('row').filter({ hasText: 'Deleted a request for good' }).first(),
  ).toContainText(`AD-${number}`);
  await expect(page.getByRole('main')).not.toContainText('swordfish');

  // Neither the staff nor the company finds it, and the other request stands.
  await page.goto(`/requests/AD-${number}`);
  await expect(page.getByRole('heading', { level: 1 })).not.toContainText('swordfish');
  await expect(page.getByRole('region', { name: 'Description' })).toHaveCount(0);
  const client = await browser.newContext();
  await client.addCookies(clientCookies());
  const theirs = await client.newPage();
  await theirs.goto(`/requests/AD-${number}`);
  await expect(theirs.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(theirs.getByRole('region', { name: 'Description' })).toHaveCount(0);
  await theirs.goto(`/requests/AD-${other}`);
  await expect(
    theirs.getByRole('heading', { level: 1, name: 'E2E deletion: this one stays' }),
  ).toBeVisible();
  await expect(theirs.getByRole('button', { name: 'Delete request…' })).toHaveCount(0);
  await client.close();
});

test('a staff Admin deletes an earlier version of a text, which other staff can’t', async ({
  browser,
  page,
}) => {
  const number = await storeOwnRequest({
    title: 'E2E deletion: a password in the description',
    description: 'The password is swordfish.',
  });
  await page.context().addCookies(adminCookies());

  await page.goto(`/requests/AD-${number}`);
  const description = page.getByRole('region', { name: 'Description' });
  await description.getByRole('button', { name: 'Edit description' }).click();
  await (await markdownEditor(page, 'Description')).fill('The password is in the safe.');
  await description.getByRole('button', { name: 'Save' }).click();
  await expect(toasts(page)).toContainText('Changes saved.');

  // Support reads the earlier version and is offered no way to delete it, or the request.
  const support = await browser.newContext();
  await support.addCookies(staffCookies());
  const colleague = await support.newPage();
  await colleague.goto(`/requests/AD-${number}`);
  await expect(colleague.getByRole('button', { name: 'Delete request…' })).toHaveCount(0);
  await colleague.getByRole('button', { name: 'Edited' }).click();
  const theirVersions = colleague.getByRole('dialog', { name: 'Earlier versions' });
  await expect(theirVersions).toContainText('swordfish');
  await expect(theirVersions.getByRole('button', { name: /^Delete/ })).toHaveCount(0);
  await support.close();

  await page.reload();
  await description.getByRole('button', { name: 'Edited' }).click();
  const versions = page.getByRole('dialog', { name: 'Earlier versions' });
  await expect(versions).toContainText('swordfish');
  await expectAccessible(page, '[role="dialog"]');
  await versions.getByRole('button', { name: /^Delete the version of / }).click();
  const question = page.getByRole('alertdialog', {
    name: 'Delete this earlier version for good?',
  });
  await expectAccessible(page, '[role="alertdialog"]');
  await question.getByRole('button', { name: 'Delete for good' }).click();

  await expect(versions).toContainText('This version was deleted.');
  await expect(versions).not.toContainText('swordfish');
  await expect(versions.getByRole('button', { name: /^Delete/ })).toHaveCount(0);
  // The button that had the focus is gone; the keyboard's place stays in the dialog.
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null))
    .toBe(true);
  // Closed with its button: the toast is a layer too, and would take an Escape.
  await versions.getByRole('button', { name: 'Close' }).click();
  await expect(versions).toHaveCount(0);
  await expect(description.getByRole('button', { name: 'Edited' })).toBeFocused();
  await expect(description).toContainText('The password is in the safe.');
});
