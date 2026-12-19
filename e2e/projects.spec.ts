/**
 * @file End-to-end tests for projects (decision 0088): a staff Admin turns
 * them on, creates a project with the form (its key suggested from the name
 * until it's typed), gives one company Work and another Follow and adds
 * themselves to its staff members; the people at those companies find it in
 * their navigation, their list and its page, each with their company's
 * level, while someone at a company without access and a Support staff
 * member who isn't on it get the 404 page, and no Projects in their
 * navigation. A second test fills a project with tasks, milestones and
 * assignees and reads its Overview's cards (Tasks, Overdue, Milestones and
 * Workload) as a staff member and as a company's Watcher, who see the same
 * numbers, and follows their links into the Tasks list, filtered. Projects
 * are turned off again afterwards, as every other spec expects them.
 */
import { randomUUID } from 'node:crypto';

import type { Browser, Locator, Page } from '@playwright/test';

import {
  createCompany,
  removeProject,
  setProjects,
  storeMilestone,
  storePerson,
  storeProject,
  storeProjectAccess,
  storeProjectMember,
  storeSubtask,
  storeTask,
  storeTaskAssignee,
} from './support/db';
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

/**
 * Someone stored at a company, signed in on a browser of their own.
 *
 * @param browser - The browser.
 * @param person - Who they are.
 * @param person.name - Their name.
 * @param person.email - Their email address.
 * @param person.password - Their password.
 * @returns Their page.
 */
async function signedInOnOwnBrowser(
  browser: Browser,
  person: { name: string; email: string; password: string },
): Promise<Page> {
  const page = await (
    await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': randomClientIp() } })
  ).newPage();
  await signIn(page, person);
  return page;
}

/**
 * The tasks a Tasks list shows, as its rows: every task's row names its
 * number with the project's key.
 *
 * @param page - The browser page.
 * @param key - The project's key.
 * @returns The rows of tasks.
 */
function taskRows(page: Page, key: string): Locator {
  return page.getByRole('row').filter({ hasText: `${key}-` });
}

