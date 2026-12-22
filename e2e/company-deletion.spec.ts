/**
 * @file End-to-end tests for deleting a company for good (decision 0104): a
 * staff Admin plans it for a deactivated company after typing its name, with
 * the keyboard, which shows under the company's header to the staff who may
 * deactivate it, stops it from being reactivated, and is cancelled from the
 * notice. Someone who confirmed it's them long ago is sent to do so before the
 * dialog opens, and comes back to its card. Other staff are offered neither.
 * The dialog and the notice are scanned for accessibility in both modes. Each
 * test has a company of its own.
 */
import { randomUUID } from 'node:crypto';

import expectAccessible from './support/axe';
import { backdateMfaConfirmation, createCompany, findCompanyId, storePerson } from './support/db';
import { PLATFORM_ADMIN, STEP_UP_MANAGER, SUPPORT_STAFF } from './support/fixtures';
import { toasts } from './support/helpers';
import { signedInOnce } from './support/stored-sign-in';
import { expect, test } from './support/test';

const adminCookies = signedInOnce(PLATFORM_ADMIN);
const managerCookies = signedInOnce(STEP_UP_MANAGER);
const supportCookies = signedInOnce(SUPPORT_STAFF);

// Without animations, so a dialog is scanned as it is, not while it fades in.
test.use({ reducedMotion: 'reduce' });

/**
 * A company of the test's own, with one person who is only there.
 *
 * @returns Its name and URL name.
 */
async function ownCompany(): Promise<{ name: string; slug: string }> {
  const suffix = randomUUID().slice(0, 8);
  const company = {
    name: `Adiutor Tests Leaving ${suffix}`,
    slug: `adiutor-tests-leaving-${suffix}`,
  };
  await createCompany(company);
  await storePerson(
    {
      name: 'Adiutor Tests Leaver',
      email: `leaver-${suffix}@adiutor.test`,
      password: `${randomUUID()}-Aa1!`,
    },
    await findCompanyId(company.slug),
  );
  return company;
}

test('a staff Admin plans to delete a deactivated company, and cancels it', async ({
  browser,
  page,
}) => {
  const { name, slug } = await ownCompany();
  await page.context().addCookies(adminCookies());

  // Only a deactivated company can be deleted.
  await page.goto(`/companies/${slug}/settings`);
  await expect(page.getByRole('button', { name: 'Deactivate company' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete for good…' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Deactivate company' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Deactivate' }).click();
  await expect(toasts(page)).toContainText('Company deactivated.');

  const open = page.getByRole('button', { name: 'Delete for good…' });
  await open.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: `Delete ${name} for good?` });
  await expect(dialog).toContainText('In 14 days the company goes');
  await expect(
    dialog.getByRole('link', { name: 'make one on the company’s Data tab' }),
  ).toHaveAttribute('href', `/companies/${slug}/data`);
  const accounts = dialog.getByRole('checkbox', {
    name: 'Also delete the account of the one person who is only at this company',
  });
  await expect(accounts).not.toBeChecked();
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

  await page.keyboard.press('Enter');
  await accounts.focus();
  await page.keyboard.press('Space');
  await expect(accounts).toBeChecked();
  const field = dialog.getByRole('textbox', { name: "This company's name" });
  await expect(field).toHaveAccessibleDescription(`Type ${name} to confirm.`);
  await field.fill('Adiutor Tests Wrong');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText("That isn't this company's name.");
  // A refused attempt keeps what was chosen.
  await expect(accounts).toBeChecked();
  await field.fill(name.toLowerCase());
  await page.keyboard.press('Enter');
  await expect(toasts(page)).toContainText(`${name} will be deleted after`);

  // The card with the button is gone, and the keyboard's place isn't lost with it.
  await expect(dialog).toHaveCount(0);
  await expect(open).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.activeElement === document.body))
    .toBe(false);
  await expect(page.getByRole('button', { name: 'Reactivate company' })).toHaveCount(0);
  const notice = page.getByText(/^This company will be deleted for good after /);
  await expect(notice).toContainText('and the accounts of the people who are only here');
  await expect(page.getByText(/It can't be reactivated unless/)).toBeVisible();
  for (const colorScheme of ['light', 'dark'] as const) {
    // eslint-disable-next-line no-await-in-loop -- one mode after the other
    await page.emulateMedia({ colorScheme });
    // eslint-disable-next-line no-await-in-loop -- one mode after the other
    await expectAccessible(page);
  }

  // A Manager is told, without a way to cancel; Support isn't told.
  const manager = await browser.newContext();
  await manager.addCookies(managerCookies());
  const managing = await manager.newPage();
  await managing.goto(`/companies/${slug}/settings`);
  await expect(managing.getByText(/^This company will be deleted for good after /)).toBeVisible();
  await expect(managing.getByText('A staff Admin can cancel it until then.')).toBeVisible();
  await expect(managing.getByRole('button', { name: 'Cancel the deletion' })).toHaveCount(0);
  await expect(managing.getByRole('button', { name: 'Reactivate company' })).toHaveCount(0);
  await manager.close();
  const support = await browser.newContext();
  await support.addCookies(supportCookies());
  const colleague = await support.newPage();
  await colleague.goto(`/companies/${slug}`);
  await expect(colleague.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(colleague.getByText(/deleted for good/)).toHaveCount(0);
  await support.close();

  await page.getByRole('button', { name: 'Cancel the deletion' }).press('Enter');
  await expect(toasts(page)).toContainText('Deletion cancelled. The company stays deactivated.');
  await expect(notice).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.activeElement === document.body))
    .toBe(false);
  await expect(page.getByRole('button', { name: 'Reactivate company' })).toBeVisible();
  await expect(open).toBeVisible();
});

test('a staff Admin who confirmed long ago confirms it’s them before the dialog opens', async ({
  page,
  putBack,
}) => {
  const { slug } = await ownCompany();
  putBack(async () => {
    await backdateMfaConfirmation(PLATFORM_ADMIN.email, 0);
  });
  await page.context().addCookies(adminCookies());
  await page.goto(`/companies/${slug}/settings`);
  await page.getByRole('button', { name: 'Deactivate company' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Deactivate' }).click();
  await expect(toasts(page)).toContainText('Company deactivated.');
  await backdateMfaConfirmation(PLATFORM_ADMIN.email, 20);

  await page.reload();
  await page.getByRole('button', { name: 'Delete for good…' }).click();
  await expect(page).toHaveURL(
    `/auth/verify?callbackURL=${encodeURIComponent(`/companies/${slug}/settings#delete-company`)}&for=change`,
  );
});
