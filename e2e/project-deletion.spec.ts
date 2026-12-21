/**
 * @file End-to-end tests for deleting tasks and projects for good (decision
 * 0100): a staff Admin deletes a task after typing its number, lands on the
 * project's tasks and finds nothing at its address; and plans to delete an
 * archived project after typing its key, which shows on the project's pages
 * to the staff who manage it only, stops it from being restored, and is
 * cancelled from the notice. Someone who confirmed it's them long ago is sent
 * to do so before a dialog opens, and comes back to its card. Other staff are offered neither. The dialogs and
 * the notice are scanned for accessibility in both modes. Each test has a
 * project of its own, and projects are turned off again afterwards, as every
 * other spec expects them.
 */
import { randomUUID } from 'node:crypto';

import expectAccessible from './support/axe';
import {
  backdateMfaConfirmation,
  removeProject,
  setProjects,
  storeOwnRequest,
  storeProject,
  storeProjectMember,
  storeSubtask,
  storeTask,
} from './support/db';
import { PLATFORM_ADMIN, STEP_UP_MANAGER, SUPPORT_STAFF } from './support/fixtures';
import { toasts } from './support/helpers';
import { inOrder } from './support/sequence';
import { signedInOnce } from './support/stored-sign-in';
import { expect, test } from './support/test';

const adminCookies = signedInOnce(PLATFORM_ADMIN);
const managerCookies = signedInOnce(STEP_UP_MANAGER);
const supportCookies = signedInOnce(SUPPORT_STAFF);

// Without animations, so a dialog is scanned as it is, not while it fades in.
test.use({ reducedMotion: 'reduce' });

/**
 * A key no other test's project has.
 *
 * @returns The key.
 */