test('a project’s overview shows its numbers to the staff and a company’s Watcher, and they open the filtered list', async ({
  page,
  browser,
  putBack,
}) => {
  const suffix = randomUUID().slice(0, 8);
  const key = `O${suffix.slice(0, 6).toUpperCase()}`;
  const company = `Adiutor Tests Overview ${suffix}`;
  putBack(() => setProjects(false));
  putBack(() => removeProject(key));
  await setProjects(true);

  // A company with a Client and a Watcher, working on a project of its own that the staff Admin
  // is a staff member of.
  const companyId = await createCompany({
    name: company,
    slug: company.toLowerCase().replaceAll(' ', '-'),
  });
  const client = {
    name: `Client of ${company}`,
    email: freshAddress('overview-client'),
    password: PASSWORD,
  };
  const watcher = {
    name: `Watcher of ${company}`,
    email: freshAddress('overview-watcher'),
    password: PASSWORD,
  };
  await storePerson(client, companyId, 'client');
  await storePerson(watcher, companyId, 'watcher');
  await storeProject({ key, name: `Adiutor Tests Overview ${suffix}` });
  await storeProjectAccess(key, companyId, 'work');
  await storeProjectMember(key, PLATFORM_ADMIN.email);

  // Milestones: Launch is open and past due, with half its tasks done; Beta is open and has no
  // task; Kickoff is closed.
  const launch = await storeMilestone(key, { name: `Launch ${suffix}`, dueOn: '2026-02-01' });
  await storeMilestone(key, { name: `Beta ${suffix}`, dueOn: '2099-01-01' });
  const kickoff = await storeMilestone(key, { name: `Kickoff ${suffix}`, closed: true });

  // Six open tasks are overdue (the oldest first), two in each open status, and the others are
  // not: one to do without a due date, and a done and a cancelled one with past dates.
  const draft = await storeTask(key, {
    title: 'Draft the brief',
    status: 'todo',
    dueOn: '2026-01-06',
    milestoneId: launch,
  });
  const copy = await storeTask(key, {
    title: 'Write the copy',
    status: 'todo',
    dueOn: '2026-01-07',
    milestoneId: launch,
  });
  const design = await storeTask(key, {
    title: 'Design the page',
    status: 'in_progress',
    dueOn: '2026-01-08',
  });
  await storeTask(key, { title: 'Build the page', status: 'in_progress', dueOn: '2026-01-09' });
  const review = await storeTask(key, {
    title: 'Review the page',
    status: 'in_review',
    dueOn: '2026-01-10',
  });
  const lastOverdue = await storeTask(key, {
    title: 'Check the links',
    status: 'in_review',
    dueOn: '2026-01-11',
  });
  const idea = await storeTask(key, { title: 'Collect ideas', status: 'todo' });
  await storeTask(key, {
    title: 'Ship the logo',
    status: 'done',
    dueOn: '2026-01-05',
    milestoneId: launch,
  });
  await storeTask(key, { title: 'Pick the colours', status: 'done', milestoneId: launch });
  await storeTask(key, {
    title: 'Drop the video',
    status: 'cancelled',
    dueOn: '2026-01-04',
    milestoneId: launch,
  });
  await storeTask(key, { title: 'Hold the kickoff', status: 'done', milestoneId: kickoff });
  await storeSubtask(key, draft, { title: 'Outline the brief', status: 'done' });
  // The Client has two tasks, the staff Admin three, one of them shared.
  await storeTaskAssignee(draft, client.email);
  await storeTaskAssignee(draft, PLATFORM_ADMIN.email);
  await storeTaskAssignee(copy, client.email);
  await storeTaskAssignee(design, PLATFORM_ADMIN.email);
  await storeTaskAssignee(review, PLATFORM_ADMIN.email);

  // What the staff Admin sees: the tasks per status, the subtask among the done ones.
  await signIn(page, PLATFORM_ADMIN);
  await page.goto(`/projects/${key}`);
  const tasks = page.getByRole('region', { name: 'Tasks', exact: true });
  await inOrder(
    ['3 To do', '2 In progress', '2 In review', '4 Done', '1 Cancelled'],
    async (count) => {
      await expect(tasks.getByRole('link', { name: count })).toBeVisible();
    },
  );

  // The milestones: Launch's progress (a cancelled task doesn't count) and Past due, Beta's
  // lack of tasks, and the closed one only once unfolded.
  const milestones = page.getByRole('region', { name: 'Milestones' });
  const launchItem = milestones.getByRole('listitem').filter({ hasText: `Launch ${suffix}` });
  await expect(launchItem).toContainText('2 of 4 done');
  await expect(launchItem).toContainText('Past due');
  const betaItem = milestones.getByRole('listitem').filter({ hasText: `Beta ${suffix}` });
  await expect(betaItem).toContainText('No tasks yet');
  await expect(betaItem).not.toContainText('Past due');
  const closedLink = milestones.getByRole('link', { name: `Kickoff ${suffix}` });
  await expect(closedLink).toBeHidden();
  await milestones.getByRole('button', { name: /^Closed milestones/ }).click();
  await expect(closedLink).toBeVisible();
  await expect(
    milestones.getByRole('listitem').filter({ hasText: `Kickoff ${suffix}` }),
  ).toContainText('1 of 1 done');

  // Overdue: the five overdue longest, with a link to all six.
  const overdue = page.getByRole('region', { name: 'Overdue' });
  const overdueLines = overdue.getByRole('list', { name: 'Overdue tasks' }).getByRole('listitem');
  await expect(overdueLines).toHaveCount(5);
  await expect(overdueLines.first()).toContainText(`${draft} Draft the brief`);
  await expect(overdueLines.last()).toContainText('Review the page');
  await expect(overdue).not.toContainText('Check the links');
  await expect(overdue.getByRole('link', { name: 'See all 6 overdue tasks' })).toBeVisible();

  // Workload: the staff Admin first (three open tasks), with the badge on their own row, then
  // the Client, and the tasks assigned to nobody in the foot.
  const workload = page.getByRole('region', { name: 'Workload' });
  const people = workload.locator('tbody').getByRole('row');
  await expect(people).toHaveCount(2);
  await expect(people.first()).toContainText(PLATFORM_ADMIN.name);
  await expect(people.first()).toContainText('You');
  await expect(people.last()).toContainText(client.name);
  await expect(people.last()).not.toContainText('You');
  await expect(workload.locator('tfoot')).toContainText('Not assigned');

  // Sorting by name keeps the page and puts the Client (A) before the Admin (E).
  await workload.getByRole('button', { name: /^Sort people/ }).click();
  await page.getByRole('menuitemradio', { name: 'Name, A to Z' }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${key}\\?`));
  await expect(people.first()).toContainText(client.name);
  await expect(people.last()).toContainText(PLATFORM_ADMIN.name);

  // A status opens the list with those tasks only.
  await tasks.getByRole('link', { name: '3 To do' }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${key}/tasks\\?.*status=todo`));
  await expect(taskRows(page, key)).toHaveCount(3);
  await expect(taskRows(page, key).filter({ hasText: idea })).toBeVisible();
  await expect(taskRows(page, key).filter({ hasText: design })).toHaveCount(0);

  // "See all 6 overdue tasks" opens the open tasks that are overdue.
  await page.goto(`/projects/${key}`);
  await page
    .getByRole('region', { name: 'Overdue' })
    .getByRole('link', { name: 'See all 6 overdue tasks' })
    .click();
  await expect(page).toHaveURL(new RegExp(`/projects/${key}/tasks\\?.*due=overdue`));
  await expect(taskRows(page, key)).toHaveCount(6);
  await expect(taskRows(page, key).filter({ hasText: lastOverdue })).toBeVisible();
  await expect(taskRows(page, key).filter({ hasText: idea })).toHaveCount(0);

  // A milestone's name opens its tasks in every status, a done one among them.
  await page.goto(`/projects/${key}`);
  await page
    .getByRole('region', { name: 'Milestones' })
    .getByRole('link', { name: `Launch ${suffix}` })
    .click();
  await expect(page).toHaveURL(new RegExp(`/projects/${key}/tasks\\?.*milestone=${launch}`));
  await expect(taskRows(page, key)).toHaveCount(5);
  await expect(taskRows(page, key).filter({ hasText: 'Ship the logo' })).toBeVisible();
  await expect(taskRows(page, key).filter({ hasText: 'Drop the video' })).toBeVisible();

  // A person's count opens their tasks only: the Client's two to do.
  await page.goto(`/projects/${key}`);
  await page
    .getByRole('region', { name: 'Workload' })
    .getByRole('link', { name: `${client.name}: 2 tasks to do` })
    .click();
  await expect(page).toHaveURL(new RegExp(`/projects/${key}/tasks\\?.*status=todo`));
  await expect(taskRows(page, key)).toHaveCount(2);
  await expect(taskRows(page, key).filter({ hasText: draft })).toBeVisible();
  await expect(taskRows(page, key).filter({ hasText: copy })).toBeVisible();

  // The company's Watcher reads the same numbers, with names but no link to a user's page, no
  // address, and nothing to add.
  const watching = await signedInOnOwnBrowser(browser, watcher);
  await watching.goto(`/projects/${key}`);
  const main = watching.getByRole('main');
  await expect(
    watching
      .getByRole('region', { name: 'Tasks', exact: true })
      .getByRole('link', { name: '3 To do' }),
  ).toBeVisible();
  await expect(
    watching
      .getByRole('region', { name: 'Overdue' })
      .getByRole('link', { name: 'See all 6 overdue tasks' }),
  ).toBeVisible();
  const watchedPeople = watching
    .getByRole('region', { name: 'Workload' })
    .locator('tbody')
    .getByRole('row');
  await expect(watchedPeople).toHaveCount(2);
  await expect(watchedPeople.first()).toContainText(PLATFORM_ADMIN.name);
  await expect(watchedPeople.last()).toContainText(client.name);
  await expect(watchedPeople.first()).not.toContainText('You');
  await expect(main.locator('a[href^="/admin/users/"]')).toHaveCount(0);
  await expect(main).not.toContainText('@');
  await expect(main.getByRole('link', { name: 'New task' })).toHaveCount(0);
  await expect(main.getByRole('link', { name: 'Add a milestone' })).toHaveCount(0);
});
