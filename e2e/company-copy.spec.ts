/**
 * @file End-to-end tests for a copy of a company's data (decisions 0102 and
 * 0103): a staff Admin chooses the company's copy or the staff's in a dialog
 * on the company's Data tab with the keyboard, gets an email that links back
 * to it, and downloads a ZIP; someone who confirmed
 * it's them long ago is sent to do so first, for making one and for the
 * download; a download that's refused comes back to the tab, which says why;
 * and staff who may not make one have neither the tab nor the page. Each
 * test uses a company no other spec makes copies of, and removes its copies
 * again.
 */
import { readFile } from 'node:fs/promises';

import { unzipped } from '../tests/files/zips';
import expectAccessible from './support/axe';
import { backdateMfaConfirmation, removeCompanyCopies, storeOwnRequest } from './support/db';
import {
  OWNED_COMPANY_NAME,
  OWNED_COMPANY_SLUG,
  PLATFORM_ADMIN,
  SUPPORT_STAFF,
} from './support/fixtures';
import { toasts } from './support/helpers';
import { countEmails, runJobs, waitForNewEmail } from './support/outbox';
import { signedInOnce } from './support/stored-sign-in';
import { expect, test } from './support/test';

const adminCookies = signedInOnce(PLATFORM_ADMIN);
const supportCookies = signedInOnce(SUPPORT_STAFF);

// Without animations, so the page is scanned as it is, not while its colours change.
test.use({ reducedMotion: 'reduce' });

/** The company's Data tab. */
const DATA_TAB = `/companies/${OWNED_COMPANY_SLUG}/data`;

/** Where confirming it's them comes back to: the tab, at its card. */
const CONFIRM_URL = `/auth/verify?callbackURL=${encodeURIComponent(`${DATA_TAB}#company-copies`)}&for=change`;

test('a staff Admin makes a copy of a company’s data and downloads it', async ({
  page,
  putBack,
}) => {
  putBack(() => removeCompanyCopies(OWNED_COMPANY_SLUG));
  const number = await storeOwnRequest({
    companySlug: OWNED_COMPANY_SLUG,
    raisedBy: PLATFORM_ADMIN.email,
    title: 'E2E copy: the scanner jams',
  });
  const emails = await countEmails(PLATFORM_ADMIN.email);
  await page.context().addCookies(adminCookies());
  await page.goto(`/companies/${OWNED_COMPANY_SLUG}`);
  await page
    .getByRole('navigation', { name: 'Company sections' })
    .getByRole('link', { name: 'Data' })
    .click();
  const card = page.getByRole('region', { name: `Copy of ${OWNED_COMPANY_NAME}’s data` });
  await expect(card).toContainText('No copies yet');
  await expectAccessible(page);

  const make = card.getByRole('button', { name: 'Make a copy' });
  await make.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: `Make a copy of ${OWNED_COMPANY_NAME}’s data` });
  await expect(dialog.getByRole('radio', { name: 'For the company' })).toBeChecked();
  for (const colorScheme of ['light', 'dark'] as const) {
    // eslint-disable-next-line no-await-in-loop -- one mode after the other
    await page.emulateMedia({ colorScheme });
    // eslint-disable-next-line no-await-in-loop -- one mode after the other
    await expectAccessible(page);
  }
  await page.emulateMedia({ colorScheme: 'light' });
  // Escape closes it, and the keyboard is back on the button.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(make).toBeFocused();
  await page.keyboard.press('Enter');
  await dialog.getByRole('button', { name: 'Make a copy' }).click();
  await expect(toasts(page)).toContainText('The copy is being made.');
  // One of each kind at a time: the company's can't be chosen again while it's made.
  await expect(card.getByText('Being made')).toBeVisible();
  await make.click();
  await expect(dialog.getByRole('radio', { name: 'For the company' })).toBeDisabled();
  await expect(dialog.getByRole('radio', { name: 'For the staff' })).toBeChecked();
  await page.keyboard.press('Escape');

  const email = await waitForNewEmail(PLATFORM_ADMIN.email, emails);
  expect(email.subject).toBe(`The copy of ${OWNED_COMPANY_NAME}’s data is ready`);
  expect(email.text).toContain(DATA_TAB);
  await page.reload();
  await expect(card.getByText(/Available until/)).toBeVisible();
  for (const colorScheme of ['light', 'dark'] as const) {
    // eslint-disable-next-line no-await-in-loop -- one mode after the other
    await page.emulateMedia({ colorScheme });
    // eslint-disable-next-line no-await-in-loop -- one mode after the other
    await expectAccessible(page);
  }

  const link = card.getByRole('link', { name: /^Download/ });
  const waiting = page.waitForEvent('download');
  await link.focus();
  await page.keyboard.press('Enter');
  const download = await waiting;
  expect(download.suggestedFilename()).toMatch(
    new RegExp(`^${OWNED_COMPANY_SLUG}-\\d{4}-\\d{2}-\\d{2}\\.zip$`),
  );
  const files = unzipped(await readFile(await download.path()));
  expect(files.get(`requests/AD-${number}/request.json`)?.toString('utf8')).toContain(
    'E2E copy: the scanner jams',
  );
  await expect(page).toHaveURL(DATA_TAB);

  // Gone by the time it's asked for: back on the tab, which says so.
  const href = await link.getAttribute('href');
  await removeCompanyCopies(OWNED_COMPANY_SLUG);
  await link.click();
  await expect(card.getByRole('alert')).toContainText('That copy isn’t there any more.');
  // Said once: the reason leaves the address.
  await expect(page).toHaveURL(DATA_TAB);

  // Its address is no way around the rights.
  await page.context().clearCookies();
  await page.context().addCookies(supportCookies());
  await page.goto(String(href));
  await expect(page.getByRole('heading', { level: 1 })).not.toContainText(OWNED_COMPANY_NAME);
  await expect(page.getByRole('button', { name: 'Make a copy' })).toHaveCount(0);
  await page.goto(`/companies/${OWNED_COMPANY_SLUG}`);
  await expect(page.getByRole('navigation', { name: 'Company sections' })).not.toContainText(
    'Data',
  );
});