function ownKey(): string {
  return `E${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
}

test('a staff Admin deletes a task for good, after typing its number', async ({
  browser,
  page,
  putBack,
}) => {
  const key = ownKey();
  await setProjects(true);
  await storeProject({ key, name: 'Adiutor Tests Website' });
  putBack(async () => {
    await removeProject(key);
    await setProjects(false);
  });
  await storeProjectMember(key, SUPPORT_STAFF.email);
  const doomed = await storeTask(key, { title: 'The password is swordfish' });
  const child = await storeSubtask(key, doomed, { title: 'This one stays' });

  // Support works on it, and isn't offered to delete it.
  const support = await browser.newContext();
  await support.addCookies(supportCookies());
  const colleague = await support.newPage();
  await colleague.goto(`/tasks/${doomed}`);
  await expect(colleague.getByRole('heading', { level: 1 })).toContainText('swordfish');
  await expect(colleague.getByRole('button', { name: 'Delete task…' })).toHaveCount(0);
  await support.close();

  await page.context().addCookies(adminCookies());
  await page.goto(`/tasks/${doomed}`);
  const open = page.getByRole('button', { name: 'Delete task…' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: `Delete ${doomed} for good?` });
  await expect(dialog).toContainText('Its subtasks stay, as tasks of their own.');
  await expect(dialog).not.toContainText('time logged');
  const field = dialog.getByRole('textbox', { name: "This task's number" });
  await expect(field).toHaveAccessibleDescription(`Type ${doomed} to confirm.`);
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
  await field.fill(child);
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText("That isn't this task's number.");
  await field.fill(doomed);
  await dialog.getByRole('button', { name: 'Delete for good' }).click();
  await expect(toasts(page)).toContainText('Task deleted.');
  await expect(page).toHaveURL(new RegExp(`/projects/${key}/tasks$`));
  // The page loaded afresh: what was deleted isn't kept in the browser either.
  expect(await page.content()).not.toContain('swordfish');
  await expect(page.getByRole('link', { name: 'This one stays' })).toBeVisible();

  await page.goto(`/tasks/${doomed}`);
  await expect(page.getByRole('heading', { level: 1 })).not.toContainText('swordfish');
  await expect(page.getByRole('region', { name: 'Description' })).toHaveCount(0);
});

test('a staff Admin plans to delete an archived project, and cancels it', async ({
  browser,
  page,
  putBack,
}) => {
  const key = ownKey();
  await setProjects(true);
  await storeProject({ key, name: 'Adiutor Tests Old website' });
  putBack(async () => {
    await removeProject(key);
    await setProjects(false);
  });
  await storeProjectMember(key, SUPPORT_STAFF.email);
  await page.context().addCookies(adminCookies());

  // Only an archived project can be deleted.
  await page.goto(`/projects/${key}/settings`);
  await expect(page.getByRole('button', { name: 'Archive project' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete project…' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Archive project' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive' }).click();
  await expect(toasts(page)).toContainText('Adiutor Tests Old website archived.');

  const open = page.getByRole('button', { name: 'Delete project…' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Delete Adiutor Tests Old website for good?' });
  await expect(dialog).toContainText('In 14 days the project goes');
  for (const colorScheme of ['light', 'dark'] as const) {
    // eslint-disable-next-line no-await-in-loop -- one mode after the other
    await page.emulateMedia({ colorScheme });
    // eslint-disable-next-line no-await-in-loop -- one mode after the other
    await expectAccessible(page, '[role="dialog"]');
  }
  const field = dialog.getByRole('textbox', { name: "This project's key" });
  await field.fill('NOPE');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText("That isn't this project's key.");
  await field.fill(key.toLowerCase());
  await dialog.getByRole('button', { name: 'Plan the deletion' }).click();
  await expect(toasts(page)).toContainText('Adiutor Tests Old website will be deleted after');

  // The card with the button is gone, and the keyboard's place isn't lost with it.
  await expect(dialog).toHaveCount(0);
  await expect(open).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.activeElement === document.body))
    .toBe(false);
  await expect(page.getByRole('button', { name: 'Restore project' })).toHaveCount(0);
  const notice = page.getByText(/^This project will be deleted for good after /);
  await expect(notice).toBeVisible();
  for (const colorScheme of ['light', 'dark'] as const) {
    // eslint-disable-next-line no-await-in-loop -- one mode after the other
    await page.emulateMedia({ colorScheme });
    // eslint-disable-next-line no-await-in-loop -- one mode after the other
    await expectAccessible(page);
  }

  // A Manager is told, without a way to cancel; Support, who's on the project, isn't told.
  const manager = await browser.newContext();
  await manager.addCookies(managerCookies());
  const managing = await manager.newPage();
  await managing.goto(`/projects/${key}`);
  await expect(managing.getByText(/^This project will be deleted for good after /)).toBeVisible();
  await expect(managing.getByText('A staff Admin can cancel it until then.')).toBeVisible();
  await expect(managing.getByRole('button', { name: 'Cancel the deletion' })).toHaveCount(0);
  await manager.close();
  const support = await browser.newContext();
  await support.addCookies(supportCookies());
  const colleague = await support.newPage();
  await colleague.goto(`/projects/${key}`);
  await expect(colleague.getByRole('heading', { level: 1 })).toContainText('Old website');
  await expect(colleague.getByText(/deleted for good/)).toHaveCount(0);
  await support.close();

  await page.getByRole('button', { name: 'Cancel the deletion' }).click();
  await expect(toasts(page)).toContainText('Deletion cancelled. The project stays archived.');
  await expect(notice).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => document.activeElement === document.body))
    .toBe(false);
  await expect(page.getByRole('button', { name: 'Restore project' })).toBeVisible();
  await expect(open).toBeVisible();
});

test('a staff Admin who confirmed long ago confirms it’s them before a dialog to delete opens', async ({
  page,
  putBack,
}) => {
  const key = ownKey();
  await setProjects(true);
  await storeProject({ key, name: 'Adiutor Tests Old website' });
  putBack(async () => {
    await backdateMfaConfirmation(PLATFORM_ADMIN.email, 0);
    await removeProject(key);
    await setProjects(false);
  });
  const reference = await storeTask(key);
  await page.context().addCookies(adminCookies());
  await page.goto(`/projects/${key}/settings`);
  await page.getByRole('button', { name: 'Archive project' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Archive' }).click();
  await expect(toasts(page)).toContainText('archived.');
  await backdateMfaConfirmation(PLATFORM_ADMIN.email, 20);

  const request = `/requests/AD-${await storeOwnRequest({ title: 'E2E deletion: confirm first' })}`;
  await inOrder(
    [
      {
        path: `/tasks/${reference}`,
        button: 'Delete task…',
        back: `/tasks/${reference}#task-details`,
      },
      {
        path: `/projects/${key}/settings`,
        button: 'Delete project…',
        back: `/projects/${key}/settings#delete`,
      },
      { path: request, button: 'Delete request…', back: `${request}#request-details` },
    ],
    async ({ path, button, back }) => {
      await page.goto(path);
      await page.getByRole('button', { name: button }).click();
      await expect(page).toHaveURL(
        `/auth/verify?callbackURL=${encodeURIComponent(back)}&for=change`,
      );
    },
  );
});
