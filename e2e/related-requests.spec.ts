/**
 * @file End-to-end tests for related and merged requests (decision 0077): the
 * staff link a request to another by its number from the Related requests
 * card, both requests show the link and a line in their history, the link is
 * removed again with Remove, and someone at the company sees none of it; the
 * staff merge a duplicate into the request it repeats, which cancels it with
 * a notice everyone sees, until reopening it ends the merge. Each test stores
 * requests of its own, with titles no other test uses.
 */
import type { Page } from '@playwright/test';

import { storeOwnRequest } from './support/db';
import { REQUESTS_CLIENT, SUPPORT_STAFF } from './support/fixtures';
import { toasts } from './support/helpers';
import { signedInOnce } from './support/stored-sign-in';
import { expect, test } from './support/test';

const staffCookies = signedInOnce(SUPPORT_STAFF);
const clientCookies = signedInOnce(REQUESTS_CLIENT);

/**
 * The conversation of the request on the page.
 *
 * @param page - The page.
 * @returns Its card.
 */
const conversation = (page: Page) => page.getByRole('region', { name: 'Conversation' });

/**
 * The page's main content.
 *
 * @param page - The page.
 * @returns It.
 */
const main = (page: Page) => page.getByRole('main');

test('the staff link two requests and remove the link, which the company never sees', async ({
  browser,
  page,
}) => {
  const one = await storeOwnRequest({ title: 'E2E related: the printer is broken' });
  const other = await storeOwnRequest({ title: 'E2E related: replace the printers' });
  await page.context().addCookies(staffCookies());
  /**
   * The Related requests card of the request on the page.
   *
   * @returns The card.
   */
  const related = () => page.getByRole('region', { name: 'Related requests' });

  await page.goto(`/requests/AD-${one}`);
  await expect(related()).toContainText('No related requests yet.');
  await related().getByRole('button', { name: 'Link a request' }).click();
  const dialog = page.getByRole('dialog', { name: 'Link a related request' });
  await dialog.getByRole('textbox', { name: 'Request number' }).fill(String(other));
  await dialog.getByRole('button', { name: 'Link request' }).click();
  await expect(toasts(page)).toContainText('Request linked.');
  await expect(dialog).toHaveCount(0);
  await expect(related().getByRole('listitem')).toHaveCount(1);
  await expect(related().getByRole('listitem')).toContainText('E2E related: replace the printers');
  await expect(conversation(page)).toContainText(
    /Linked this request to [A-Z]+-\d+: E2E related: replace the printers\./,
  );

  // The other request shows it too, and its number leads back.
  await related()
    .getByRole('link', { name: new RegExp(`-${String(other)}$`) })
    .click();
  await expect(page).toHaveURL(new RegExp(`/requests/AD-${String(other)}$`));
  await expect(related().getByRole('listitem')).toContainText('E2E related: the printer is broken');

  // Removed from there, it's gone from both.
  await related()
    .getByRole('button', { name: new RegExp(`^Remove the link to [A-Z]+-${String(one)}$`) })
    .click();
  await expect(toasts(page)).toContainText(/Link to [A-Z]+-\d+ removed\./);
  await expect(related()).toContainText('No related requests yet.');
  await page.goto(`/requests/AD-${one}`);
  await expect(related()).toContainText('No related requests yet.');
  await expect(conversation(page)).toContainText(/Removed the link to [A-Z]+-\d+/);

  // Someone at the company sees no card and no line in the history.
  const client = await browser.newContext();
  await client.addCookies(clientCookies());
  const theirs = await client.newPage();
  await theirs.goto(`/requests/AD-${one}`);
  await expect(
    theirs.getByRole('heading', { level: 1, name: 'E2E related: the printer is broken' }),
  ).toBeVisible();
  await expect(theirs.getByRole('region', { name: 'Related requests' })).toHaveCount(0);
  await expect(main(theirs)).not.toContainText('replace the printers');
  await client.close();
});

test('the staff are told when the number names no request they can link', async ({ page }) => {
  const one = await storeOwnRequest({ title: 'E2E related: a number that isn’t there' });
  await page.context().addCookies(staffCookies());

  await page.goto(`/requests/AD-${one}`);
  const related = page.getByRole('region', { name: 'Related requests' });
  await related.getByRole('button', { name: 'Link a request' }).click();
  const dialog = page.getByRole('dialog', { name: 'Link a related request' });
  const field = dialog.getByRole('textbox', { name: 'Request number' });
  await field.fill(String(one));
  await dialog.getByRole('button', { name: 'Link request' }).click();
  // An open dialog shows its error inline, without a toast.
  await expect(dialog.getByRole('alert')).toContainText('A request can’t be linked to itself.');
  await field.fill('999999');
  await dialog.getByRole('button', { name: 'Link request' }).click();
  await expect(dialog.getByRole('alert')).toContainText('There’s no request with that number');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(related.getByRole('button', { name: 'Link a request' })).toBeFocused();
});

test('the staff merge a duplicate, which the company sees until it reopens it', async ({
  browser,
  page,
}) => {
  const original = await storeOwnRequest({ title: 'E2E merge: the printers print blank pages' });
  const duplicate = await storeOwnRequest({ title: 'E2E merge: the printer is broken' });
  await page.context().addCookies(staffCookies());

  await page.goto(`/requests/AD-${String(duplicate)}`);
  const details = page.getByRole('region', { name: 'Details' });
  await details.getByRole('button', { name: 'Merge into another request…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Merge into another request' });
  await dialog
    .getByRole('textbox', { name: 'Number of the request it repeats' })
    .fill(String(original));
  await dialog.getByRole('button', { name: 'Merge request' }).click();
  await expect(toasts(page)).toContainText('Request merged.');
  await expect(main(page)).toContainText(
    /This request was merged into [A-Z]+-\d+: E2E merge: the printers print blank pages\./,
  );
  await expect(details.getByRole('button', { name: 'Merge into another request…' })).toHaveCount(0);
  await expect(conversation(page)).toContainText(
    /Merged this request into [A-Z]+-\d+: E2E merge: the printers print blank pages\./,
  );

  // The original says so too, and its link leads there.
  await main(page)
    .getByRole('status')
    .filter({ hasText: 'This request was merged into' })
    .getByRole('link', { name: new RegExp(`-${String(original)}$`) })
    .click();
  await expect(page).toHaveURL(new RegExp(`/requests/AD-${String(original)}$`));
  await expect(conversation(page)).toContainText(
    /Merged [A-Z]+-\d+: E2E merge: the printer is broken into this request\./,
  );

  // Someone at the company sees the notice, and reopening the duplicate ends the merge.
  const client = await browser.newContext();
  await client.addCookies(clientCookies());
  const theirs = await client.newPage();
  await theirs.goto(`/requests/AD-${String(duplicate)}`);
  await expect(main(theirs)).toContainText('This request was merged into');
  await theirs.getByRole('button', { name: 'Reopen' }).click();
  await expect(main(theirs)).not.toContainText('This request was merged into');
  await client.close();
});
