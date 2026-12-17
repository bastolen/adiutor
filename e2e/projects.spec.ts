/**
 * @file End-to-end tests for projects (decision 0088): a staff Admin turns
 * them on, creates a project with the form (its key suggested from the name
 * until it's typed), gives one company Work and another Follow and adds
 * themselves to its staff members; the people at those companies find it in
 * their navigation, their list and its page, each with their company's
 * level, while someone at a company without access and a Support staff
 * member who isn't on it get the 404 page, and no Projects in their
 * navigation. Projects are turned off again afterwards, as every other spec
 * expects them.
 */
import { randomUUID } from 'node:crypto';

import type { Browser, Locator, Page } from '@playwright/test';

import { createCompany, removeProject, setProjects, storePerson } from './support/db';
import { PLATFORM_ADMIN, STAFF_NAME, SUPPORT_STAFF } from './support/fixtures';
import {
  freshAddress,
  markdownEditor,
  randomClientIp,
  signIn,
  toasts,
  useOwnClientIp,
} from './support/helpers';
import { inOrder } from './support/sequence';
import { expect, test } from './support/test';

/** The password of the people this spec stores. */
const PASSWORD = 'e2e-projects-password';

/**
 * Chooses an option in a select, as people do: a short select opens on a
 * click and lists its options; a long one (more than its search threshold,
 * as the companies are once other specs have added theirs) also has a
 * search field, which narrows the list first.
 *
 * @param field - The select's combobox: the closed field.
 * @param name - The option's name.
 */
async function choose(field: Locator, name: string): Promise<void> {
  const page = field.page();
  // Only the searchable select names its panel while closed; read it before it opens, since an
  // open select hides the rest of the page from `getByRole`.
  const controls = await field.getAttribute('aria-controls');
  await field.click();
  if (controls) {
    const panel = page.locator(`[id="${controls}"]`);
    await panel.getByRole('combobox').fill(name);
    await panel.getByRole('option', { name, exact: true }).click();
  } else {
    await page.getByRole('option', { name, exact: true }).click();
  }
  await expect(field).toHaveText(name);
}

/**
 * A company of its own with a Client, signed in on a browser of their own.
 *
 * @param browser - The browser.
 * @param name - The company's name.
 * @returns The Client's page.
 */
async function clientOfNewCompany(browser: Browser, name: string): Promise<Page> {
  const slug = name.toLowerCase().replaceAll(' ', '-');
  const companyId = await createCompany({ name, slug });
  const person = {
    name: `Client of ${name}`,
    email: freshAddress('projects-client'),
    password: PASSWORD,
  };
  await storePerson(person, companyId, 'client');
  // A client address of its own, so the sign-ins of this spec's people don't share Better Auth's
  // limits per address (`useOwnClientIp`).
  const page = await (
    await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': randomClientIp() } })
  ).newPage();
  await signIn(page, person);
  return page;
}

/**
 * The main navigation of a page: the sidebar from 1024px, which the spec's
 * screen size shows.
 *
 * @param page - The browser page.
 * @returns The navigation.
 */
function navigation(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Main' });
}

