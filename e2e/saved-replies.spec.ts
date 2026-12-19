/**
 * @file End-to-end tests for saved replies (decision 0074): a staff Admin
 * keeps shared replies on the Requests tab of Settings, a staff member their
 * own on their account's Preferences tab, and both are put into a reply or
 * an internal note from the Saved replies button, with their placeholders
 * filled in for the request; Save as a reply keeps the text being written.
 * A company user has no such button. Each test stores a request and replies
 * of its own, with titles no other test uses.
 */
import { storeOwnRequest, storeSavedReply } from './support/db';
import { PLATFORM_ADMIN, REQUESTS_CLIENT, SUPPORT_STAFF } from './support/fixtures';
import { markdownEditor, toasts } from './support/helpers';
import { signedInOnce } from './support/stored-sign-in';
import { expect, test } from './support/test';

const adminCookies = signedInOnce(PLATFORM_ADMIN);
const clientCookies = signedInOnce(REQUESTS_CLIENT);

test.describe('as the staff', () => {
  test.beforeEach(async ({ context }) => {
    await context.addCookies(adminCookies());
  });

  test('a shared reply is added on Settings and put into a reply, filled in', async ({ page }) => {
    await page.goto('/admin/settings/requests');
    const card = page.getByRole('region', { name: 'Shared replies' });
    await card.getByRole('button', { name: 'Add reply' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a shared reply' });
    await dialog.getByRole('textbox', { name: 'Title' }).fill('E2E shared welcome');
    const text = await markdownEditor(page, 'Text');
    await text.click();
    await page.keyboard.type('Hello ');
    // The placeholder menu puts a placeholder in as it's written.
    await dialog.getByRole('button', { name: 'Insert placeholder' }).click();
    await page.getByRole('menuitem', { name: 'Name of who raised the request' }).click();
    await expect(text).toBeFocused();
    await page.keyboard.type(', this is {{numbr}}.');
    await dialog.getByRole('button', { name: 'Add reply' }).click();
    // A word in braces that isn't a placeholder is kept, with a word of warning.
    await expect(toasts(page)).toContainText('{{numbr}} isn’t a placeholder');
    await expect(card.getByRole('row', { name: /E2E shared welcome/ })).toBeVisible();

    const number = await storeOwnRequest({ title: 'A shared reply put in' });
    await page.goto(`/requests/AD-${number}`);
    const reply = await markdownEditor(page, 'Your reply');
    await page.getByRole('button', { name: 'Saved replies' }).click();
    const picker = page.getByRole('dialog', { name: 'Saved replies' });
    await picker.getByRole('combobox', { name: 'Search replies' }).fill('e2e shared welcome');
    await picker
      .getByRole('group', { name: 'Shared replies' })
      .getByRole('option', { name: /E2E shared welcome/ })
      .click();
    await expect(picker).toHaveCount(0);
    await expect(reply).toBeFocused();
    await expect(reply).toHaveText(`Hello ${REQUESTS_CLIENT.name}, this is {{numbr}}.`);

    // Removed, it's no longer offered.
    await page.goto('/admin/settings/requests');
    await card.getByRole('button', { name: 'Remove E2E shared welcome' }).click();
    await page
      .getByRole('alertdialog', { name: 'Remove E2E shared welcome?' })
      .getByRole('button', { name: 'Remove reply' })
      .click();
    await expect(toasts(page)).toContainText('E2E shared welcome removed.');
    await expect(card.getByRole('row', { name: /E2E shared welcome/ })).toHaveCount(0);
  });

  test('a note is saved as a reply, kept on the account, and put into another note', async ({
    page,
  }) => {
    const number = await storeOwnRequest({ title: 'A note saved as a reply' });
    await page.goto(`/requests/AD-${number}`);
    await page.getByRole('tab', { name: 'Internal note' }).click();
    const note = await markdownEditor(page, 'Your note');
    await note.click();
    await page.keyboard.type('Checked the toner for {{number}}.');
    await page.getByRole('button', { name: 'Saved replies' }).click();
    const picker = page.getByRole('dialog', { name: 'Saved replies' });
    await picker.getByRole('button', { name: 'Save as a reply' }).click();
    const save = page.getByRole('dialog', { name: 'Save as a reply' });
    await save.getByRole('textbox', { name: 'Title' }).fill('E2E toner check');
    await save.getByRole('button', { name: 'Save reply' }).click();
    await expect(toasts(page)).toContainText('Reply added.');
    await expect(save).toHaveCount(0);
    // The note being written stays as it was.
    await expect(note).toHaveText('Checked the toner for {{number}}.');

    // It's one of their own, on their account, which they edit there.
    await page.goto('/account/preferences');
    const card = page.getByRole('region', { name: 'Saved replies' });
    await expect(card.getByRole('row', { name: /E2E toner check/ })).toBeVisible();
    await card.getByRole('button', { name: 'Edit E2E toner check' }).click();
    const edit = page.getByRole('dialog', { name: 'Edit E2E toner check' });
    await edit.getByRole('textbox', { name: 'Title' }).fill('E2E toner checked');
    await edit.getByRole('button', { name: 'Save reply' }).click();
    await expect(toasts(page)).toContainText('Reply saved.');
    await expect(card.getByRole('row', { name: /E2E toner checked/ })).toBeVisible();

    // Put into a note on another request, with that request's number.
    const other = await storeOwnRequest({ title: 'A saved reply in a note' });
    await page.goto(`/requests/AD-${other}`);
    await page.getByRole('tab', { name: 'Internal note' }).click();
    const otherNote = await markdownEditor(page, 'Your note');
    await page.getByRole('button', { name: 'Saved replies' }).click();
    await page
      .getByRole('group', { name: 'Your replies' })
      .getByRole('option', { name: /E2E toner checked/ })
      .click();
    await expect(otherNote).toHaveText(new RegExp(`^Checked the toner for [A-Z]+-${other}\\.$`));
  });

  test('a staff member’s own replies are theirs alone', async ({ page }) => {
    await storeSavedReply({
      title: 'E2E someone else’s reply',
      body: 'Not yours.',
      owner: SUPPORT_STAFF.email,
    });
    const number = await storeOwnRequest({ title: 'Someone else’s reply' });
    await page.goto(`/requests/AD-${number}`);
    await markdownEditor(page, 'Your reply');
    await page.getByRole('button', { name: 'Saved replies' }).click();
    await page
      .getByRole('combobox', { name: 'Search replies' })
      .or(page.getByText('No saved replies yet'))
      .first()
      .waitFor();
    await expect(page.getByRole('option', { name: /someone else/ })).toHaveCount(0);
  });
});

test.describe('as a company user', () => {
  test.beforeEach(async ({ context }) => {
    await context.addCookies(clientCookies());
  });

  test('a reply has no Saved replies button, and the account no card', async ({ page }) => {
    const number = await storeOwnRequest({ title: 'No saved replies for the company' });
    await page.goto(`/requests/AD-${number}`);
    await markdownEditor(page, 'Your reply');
    await expect(page.getByRole('button', { name: 'Bold' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Saved replies' })).toHaveCount(0);

    await page.goto('/account/preferences');
    await expect(page.getByRole('heading', { name: 'Language and time' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Saved replies' })).toHaveCount(0);
  });
});