test('someone who confirmed long ago confirms it’s them before making or downloading a copy', async ({
  page,
  putBack,
}) => {
  putBack(async () => {
    await backdateMfaConfirmation(PLATFORM_ADMIN.email, 0);
    await removeCompanyCopies(OWNED_COMPANY_SLUG);
  });
  await page.context().addCookies(adminCookies());
  await page.goto(DATA_TAB);
  await page.getByRole('button', { name: 'Make a copy' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Make a copy' }).click();
  await expect(toasts(page)).toContainText('The copy is being made.');
  await runJobs();
  await backdateMfaConfirmation(PLATFORM_ADMIN.email, 20);

  await page.reload();
  await page.getByRole('button', { name: 'Make a copy' }).click();
  await expect(page).toHaveURL(CONFIRM_URL);
  await page.goto(DATA_TAB);
  await page.getByRole('link', { name: /^Download/ }).click();
  await expect(page).toHaveURL(CONFIRM_URL);
});

test('a staff Admin makes the staff’s copy, marked as such', async ({ page, putBack }) => {
  putBack(() => removeCompanyCopies(OWNED_COMPANY_SLUG));
  const emails = await countEmails(PLATFORM_ADMIN.email);
  await page.context().addCookies(adminCookies());
  await page.goto(DATA_TAB);
  const card = page.getByRole('region', { name: `Copy of ${OWNED_COMPANY_NAME}’s data` });
  await card.getByRole('button', { name: 'Make a copy' }).click();
  const dialog = page.getByRole('dialog', { name: `Make a copy of ${OWNED_COMPANY_NAME}’s data` });
  const staff = dialog.getByRole('radio', { name: 'For the staff' });
  await staff.focus();
  await page.keyboard.press('Space');
  await expect(staff).toBeChecked();
  await dialog.getByRole('button', { name: 'Make a copy' }).click();
  await expect(toasts(page)).toContainText('The copy is being made.');

  const email = await waitForNewEmail(PLATFORM_ADMIN.email, emails);
  expect(email.subject).toBe(`The staff’s copy of ${OWNED_COMPANY_NAME}’s data is ready`);
  await page.reload();
  await expect(card.getByText('For the staff')).toBeVisible();
  await expectAccessible(page);

  const waiting = page.waitForEvent('download');
  await card.getByRole('link', { name: /^Download/ }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toMatch(
    new RegExp(`^${OWNED_COMPANY_SLUG}-staff-\\d{4}-\\d{2}-\\d{2}\\.zip$`),
  );
  const files = unzipped(await readFile(await download.path()));
  expect(files.has('staff.json')).toBe(true);
  expect(files.get('about.json')?.toString('utf8')).toContain('"copy": "staff"');
});