test('staff create a project and give companies access, and each sees it at its level', async ({
  page,
  browser,
  putBack,
}) => {
  const suffix = randomUUID().slice(0, 8);
  const key = `P${suffix.slice(0, 6).toUpperCase()}`;
  const name = `Adiutor Tests Website ${suffix}`;
  const works = `Adiutor Tests Works ${suffix}`;
  const follows = `Adiutor Tests Follows ${suffix}`;
  putBack(() => setProjects(false));
  putBack(() => removeProject(key));
  await setProjects(true);

  // The people at three companies of this spec's own: one works on the project, one follows
  // it, and one has no access.
  const worker = await clientOfNewCompany(browser, works);
  const follower = await clientOfNewCompany(browser, follows);
  const outsider = await clientOfNewCompany(browser, `Adiutor Tests Outside ${suffix}`);

  // A staff Admin creates the project: the key follows the name until it's typed.
  await signIn(page, PLATFORM_ADMIN);
  await navigation(page).getByRole('link', { name: 'Projects' }).click();
  await expect(page).toHaveURL('/projects');
  await expect(page).toHaveTitle(`Projects · ${STAFF_NAME}`);
  await page.getByRole('main').getByRole('link', { name: 'New project' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'New project' })).toBeVisible();
  const nameField = page.getByRole('textbox', { name: 'Name' });
  const keyField = page.getByRole('textbox', { name: 'Key' });
  await nameField.fill('Adiutor Tests Website');
  await expect(keyField).toHaveValue('ATW');
  await keyField.fill(key.toLowerCase());
  await expect(keyField).toHaveValue(key);
  await nameField.fill(name);
  await expect(keyField).toHaveValue(key);
  const description = await markdownEditor(page, 'Description (optional)');
  await description.click();
  await page.keyboard.type('Rebuild the website with the companies.');
  await page.getByRole('button', { name: 'Create project' }).click();

  await expect(page).toHaveURL(`/projects/${key}`);
  await expect(toasts(page)).toContainText('Project created.');
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page).toHaveTitle(`Overview · ${name} · ${STAFF_NAME}`);
  await expect(page.getByRole('main')).toContainText('Rebuild the website with the companies.');

  // The pencil beside the description edits it in place, here with a word made bold.
  const about = page.getByRole('region', { name: 'About' });
  const pencil = about.getByRole('button', { name: 'Edit description' });
  await pencil.click();
  await expect(await markdownEditor(page, 'Description')).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' Starting ');
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.type('soon');
  await page.keyboard.press('ControlOrMeta+b');
  await about.getByRole('button', { name: 'Save description' }).click();
  await expect(toasts(page)).toContainText('Description saved.');
  await expect(about.locator('strong')).toHaveText('soon');
  await expect(pencil).toBeFocused();

  // On its Settings: one company works on it, another follows it, and the Admin joins its staff.
  await page
    .getByRole('navigation', { name: 'Project sections' })
    .getByRole('link', { name: 'Settings' })
    .click();
  await expect(page).toHaveTitle(`Settings · ${name} · ${STAFF_NAME}`);
  await inOrder(
    [
      [works, 'Work'],
      [follows, 'Follow'],
    ] as const,
    async ([company, level]) => {
      await page.getByRole('button', { name: 'Give access' }).click();
      const dialog = page.getByRole('dialog', { name: `Give a company access to ${name}` });
      await choose(dialog.getByRole('combobox', { name: 'Company' }), company);
      await dialog.getByRole('radio', { name: new RegExp(`^${level}`) }).check();
      await dialog.getByRole('button', { name: 'Give access' }).click();
      await expect(dialog).toBeHidden();
      await expect(toasts(page)).toContainText(`${company} has access now.`);
      await expect(page.getByRole('combobox', { name: `Level of ${company}` })).toHaveText(level);
    },
  );
  await page.getByRole('button', { name: 'Add myself' }).click();
  await expect(toasts(page)).toContainText('You’re a staff member of the project now.');
  await expect(page.getByRole('list', { name: 'Staff members' })).toContainText(
    PLATFORM_ADMIN.name,
  );

  // Each company's Client finds it in their navigation and list, and its page shows their level.
  await inOrder(
    [
      [worker, works, 'Work'],
      [follower, follows, 'Follow'],
    ] as const,
    async ([client, company, level]) => {
      await client.reload();
      await navigation(client).getByRole('link', { name: 'Projects' }).click();
      await client.getByRole('link', { name }).click();
      await expect(client).toHaveURL(`/projects/${key}`);
      await expect(client.getByRole('heading', { level: 1, name })).toBeVisible();
      // Every reader has its Overview and Tasks; only the staff who manage it or its lead have
      // Settings.
      const sections = client.getByRole('navigation', { name: 'Project sections' });
      await expect(sections.getByRole('link', { name: 'Tasks' })).toBeVisible();
      await expect(sections.getByRole('link', { name: 'Settings' })).toHaveCount(0);
      await expect(client.getByRole('main')).toContainText('Starting soon');
      await expect(client.getByRole('button', { name: 'Edit description' })).toHaveCount(0);
      const companies = client.getByRole('region', { name: 'Companies' });
      await expect(companies.getByRole('listitem').filter({ hasText: company })).toContainText(
        level,
      );
      await expect(client.getByRole('main')).toContainText(PLATFORM_ADMIN.name);
      await client.goto(`/projects/${key}/settings`);
      await expect(client.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    },
  );

  // Someone at a company without access gets the 404 page, and no Projects in their navigation.
  await outsider.goto(`/projects/${key}`);
  await expect(outsider.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await expect(outsider).toHaveTitle(`Not found · ${STAFF_NAME}`);
  await expect(navigation(outsider).getByRole('link', { name: 'Projects' })).toHaveCount(0);

  // So does a Support staff member who isn't one of its staff members.
  const support = await (await browser.newContext()).newPage();
  await useOwnClientIp(support);
  await signIn(support, SUPPORT_STAFF);
  await support.goto(`/projects/${key}`);
  await expect(support.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await expect(support).toHaveTitle(`Not found · ${STAFF_NAME}`);
  await expect(navigation(support).getByRole('link', { name: 'Projects' })).toHaveCount(0);
});
