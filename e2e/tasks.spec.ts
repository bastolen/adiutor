/**
 * @file End-to-end tests for a project's tasks (decision 0088): in a project
 * of the spec's own, a Client at a company that works on it creates the first
 * task with the form; a staff member on the project comments, changes its
 * status and details, and finds it by a word of the comment; a Client at a
 * company that follows it comments but can't change it; an edit shows
 * "Edited" to everyone and its earlier versions to the staff only; and
 * someone at a company without access gets the 404 page. Projects are turned
 * off again afterwards, as every other spec expects them.
 */
import { randomUUID } from 'node:crypto';

import type { Browser, Page } from '@playwright/test';

import {
  createCompany,
  removeProject,
  setProjects,
  storePerson,
  storeProject,
  storeProjectAccess,
  storeProjectMember,
} from './support/db';
import { STAFF_NAME, SUPPORT_STAFF } from './support/fixtures';
import {
  freshAddress,
  markdownEditor,
  randomClientIp,
  signIn,
  toasts,
  useOwnClientIp,
} from './support/helpers';
import { expect, test } from './support/test';

/** The password of the people this spec stores. */
const PASSWORD = 'e2e-tasks-password';

/**
 * A company of its own with a Client, signed in on a browser of their own.
 *
 * @param browser - The browser.
 * @param name - The company's name.
 * @returns The company's ID, the Client's name and their page.
 */
async function clientOfNewCompany(
  browser: Browser,
  name: string,
): Promise<{ companyId: string; person: string; page: Page }> {
  const slug = name.toLowerCase().replaceAll(' ', '-');
  const companyId = await createCompany({ name, slug });
  const person = {
    name: `Client of ${name}`,
    email: freshAddress('tasks-client'),
    password: PASSWORD,
  };
  await storePerson(person, companyId, 'client');
  // A client address of its own, so the sign-ins of this spec's people don't share Better Auth's
  // limits per address (`useOwnClientIp`).
  const page = await (
    await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': randomClientIp() } })
  ).newPage();
  await signIn(page, person);
  return { companyId, person: person.name, page };
}

/**
 * Types a text into a Markdown field, after what it holds.
 *
 * @param page - The browser page.
 * @param label - The field's label.
 * @param text - The text.
 */
async function typeInto(page: Page, label: string, text: string): Promise<void> {
  const editor = await markdownEditor(page, label);
  await editor.click();
  await page.keyboard.type(text);
}

test('a company creates a task, the staff work on it, and each reader sees what they may', async ({
  page,
  browser,
  putBack,
}) => {
  const suffix = randomUUID().slice(0, 8);
  const key = `T${suffix.slice(0, 6).toUpperCase()}`;
  const name = `Adiutor Tests Tasks ${suffix}`;
  const reference = `${key}-1`;
  const word = `marmalade${suffix}`;
  putBack(() => setProjects(false));
  putBack(() => removeProject(key));
  await setProjects(true);
  await storeProject({ key, name });
  await storeProjectMember(key, SUPPORT_STAFF.email);

  const worker = await clientOfNewCompany(browser, `Adiutor Tests Task Works ${suffix}`);
  const follower = await clientOfNewCompany(browser, `Adiutor Tests Task Follows ${suffix}`);
  const outsider = await clientOfNewCompany(browser, `Adiutor Tests Task Outside ${suffix}`);
  await storeProjectAccess(key, worker.companyId, 'work');
  await storeProjectAccess(key, follower.companyId, 'follow');

  // The Client of the company that works on it creates the first task from the empty Tasks tab.
  await worker.page.goto(`/projects/${key}`);
  await worker.page
    .getByRole('navigation', { name: 'Project sections' })
    .getByRole('link', { name: 'Tasks' })
    .click();
  await expect(worker.page).toHaveURL(`/projects/${key}/tasks`);
  await expect(worker.page.getByText('No open tasks yet')).toBeVisible();
  await worker.page.getByRole('main').getByRole('link', { name: 'New task' }).first().click();
  await expect(worker.page).toHaveURL(`/projects/${key}/tasks/new`);
  await worker.page.getByRole('textbox', { name: 'Title' }).fill('Replace the hero image');
  await typeInto(worker.page, 'Description (optional)', 'The current one is too dark on phones.');
  await worker.page.getByRole('combobox', { name: 'Priority' }).click();
  await worker.page.getByRole('option', { name: 'High' }).click();
  await worker.page.getByLabel('Due date (optional)').fill('2026-12-18');
  await worker.page.getByRole('button', { name: 'Create task' }).click();

  await expect(worker.page).toHaveURL(`/tasks/${reference}`);
  await expect(toasts(worker.page)).toContainText('Task created.');
  await expect(
    worker.page.getByRole('heading', { level: 1, name: 'Replace the hero image' }),
  ).toBeVisible();
  await expect(worker.page).toHaveTitle(`Task ${reference} · ${STAFF_NAME}`);
  await expect(worker.page.getByRole('main')).toContainText(
    'The current one is too dark on phones.',
  );

  // Another spelling of the number opens the task at its own.
  await worker.page.goto(`/tasks/${reference.toLowerCase()}`);
  await expect(worker.page).toHaveURL(`/tasks/${reference}`);

  // A staff member on the project comments, and changes its status and details.
  await useOwnClientIp(page);
  await signIn(page, SUPPORT_STAFF);
  await page.goto(`/tasks/${reference}`);
  await typeInto(page, 'Your comment', `Found a ${word} photo that fits.`);
  await page.getByRole('button', { name: 'Add comment' }).click();
  await expect(toasts(page)).toContainText('Comment added.');
  const activity = page.getByRole('region', { name: 'Activity' });
  await expect(activity).toContainText(`Found a ${word} photo that fits.`);

  await page.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'In progress' }).click();
  await expect(toasts(page)).toContainText('Status saved.');
  await expect(activity).toContainText('You changed the status from To do to In progress.');

  // Escape closes the dialog and gives focus back to its button.
  const editDetails = page.getByRole('button', { name: 'Edit details' });
  await editDetails.click();
  const dialog = page.getByRole('dialog', { name: 'Edit this task’s details' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(editDetails).toBeFocused();
  await editDetails.click();
  await dialog.getByRole('textbox', { name: 'Title' }).fill('Replace the hero images');
  await dialog.getByRole('button', { name: 'Save details' }).click();
  await expect(dialog).toBeHidden();
  await expect(toasts(page)).toContainText('Details saved.');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Replace the hero images' }),
  ).toBeVisible();
  await expect(activity).toContainText(
    'You renamed the task from “Replace the hero image” to “Replace the hero images”.',
  );

  // The Tasks table finds the task by a word of the comment, and says where.
  await page.goto(`/projects/${key}/tasks?q=${word}`);
  const found = page.getByRole('row').filter({ hasText: reference });
  await expect(found).toContainText('Replace the hero images');
  await expect(found).toContainText(word);

  // The Client who works on it edits the description: everyone sees "Edited", only the staff
  // what it said before.
  await worker.page.goto(`/tasks/${reference}`);
  await worker.page.getByRole('button', { name: 'Edit description' }).click();
  await typeInto(worker.page, 'Description', ' Use the new photo.');
  await worker.page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(toasts(worker.page)).toContainText('Changes saved.');
  await expect(worker.page.getByRole('main')).toContainText('Use the new photo.');
  await expect(worker.page.getByText('Edited', { exact: true }).first()).toBeVisible();
  await expect(worker.page.getByRole('button', { name: 'Edited' })).toHaveCount(0);
  await page.goto(`/tasks/${reference}`);
  await page.getByRole('button', { name: 'Edited' }).first().click();
  const versions = page.getByRole('dialog', { name: 'Earlier versions' });
  await expect(versions).toContainText('The current one is too dark on phones.');
  await page.keyboard.press('Escape');
  await expect(versions).toBeHidden();

  // The Client of the company that follows it comments, but can't create or change a task.
  await follower.page.goto(`/projects/${key}/tasks`);
  await expect(follower.page.getByRole('link', { name: 'Replace the hero images' })).toBeVisible();
  await expect(follower.page.getByRole('link', { name: 'New task' })).toHaveCount(0);
  await follower.page.getByRole('link', { name: 'Replace the hero images' }).click();
  await expect(follower.page).toHaveURL(`/tasks/${reference}`);
  await expect(follower.page.getByRole('combobox', { name: 'Status' })).toHaveCount(0);
  // The status shows as a label instead.
  await expect(follower.page.getByRole('region', { name: 'Details' })).toContainText('In progress');
  await expect(follower.page.getByRole('button', { name: 'Edit details' })).toHaveCount(0);
  await expect(follower.page.getByRole('button', { name: 'Edit description' })).toHaveCount(0);
  await typeInto(follower.page, 'Your comment', 'We’ll send the photo on Monday.');
  await follower.page.getByRole('button', { name: 'Add comment' }).click();
  await expect(toasts(follower.page)).toContainText('Comment added.');
  await follower.page.goto(`/projects/${key}/tasks/new`);
  await expect(
    follower.page.getByRole('heading', { level: 1, name: 'Page not found' }),
  ).toBeVisible();

  // Someone at a company without access gets the 404 page.
  await outsider.page.goto(`/tasks/${reference}`);
  await expect(
    outsider.page.getByRole('heading', { level: 1, name: 'Page not found' }),
  ).toBeVisible();
  await expect(outsider.page).toHaveTitle(`Not found · ${STAFF_NAME}`);
  await outsider.page.goto(`/projects/${key}/tasks`);
  await expect(
    outsider.page.getByRole('heading', { level: 1, name: 'Page not found' }),
  ).toBeVisible();
});
