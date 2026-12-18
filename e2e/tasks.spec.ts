/**
 * @file End-to-end tests for a project's tasks (decision 0088), each in a
 * project of the spec's own:
 *
 * - A Client at a company that works on it creates the first task with the
 *   form; a staff member on the project comments, changes its status and
 *   details, and finds it by a word of the comment; a Client at a company
 *   that follows it comments but can't change it; an edit shows "Edited" to
 *   everyone and its earlier versions to the staff only; and someone at a
 *   company without access gets the 404 page.
 * - The people on a task: a Client who works on it assigns a staff member
 *   and a colleague, and the history says so; the colleague finds it in My
 *   tasks, from the dashboard's tile, and sorts their tasks; a Client at a
 *   company that follows it subscribes and unsubscribes, without the
 *   controls that change other people; a comment mentions them by name; and
 *   once the colleague's company only follows the project, they're no longer
 *   among its assignees, nor have My tasks.
 * - Subtasks and the checklist: a new task shows neither section; a Client
 *   who works on it opens them from the Add menu (a subtask's menu offers
 *   the checklist alone), adds a subtask by its title and one with every detail, puts an existing task under it by
 *   its number (refused, with why, for one with subtasks and for itself),
 *   takes one off through its line menu, and both histories say so; the Tasks table names the
 *   parent; they add, tick, edit, move and remove checklist items, none of
 *   which goes in the history; and a Client at a company that follows the
 *   project reads both sections, which they fold, without an Add menu or
 *   line menus.
 * - A project's board: a staff member on the project narrows the Tasks table
 *   to their own tasks and takes the filter to the board with the toggle,
 *   under the same Tasks tab; they move a card with its Move menu (focus
 *   following it) and another by dragging it; a lane links to the table of
 *   all its tasks; and a Client at a company that follows the project reads
 *   the board without a Move menu or a grip.
 * - Files (decision 0089): a Client who works on it creates a task with a
 *   file, a Client at a company that follows it comments with one; both
 *   find them in the Files card and the viewer; the follower removes their
 *   own comment's file but never the description's, which the worker
 *   removes; and someone at a company without access gets neither file.
 * - Links (decision 0090): workers link two tasks of a project as blocking
 *   and as related, read both sides with the history of both, are refused a
 *   task of another project, and remove a link (focus moving to the card's
 *   heading); a Client at a company that follows the project reads the links
 *   without controls. A staff Admin turns a request into a task, which links
 *   them and leaves the request's status as it is, and links and unlinks
 *   another task from the request's page. A link between a request and a
 *   task shows only to readers of both.
 *
 * Projects are turned off again afterwards, as every other spec expects them.
 */
import { randomUUID } from 'node:crypto';

import type { Browser, Locator, Page } from '@playwright/test';

import {
  createCompany,
  removeProject,
  setProjects,
  storePerson,
  storeProject,
  storeProjectAccess,
  storeProjectMember,
  storeSubtask,
  storeTask,
  storeRequest,
  storeTaskAssignee,
  storeTaskLink,
  storeTaskRequestLink,
} from './support/db';
import { PLATFORM_ADMIN, STAFF_NAME, SUPPORT_STAFF } from './support/fixtures';
import {
  freshAddress,
  markdownEditor,
  randomClientIp,
  signIn,
  taskBoardLane,
  toasts,
  useOwnClientIp,
} from './support/helpers';
import { inOrder, repeatInOrder } from './support/sequence';
import { expect, test } from './support/test';

/** The password of the people this spec stores. */
const PASSWORD = 'e2e-tasks-password';

/** A Client this spec stored, signed in on a browser of their own. */
interface SignedInClient {
  /** Their user ID. */
  userId: string;
  /** Their name. */
  name: string;
  /** Their email address. */
  email: string;
  /** Their page. */
  page: Page;
}

/**
 * A Client of a company, stored and signed in on a browser of their own.
 *
 * @param browser - The browser.
 * @param companyId - Their company.
 * @param name - Their name.
 * @returns Who they are, and their page.
 */
async function clientAt(
  browser: Browser,
  companyId: string,
  name: string,
): Promise<SignedInClient> {
  const person = { name, email: freshAddress('tasks-client'), password: PASSWORD };
  const userId = await storePerson(person, companyId, 'client');
  // A client address of its own, so the sign-ins of this spec's people don't share Better Auth's
  // limits per address (`useOwnClientIp`).
  const page = await (
    await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': randomClientIp() } })
  ).newPage();
  await signIn(page, person);
  return { userId, name, email: person.email, page };
}

/**
 * A company of its own with a Client, signed in on a browser of their own.
 *
 * @param browser - The browser.
 * @param name - The company's name.
 * @returns The company's ID, and the Client with their page.
 */
async function clientOfNewCompany(
  browser: Browser,
  name: string,
): Promise<SignedInClient & { companyId: string }> {
  const slug = name.toLowerCase().replaceAll(' ', '-');
  const companyId = await createCompany({ name, slug });
  return { companyId, ...(await clientAt(browser, companyId, `Client of ${name}`)) };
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

/**
 * The people a task's Details card says it's assigned to: the line beside
 * each one's avatar, with their name.
 *
 * @param page - The browser page, on a task's page.
 * @returns Their lines.
 */
function assigneesOf(page: Page): Locator {
  return page
    .getByRole('region', { name: 'Details' })
    .locator('dl > div')
    .filter({ has: page.locator('dt', { hasText: /^Assigned to$/ }) })
    .getByRole('listitem')
    .getByRole('paragraph');
}

/**
 * Chooses a text file with the Attach files button, as the file chooser does.
 *
 * @param page - The browser page.
 * @param name - The file's name.
 * @param text - What it says.
 */
async function chooseFile(page: Page, name: string, text: string): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Attach files' }).click();
  await (await chooser).setFiles([{ name, mimeType: 'text/plain', buffer: Buffer.from(text) }]);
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

test('workers assign people, readers subscribe, mentions show by name, and assignees go with their access', async ({
  page,
  browser,
  putBack,
}) => {
  // Four people sign in, and each looks at the task in turn.
  test.setTimeout(120_000);
  const suffix = randomUUID().slice(0, 8);
  const key = `U${suffix.slice(0, 6).toUpperCase()}`;
  const works = `Adiutor Tests People Works ${suffix}`;
  putBack(() => setProjects(false));
  putBack(() => removeProject(key));
  await setProjects(true);
  await storeProject({ key, name: `Adiutor Tests People ${suffix}` });
  await storeProjectMember(key, SUPPORT_STAFF.email);

  const worker = await clientOfNewCompany(browser, works);
  const colleague = await clientAt(browser, worker.companyId, `Colleague at ${works}`);
  const follower = await clientOfNewCompany(browser, `Adiutor Tests People Follows ${suffix}`);
  await storeProjectAccess(key, worker.companyId, 'work');
  await storeProjectAccess(key, follower.companyId, 'follow');
  const reference = await storeTask(key, { title: 'Write the launch post', priority: 'high' });
  const later = await storeTask(key, { title: 'Pick the launch date', priority: 'low' });

  // The Client who works on it assigns the staff member on the project and a colleague: both show
  // in the Details card, by name, and the activity says who assigned whom.
  await worker.page.goto(`/tasks/${reference}`);
  const workerDetails = worker.page.getByRole('region', { name: 'Details' });
  await expect(workerDetails).toContainText('Not assigned yet');
  await workerDetails.getByRole('button', { name: 'Change assignees' }).click();
  const assign = worker.page.getByRole('dialog', { name: 'Change who’s assigned' });
  await assign.getByRole('checkbox', { name: SUPPORT_STAFF.name, exact: true }).check();
  await assign.getByRole('checkbox', { name: colleague.name, exact: true }).check();
  await assign.getByRole('button', { name: 'Save assignees' }).click();
  await expect(assign).toBeHidden();
  await expect(toasts(worker.page)).toContainText('Assignees saved.');
  await expect(assigneesOf(worker.page)).toHaveText([colleague.name, SUPPORT_STAFF.name]);
  const workerActivity = worker.page.getByRole('region', { name: 'Activity' });
  await expect(workerActivity).toContainText(`You assigned ${SUPPORT_STAFF.name} to this task.`);
  await expect(workerActivity).toContainText(`You assigned ${colleague.name} to this task.`);

  // The colleague finds it in My tasks, from the dashboard's tile, with another task of theirs,
  // and sorts them from the Sort menu.
  await storeTaskAssignee(later, colleague.email);
  await colleague.page.goto('/dashboard');
  const tile = colleague.page.getByRole('main').getByRole('link', { name: /^My tasks/ });
  await expect(tile).toContainText('2 open tasks are assigned to you.');
  await tile.click();
  await expect(colleague.page).toHaveURL('/tasks');
  await expect(colleague.page).toHaveTitle(`My tasks · ${STAFF_NAME}`);
  await expect(navigation(colleague.page).getByRole('link', { name: 'My tasks' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const mine = colleague.page.getByRole('main').getByRole('table');
  const rows = mine.locator('tbody tr');
  await expect(rows).toHaveCount(2);
  const priority = mine.getByRole('columnheader', { name: 'Priority' });
  const sortMenu = colleague.page.getByRole('button', { name: /^Sort tasks/ });
  await sortMenu.click();
  await colleague.page.getByRole('menuitemradio', { name: 'Priority, highest first' }).click();
  await expect(colleague.page).toHaveURL('/tasks?sort=priority');
  await expect(priority).toHaveAttribute('aria-sort', 'descending');
  await expect(rows.first()).toContainText(reference);
  await sortMenu.click();
  await colleague.page.getByRole('menuitemradio', { name: 'Priority, lowest first' }).click();
  await expect(colleague.page).toHaveURL('/tasks?sort=priority&dir=asc');
  await expect(priority).toHaveAttribute('aria-sort', 'ascending');
  await expect(rows.first()).toContainText(later);
  await rows.getByRole('link', { name: 'Write the launch post' }).click();
  await expect(colleague.page).toHaveURL(`/tasks/${reference}`);

  // The Client of the company that follows it sees who's assigned, but has nothing that changes
  // other people: they subscribe and unsubscribe themselves.
  await follower.page.goto(`/tasks/${reference}`);
  const followerDetails = follower.page.getByRole('region', { name: 'Details' });
  await expect(assigneesOf(follower.page)).toHaveText([colleague.name, SUPPORT_STAFF.name]);
  await expect(followerDetails.getByRole('button', { name: 'Change assignees' })).toHaveCount(0);
  await expect(followerDetails.getByRole('button', { name: 'Change subscribers' })).toHaveCount(0);
  // Assigning subscribed both.
  await expect(
    followerDetails.getByRole('button', { name: 'Show the 2 subscribers' }),
  ).toBeVisible();
  await followerDetails.getByRole('button', { name: 'Subscribe', exact: true }).click();
  await expect(toasts(follower.page)).toContainText('You’re subscribed to this task.');
  await followerDetails.getByRole('button', { name: 'Show the 3 subscribers' }).click();
  const subscribers = follower.page.getByRole('dialog', { name: 'Subscribers' });
  await expect(subscribers).toContainText(follower.name);
  await follower.page.keyboard.press('Escape');
  await expect(subscribers).toBeHidden();
  await followerDetails.getByRole('button', { name: 'Unsubscribe' }).click();
  await expect(toasts(follower.page)).toContainText('You’re no longer subscribed to this task.');
  await expect(
    followerDetails.getByRole('button', { name: 'Show the 2 subscribers' }),
  ).toBeVisible();

  // The worker mentions them in a comment, picked from the list at "@": it shows by name to
  // everyone, and subscribes them again.
  const comment = await markdownEditor(worker.page, 'Your comment');
  await comment.click();
  await worker.page.keyboard.type('Can you check the photo, @client of adiutor tests people fol');
  const people = worker.page.getByRole('listbox', { name: 'People to mention' });
  await expect(people.getByRole('option')).toHaveText([follower.name]);
  await worker.page.keyboard.press('Enter');
  await expect(comment.locator('[data-mention]')).toHaveText(`@${follower.name}`);
  await worker.page.keyboard.type('thanks.');
  await worker.page.getByRole('button', { name: 'Add comment' }).click();
  await expect(toasts(worker.page)).toContainText('Comment added.');
  await expect(workerActivity).toContainText(`Can you check the photo, @${follower.name} thanks.`);
  await follower.page.reload();
  await expect(
    follower.page.getByRole('region', { name: 'Activity' }).locator('[data-mention]'),
  ).toHaveText(`@${follower.name}`);
  await expect(followerDetails.getByRole('button', { name: 'Unsubscribe' })).toBeVisible();

  // The staff see the people linked to their pages.
  await useOwnClientIp(page);
  await signIn(page, PLATFORM_ADMIN);
  await page.goto(`/tasks/${reference}`);
  await expect(
    page.getByRole('region', { name: 'Activity' }).getByRole('link', { name: `@${follower.name}` }),
  ).toHaveAttribute('href', `/admin/users/${follower.userId}`);
  await expect(assigneesOf(page).getByRole('link', { name: colleague.name })).toHaveAttribute(
    'href',
    `/admin/users/${colleague.userId}`,
  );

  // A staff Admin has the colleague's company follow the project instead: its people no longer
  // work on it, so the colleague is no longer assigned (the history still says they were), the
  // worker can't change who is, and the colleague has no My tasks.
  await page.goto(`/projects/${key}/settings`);
  await page.getByRole('combobox', { name: `Level of ${works}` }).click();
  await page.getByRole('option', { name: /^Follow/ }).click();
  await expect(toasts(page)).toContainText('The company follows the project now.');
  await worker.page.reload();
  await expect(assigneesOf(worker.page)).toHaveText([SUPPORT_STAFF.name]);
  await expect(workerDetails.getByRole('button', { name: 'Change assignees' })).toHaveCount(0);
  await expect(workerActivity).toContainText(`You assigned ${colleague.name} to this task.`);
  await colleague.page.goto('/tasks');
  await expect(colleague.page.getByText('No open tasks assigned to you')).toBeVisible();
  await expect(navigation(colleague.page).getByRole('link', { name: 'My tasks' })).toHaveCount(0);
});

test('workers break a task down and keep its checklist, and a company that follows it only reads them', async ({
  browser,
  putBack,
}) => {
  // Two people sign in, and the worker goes through every control of both sections.
  test.setTimeout(120_000);
  const suffix = randomUUID().slice(0, 8);
  const key = `S${suffix.slice(0, 6).toUpperCase()}`;
  putBack(() => setProjects(false));
  putBack(() => removeProject(key));
  await setProjects(true);
  await storeProject({ key, name: `Adiutor Tests Subtasks ${suffix}` });
  const parent = await storeTask(key, { title: 'Relaunch the website' });
  const existing = await storeTask(key, { title: 'Write the copy' });
  const brokenDown = await storeTask(key, { title: 'Redo the menu' });
  await storeSubtask(key, brokenDown, { title: 'Draw the icons' });
  const quick = `${key}-5`;
  const detailed = `${key}-6`;

  const worker = await clientOfNewCompany(browser, `Adiutor Tests Subtasks Works ${suffix}`);
  const follower = await clientOfNewCompany(browser, `Adiutor Tests Subtasks Follows ${suffix}`);
  await storeProjectAccess(key, worker.companyId, 'work');
  await storeProjectAccess(key, follower.companyId, 'follow');
  const { page } = worker;

  // A new task shows neither section. The Add menu opens the Subtasks section's form; a subtask
  // by its title alone: the field empties for the next one, and the history says so.
  await page.goto(`/tasks/${parent}`);
  const subtasks = page.getByRole('group', { name: 'Subtasks' });
  const checklist = page.getByRole('group', { name: 'Checklist' });
  const activity = page.getByRole('region', { name: 'Activity' });
  const addMenu = page.getByRole('button', { name: 'Add', exact: true });
  await expect(subtasks).toHaveCount(0);
  await expect(checklist).toHaveCount(0);
  await addMenu.click();
  await page.getByRole('menuitem', { name: 'Subtask', exact: true }).click();
  const title = subtasks.getByRole('textbox', { name: 'New subtask' });
  await expect(title).toBeFocused();
  await title.fill('Pick the photos');
  await title.press('Enter');
  await expect(toasts(page)).toContainText(`Subtask ${quick} created.`);
  await expect(subtasks.getByRole('link', { name: quick })).toHaveAttribute(
    'href',
    `/tasks/${quick}`,
  );
  await expect(title).toHaveValue('');
  await expect(activity).toContainText(`You added the subtask ${quick} “Pick the photos”.`);

  // One with every detail, from the new-task form: it names its parent, and goes back to it.
  await subtasks.getByRole('link', { name: 'Add with details' }).click();
  await expect(page).toHaveURL(`/projects/${key}/tasks/new?parent=${parent}`);
  await expect(page.getByRole('main')).toContainText(
    `It becomes a subtask of ${parent} “Relaunch the website” and gets the project’s next number.`,
  );
  await page.getByRole('textbox', { name: 'Title' }).fill('Choose the fonts');
  await page.getByRole('button', { name: 'Create task' }).click();
  await expect(page).toHaveURL(`/tasks/${detailed}`);
  await expect(
    page.getByRole('region', { name: 'Details' }).getByRole('link', { name: parent }),
  ).toHaveAttribute('href', `/tasks/${parent}`);
  // A subtask takes no subtasks of its own: its Add menu offers the checklist alone.
  await expect(subtasks).toHaveCount(0);
  await addMenu.click();
  await expect(page.getByRole('menuitem', { name: 'Checklist item' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Subtask', exact: true })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: /^Existing task/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByRole('link', { name: `Back to ${parent}` }).click();
  await expect(page).toHaveURL(`/tasks/${parent}`);

  // An existing task by its number: the refusals say why, inside the dialog.
  await addMenu.click();
  await page.getByRole('menuitem', { name: 'Existing task as a subtask…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add an existing task' });
  const number = dialog.getByRole('textbox', { name: 'Task number' });
  const add = dialog.getByRole('button', { name: 'Add as subtask' });
  await number.fill('3');
  await add.click();
  await expect(dialog).toContainText(
    `${brokenDown} has subtasks of its own, so it can’t be a subtask.`,
  );
  await number.fill(parent);
  await add.click();
  await expect(dialog).toContainText('A task can’t be its own subtask.');
  await number.fill('#2');
  await add.click();
  await expect(dialog).toBeHidden();
  await expect(toasts(page)).toContainText(`${existing} added as a subtask.`);
  await expect(subtasks.getByRole('listitem')).toHaveCount(3);
  await expect(subtasks.getByRole('button', { name: /^Subtasks/ })).toContainText('0 of 3 done');

  // Taking one off leaves it a task of its own; its history tells of both.
  await subtasks.getByRole('button', { name: `Actions for ${existing}` }).click();
  await page.getByRole('menuitem', { name: 'Remove from this task' }).click();
  await expect(toasts(page)).toContainText(`${existing} removed from the subtasks.`);
  await expect(subtasks.getByRole('listitem')).toHaveCount(2);
  await page.goto(`/tasks/${existing}`);
  await expect(activity).toContainText(
    `You made this task a subtask of ${parent} “Relaunch the website”.`,
  );
  await expect(activity).toContainText(
    `You removed this task from the subtasks of ${parent} “Relaunch the website”.`,
  );

  // The Tasks table names a subtask's parent beside its number.
  await page.goto(`/projects/${key}/tasks`);
  await expect(page.getByRole('row').filter({ hasText: 'Pick the photos' })).toContainText(
    `Subtask of ${parent}`,
  );

  // The checklist: opened from the Add menu, items added at the end, one ticked, one edited and
  // moved up, one removed.
  await page.goto(`/tasks/${parent}`);
  await expect(checklist).toHaveCount(0);
  await addMenu.click();
  await page.getByRole('menuitem', { name: 'Checklist item' }).click();
  const item = checklist.getByRole('textbox', { name: 'New item' });
  await expect(item).toBeFocused();
  await item.fill('Check the contrast');
  await item.press('Enter');
  await expect(checklist.getByRole('checkbox')).toHaveCount(1);
  await expect(item).toHaveValue('');
  await item.fill('Test on phones');
  await item.press('Enter');
  await expect(checklist.getByRole('checkbox')).toHaveCount(2);
  await expect(toasts(page)).toContainText('Item added.');

  const contrast = checklist.getByRole('checkbox', { name: 'Check the contrast' });
  await contrast.check();
  await expect(toasts(page)).toContainText('Item ticked.');
  await expect(checklist).toContainText('Ticked by you');
  await expect(checklist.getByRole('button', { name: /^Checklist/ })).toContainText('1 of 2 done');
  await page.reload();
  await expect(contrast).toBeChecked();

  await checklist.getByRole('button', { name: 'Actions for “Test on phones”' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit item' });
  await edit.getByRole('textbox', { name: 'Item' }).fill('Test on phones and tablets');
  await edit.getByRole('button', { name: 'Save item' }).click();
  await expect(toasts(page)).toContainText('Item saved.');
  await checklist.getByRole('button', { name: 'Actions for “Test on phones and tablets”' }).click();
  await page.getByRole('menuitem', { name: 'Move up' }).click();
  await expect(toasts(page)).toContainText('Item moved.');
  await expect(checklist.getByRole('listitem').first()).toContainText('Test on phones and tablets');

  await checklist.getByRole('button', { name: 'Actions for “Check the contrast”' }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Remove this item?' });
  await expect(confirm).toContainText('“Check the contrast” is taken off the checklist for good.');
  await confirm.getByRole('button', { name: 'Remove item' }).click();
  await expect(toasts(page)).toContainText('Item removed.');
  await expect(checklist.getByRole('checkbox')).toHaveCount(1);
  // None of it is in the history.
  await expect(activity).not.toContainText('Check the contrast');

  // The company that follows the project reads both sections, without their controls: no Add
  // menu, no "Add item" or "Add subtask", no line menus and no fields, only the headings fold.
  await follower.page.goto(`/tasks/${parent}`);
  const readChecklist = follower.page.getByRole('group', { name: 'Checklist' });
  await expect(
    readChecklist.getByRole('checkbox', { name: 'Test on phones and tablets' }),
  ).toBeDisabled();
  await expect(follower.page.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0);
  await expect(readChecklist.getByRole('button')).toHaveCount(1);
  await expect(readChecklist.getByRole('button', { name: /^Checklist/ })).toBeVisible();
  await expect(readChecklist.getByRole('textbox')).toHaveCount(0);
  const readSubtasks = follower.page.getByRole('group', { name: 'Subtasks' });
  await expect(readSubtasks.getByRole('link', { name: quick })).toBeVisible();
  await expect(readSubtasks.getByRole('button')).toHaveCount(1);
  await expect(readSubtasks.getByRole('button', { name: /^Subtasks/ })).toBeVisible();
  await expect(readSubtasks.getByRole('textbox')).toHaveCount(0);
  await expect(follower.page.getByRole('button', { name: /^Actions for/ })).toHaveCount(0);
  // They fold, and unfold again.
  const readHeading = readChecklist.getByRole('button', { name: /^Checklist/ });
  await readHeading.click();
  await expect(readHeading).toHaveAttribute('aria-expanded', 'false');
  await expect(readChecklist.getByRole('checkbox')).toHaveCount(0);
  await readHeading.click();
  await expect(readChecklist.getByRole('checkbox')).toHaveCount(1);
});

test('workers log and correct time against an estimate, and a company that follows it only reads it', async ({
  browser,
  putBack,
}) => {
  // Two people sign in, and the worker goes through every control of the time.
  test.setTimeout(120_000);
  const suffix = randomUUID().slice(0, 8);
  const key = `T${suffix.slice(0, 6).toUpperCase()}`;
  putBack(() => setProjects(false));
  putBack(() => removeProject(key));
  await setProjects(true);
  await storeProject({ key, name: `Adiutor Tests Time ${suffix}` });
  const reference = await storeTask(key, { title: 'Draw the banner' });

  const worker = await clientOfNewCompany(browser, `Adiutor Tests Time Works ${suffix}`);
  const follower = await clientOfNewCompany(browser, `Adiutor Tests Time Follows ${suffix}`);
  await storeProjectAccess(key, worker.companyId, 'work');
  await storeProjectAccess(key, follower.companyId, 'follow');
  const { page } = worker;
  const details = page.getByRole('region', { name: 'Details' });
  const activity = page.getByRole('region', { name: 'Activity' });
  const time = page.getByRole('group', { name: 'Time' });

  // Without an estimate or time, the task shows no section; Edit details sets the estimate.
  await page.goto(`/tasks/${reference}`);
  await expect(time).toHaveCount(0);
  await expect(details).toContainText('No estimate');
  await page.getByRole('button', { name: 'Edit details' }).click();
  const detailsDialog = page.getByRole('dialog', { name: 'Edit this task’s details' });
  await detailsDialog.getByRole('spinbutton', { name: 'Hours' }).fill('5');
  await detailsDialog.getByRole('button', { name: 'Save details' }).click();
  await expect(detailsDialog).toBeHidden();
  await expect(toasts(page)).toContainText('Details saved.');
  await expect(details).toContainText('5 h estimated');
  await expect(activity).toContainText('You set the estimate to 5 h.');

  // The Add menu logs the first time, which makes the section appear.
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Time…' }).click();
  const logDialog = page.getByRole('dialog', { name: 'Log time' });
  await logDialog.getByRole('spinbutton', { name: 'Hours' }).fill('1');
  await logDialog.getByRole('spinbutton', { name: 'Minutes' }).fill('30');
  await logDialog.getByRole('textbox', { name: 'What was done' }).fill('Drew the banner');
  await logDialog.getByRole('button', { name: 'Log time' }).click();
  await expect(logDialog).toBeHidden();
  await expect(toasts(page)).toContainText('Time logged.');
  await expect(time).toContainText('1 h 30 min of 5 h estimated');
  await expect(time).toContainText('Drew the banner');
  await expect(details).toContainText('1 h 30 min of 5 h estimated');
  await expect(activity).toContainText(/You logged 1 h 30 min worked on .+: “Drew the banner”\./);

  // A correction keeps the entry, marks it as changed and says so in the history.
  await time.getByRole('button', { name: /^Actions for 1 h 30 min by / }).click();
  await page.getByRole('menuitem', { name: 'Change…' }).click();
  const changeDialog = page.getByRole('dialog', { name: 'Change logged time' });
  await expect(changeDialog.getByRole('spinbutton', { name: 'Hours' })).toHaveValue('1');
  await changeDialog.getByRole('spinbutton', { name: 'Hours' }).fill('2');
  await changeDialog.getByRole('spinbutton', { name: 'Minutes' }).fill('0');
  await changeDialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(changeDialog).toBeHidden();
  await expect(toasts(page)).toContainText('Time changed.');
  await expect(time).toContainText('2 h of 5 h estimated');
  await expect(time.getByText('Changed', { exact: true })).toBeVisible();
  await expect(activity).toContainText(
    /You corrected your time to 2 h worked on .+: “Drew the banner”\./,
  );

  // More time, past the estimate, from the section's own button: the note says by how much.
  await time.getByRole('button', { name: 'Log time' }).click();
  await logDialog.getByRole('spinbutton', { name: 'Hours' }).fill('4');
  await logDialog.getByRole('textbox', { name: 'What was done' }).fill('Wrote the copy');
  await logDialog.getByRole('button', { name: 'Log time' }).click();
  await expect(logDialog).toBeHidden();
  await expect(time).toContainText('6 h of 5 h estimated, 1 h over');
  await expect(details).toContainText('6 h of 5 h estimated, 1 h over');

  // Removing an entry asks first, takes it off the total and says so in the history.
  await time.getByRole('button', { name: /^Actions for 4 h by / }).click();
  await page.getByRole('menuitem', { name: 'Remove…' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Remove logged time?' });
  await confirm.getByRole('button', { name: 'Remove time' }).click();
  await expect(confirm).toBeHidden();
  await expect(toasts(page)).toContainText('Time removed.');
  await expect(time).toContainText('2 h of 5 h estimated');
  await expect(time).not.toContainText('Wrote the copy');
  await expect(activity).toContainText(/You removed the 4 h you worked on .+: “Wrote the copy”\./);

  // The company that follows the project reads the section, the row and the history, without
  // a way to log or change time.
  await follower.page.goto(`/tasks/${reference}`);
  const readTime = follower.page.getByRole('group', { name: 'Time' });
  await expect(readTime).toContainText('2 h of 5 h estimated');
  await expect(readTime).toContainText('Drew the banner');
  await expect(follower.page.getByRole('region', { name: 'Details' })).toContainText(
    '2 h of 5 h estimated',
  );
  const readActivity = follower.page.getByRole('region', { name: 'Activity' });
  await expect(readActivity).toContainText('set the estimate to 5 h.');
  await expect(readActivity).toContainText('logged 1 h 30 min worked on');
  await expect(readActivity).toContainText('corrected their time to 2 h worked on');
  await expect(readActivity).toContainText('removed the 4 h they worked on');
  await expect(follower.page.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0);
  await expect(follower.page.getByRole('menuitem', { name: 'Time…' })).toHaveCount(0);
  await expect(readTime.getByRole('button', { name: 'Log time' })).toHaveCount(0);
  await expect(follower.page.getByRole('button', { name: /^Actions for/ })).toHaveCount(0);

  // The last entry goes, and the section with it; the estimate stays.
  await time.getByRole('button', { name: /^Actions for 2 h by / }).click();
  await page.getByRole('menuitem', { name: 'Remove…' }).click();
  await confirm.getByRole('button', { name: 'Remove time' }).click();
  await expect(confirm).toBeHidden();
  await expect(time).toHaveCount(0);
  await expect(details).toContainText('5 h estimated');
});

test('a project’s board: a worker moves cards with the Move menu and by dragging, a reader only reads', async ({
  page,
  browser,
  putBack,
}) => {
  const suffix = randomUUID().slice(0, 8);
  const key = `B${suffix.slice(0, 6).toUpperCase()}`;
  putBack(() => setProjects(false));
  putBack(() => removeProject(key));
  await setProjects(true);
  await storeProject({ key, name: `Adiutor Tests Board ${suffix}` });
  await storeProjectMember(key, SUPPORT_STAFF.email);
  const follower = await clientOfNewCompany(browser, `Adiutor Tests Board Follows ${suffix}`);
  await storeProjectAccess(key, follower.companyId, 'follow');
  const banner = await storeTask(key, { title: 'Draw the banner' });
  const copy = await storeTask(key, { title: 'Write the copy' });
  await storeTask(key, { title: 'Pick the colours', status: 'in_progress' });
  await storeTaskAssignee(banner, SUPPORT_STAFF.email);
  await storeTaskAssignee(copy, SUPPORT_STAFF.email);
  // Six done tasks: one more than the Done half of the Closed column shows.
  await repeatInOrder(6, async (index) => {
    await storeTask(key, { title: `Finished task ${index + 1}`, status: 'done' });
  });

  // The staff member on the project narrows the Tasks table to their own tasks, and the toggle
  // takes the filter to the board, which stays under the Tasks tab. Wide enough for the four
  // columns side by side, so every lane is on screen to drag to.
  await page.setViewportSize({ width: 1600, height: 1000 });
  await useOwnClientIp(page);
  await signIn(page, SUPPORT_STAFF);
  await page.goto(`/projects/${key}/tasks`);
  await page
    .getByRole('main')
    .getByRole('button', { name: /^Assignee/ })
    .click();
  await page.getByRole('menuitemradio', { name: 'Me', exact: true }).click();
  await expect(page).toHaveURL(`/projects/${key}/tasks?assignee=me`);
  await page
    .getByRole('navigation', { name: 'View tasks as' })
    .getByRole('link', { name: 'Board' })
    .click();
  await expect(page).toHaveURL(`/projects/${key}/board?assignee=me`);
  await expect(
    page.getByRole('navigation', { name: 'Project sections' }).getByRole('link', { name: 'Tasks' }),
  ).toHaveAttribute('aria-current', 'true');
  const todo = taskBoardLane(page, 'To do');
  await expect(todo.getByRole('link', { name: 'Draw the banner' })).toBeVisible();
  await expect(todo.getByRole('link', { name: 'Write the copy' })).toBeVisible();
  // Nobody is assigned to the colours, nor to the finished tasks.
  await expect(taskBoardLane(page, 'In progress')).toContainText('No tasks');
  await expect(taskBoardLane(page, 'Done')).toContainText('No tasks');

  // A card moves at once with its Move menu, and focus follows it.
  await todo.getByRole('button', { name: `Move ${banner}` }).click();
  await page.getByRole('menuitem', { name: 'In review' }).click();
  await expect(toasts(page)).toContainText(`${banner} moved to In review.`);
  const review = taskBoardLane(page, 'In review');
  await expect(review.getByRole('link', { name: 'Draw the banner' })).toBeVisible();
  await expect(review.getByRole('button', { name: `Move ${banner}` })).toBeFocused();

  // Another is dragged to Done, without a question first.
  const grip = todo
    .getByRole('listitem')
    .filter({ hasText: 'Write the copy' })
    .locator('[data-drag-handle]');
  // The grip comes once the drag and drop has loaded.
  await expect(grip).toBeVisible();
  await grip.dragTo(taskBoardLane(page, 'Done'));
  await expect(toasts(page)).toContainText(`${copy} moved to Done.`);
  await expect(
    taskBoardLane(page, 'Done').getByRole('link', { name: 'Write the copy' }),
  ).toBeVisible();
  await expect(todo).toContainText('No tasks');
  await page.goto(`/tasks/${copy}`);
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveText('Done');

  // Without the filter, Done shows its latest five of seven, and links to the table of them all.
  await page.goto(`/projects/${key}/board`);
  const done = taskBoardLane(page, 'Done');
  await expect(done.getByRole('listitem')).toHaveCount(5);
  await done.getByRole('link', { name: 'See all 7 tasks in Done' }).click();
  await expect(page).toHaveURL(`/projects/${key}/tasks?status=done`);
  await expect(page.getByRole('main').getByRole('row')).toHaveCount(8);

  // A Client at a company that follows the project reads the board, but moves nothing.
  await follower.page.goto(`/projects/${key}/board`);
  await expect(
    taskBoardLane(follower.page, 'In review').getByRole('link', { name: 'Draw the banner' }),
  ).toBeVisible();
  await expect(follower.page.getByRole('button', { name: /^Move / })).toHaveCount(0);
  await expect(follower.page.locator('[data-drag-handle]')).toHaveCount(0);
});

/**
 * The URL name `clientOfNewCompany` gives a company of this name.
 *
 * @param name - The company's name.
 * @returns Its slug.
 */
function slugOf(name: string): string {
  return name.toLowerCase().replaceAll(' ', '-');
}

test('workers link tasks and read both sides, a task of another project is refused, and a company that follows it only reads the links', async ({
  browser,
  putBack,
}) => {
  // Two people sign in, and the worker goes through the section's controls.
  test.setTimeout(120_000);
  const suffix = randomUUID().slice(0, 8);
  const key = `L${suffix.slice(0, 6).toUpperCase()}`;
  const elsewhere = `M${suffix.slice(0, 6).toUpperCase()}`;
  putBack(() => setProjects(false));
  putBack(() => removeProject(key));
  putBack(() => removeProject(elsewhere));
  await setProjects(true);
  await storeProject({ key, name: `Adiutor Tests Links ${suffix}` });
  await storeProject({ key: elsewhere, name: `Adiutor Tests Elsewhere ${suffix}` });
  const first = await storeTask(key, { title: 'Relaunch the website' });
  const second = await storeTask(key, { title: 'Write the copy' });
  const third = await storeTask(key, { title: 'Pick the fonts' });
  const stored = await storeTask(key, { title: 'Order the stickers' });
  const lonely = await storeTask(key, { title: 'Water the plants' });
  const other = await storeTask(elsewhere, { title: 'Plan the party' });
  // A link stored directly shows like one made in the app.
  await storeTaskLink(stored, 'related', third);

  const worker = await clientOfNewCompany(browser, `Adiutor Tests Links Works ${suffix}`);
  const follower = await clientOfNewCompany(browser, `Adiutor Tests Links Follows ${suffix}`);
  await storeProjectAccess(key, worker.companyId, 'work');
  await storeProjectAccess(elsewhere, worker.companyId, 'work');
  await storeProjectAccess(key, follower.companyId, 'follow');
  const { page } = worker;

  await page.goto(`/tasks/${first}`);
  const links = page.getByRole('group', { name: 'Linked tasks' });
  const activity = page.getByRole('region', { name: 'Activity' });
  // No section without links: the first comes from the Add menu.
  await expect(links).toHaveCount(0);

  // "This task blocks it", by the number alone.
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Linked task…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Link a task' });
  await dialog.getByRole('combobox', { name: 'Link', exact: true }).click();
  await page.getByRole('option', { name: 'This task blocks it' }).click();
  await dialog.getByRole('textbox', { name: 'Task number' }).fill(String(second.split('-')[1]));
  await dialog.getByRole('button', { name: 'Link task' }).click();
  await expect(dialog).toBeHidden();
  await expect(toasts(page)).toContainText(`${second} linked.`);
  const blocks = links.getByRole('list', { name: 'Blocks' });
  await expect(blocks.getByRole('link', { name: second })).toHaveAttribute(
    'href',
    `/tasks/${second}`,
  );
  await expect(blocks).toContainText('Write the copy');
  await expect(activity).toContainText(
    `You marked this task as blocking ${second} “Write the copy”.`,
  );

  // Related is the default, and "#3" works as a number; the section's own button opens the dialog.
  await links.getByRole('button', { name: 'Link task' }).click();
  await dialog.getByRole('textbox', { name: 'Task number' }).fill(`#${third.split('-')[1]}`);
  await dialog.getByRole('button', { name: 'Link task' }).click();
  await expect(dialog).toBeHidden();
  await expect(toasts(page)).toContainText(`${third} linked.`);
  const related = links.getByRole('list', { name: 'Related' });
  await expect(related).toContainText('Pick the fonts');
  await expect(activity).toContainText(`You linked this task to ${third} “Pick the fonts”.`);
  await expect(links.getByRole('heading', { level: 4 })).toHaveText(['Blocks', 'Related']);
  await expect(links.getByRole('button', { name: /^Linked tasks/ })).toContainText('2');

  // A task of another project is refused inside the dialog, and nothing is linked.
  await links.getByRole('button', { name: 'Link task' }).click();
  await dialog.getByRole('textbox', { name: 'Task number' }).fill(other);
  await dialog.getByRole('button', { name: 'Link task' }).click();
  await expect(dialog).toContainText(
    'Only a task of this project can be linked. Enter the number of one of its tasks.',
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(links.getByRole('listitem')).toHaveCount(2);

  // The other side: "Blocked by", with its own history, read by the follower by name.
  await follower.page.goto(`/tasks/${second}`);
  const readLinks = follower.page.getByRole('group', { name: 'Linked tasks' });
  await expect(readLinks.getByRole('list', { name: 'Blocked by' })).toContainText(first);
  await expect(follower.page.getByRole('region', { name: 'Activity' })).toContainText(
    `${worker.name} marked this task as blocked by ${first} “Relaunch the website”.`,
  );
  // Without the controls of someone who works on the project: only the fold, and no Add menu.
  await expect(readLinks.getByRole('button')).toHaveText([/^Linked tasks/]);
  await expect(follower.page.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0);
  await follower.page.goto(`/tasks/${stored}`);
  const storedLinks = follower.page.getByRole('group', { name: 'Linked tasks' });
  await expect(storedLinks.getByRole('list', { name: 'Related' })).toContainText('Pick the fonts');
  await expect(storedLinks.getByRole('button')).toHaveText([/^Linked tasks/]);
  // A task without links shows the follower no section.
  await follower.page.goto(`/tasks/${lonely}`);
  await expect(follower.page.getByRole('group', { name: 'Linked tasks' })).toHaveCount(0);

  // Removing a link from its line's menu takes the line away; focus moves to the section's
  // heading.
  await links.getByRole('button', { name: `Actions for ${third}` }).click();
  await page.getByRole('menuitem', { name: 'Remove link' }).click();
  await expect(toasts(page)).toContainText(`Link to ${third} removed.`);
  await expect(related).toHaveCount(0);
  await expect(links.getByRole('button', { name: /^Linked tasks/ })).toBeFocused();
  await expect(activity).toContainText(`You unlinked this task from ${third} “Pick the fonts”.`);
  await expect(links.getByRole('listitem')).toHaveCount(1);
});

test('a staff Admin turns a request into a task, then links and unlinks another from its page', async ({
  page,
  browser,
  putBack,
}) => {
  // Two people sign in, and the staff Admin goes through the request's Tasks card.
  test.setTimeout(120_000);
  const suffix = randomUUID().slice(0, 8);
  const key = `R${suffix.slice(0, 6).toUpperCase()}`;
  const name = `Adiutor Tests Turn ${suffix}`;
  putBack(() => setProjects(false));
  putBack(() => removeProject(key));
  await setProjects(true);
  await storeProject({ key, name });
  // The staff Admin works on the project once they're one of its staff members.
  await storeProjectMember(key, PLATFORM_ADMIN.email);
  const existing = await storeTask(key, { title: 'Order the stickers' });
  const company = await clientOfNewCompany(browser, `Adiutor Tests Turns ${suffix}`);
  await storeProjectAccess(key, company.companyId, 'follow');
  const title = `Broken checkout ${suffix}`;
  const number = await storeRequest({
    companySlug: slugOf(`Adiutor Tests Turns ${suffix}`),
    raisedBy: company.email,
    title,
    description: `The checkout button does nothing on phones ${suffix}.`,
    status: 'in_progress',
  });
  const reference = `AD-${number}`;
  // The stored task has the first number.
  const created = `${key}-2`;

  await useOwnClientIp(page);
  await signIn(page, PLATFORM_ADMIN);
  await page.goto(`/requests/${reference}`);
  const tasks = page.getByRole('region', { name: 'Tasks', exact: true });
  await expect(tasks).toContainText('No tasks linked yet.');

  // The menu lists the projects; the form starts with the request's words, and says so.
  await tasks.getByRole('button', { name: 'Turn into a task' }).click();
  const menu = page.getByRole('menu', { name: 'Turn into a task' });
  await expect(menu).toContainText('Choose a project');
  await page.getByRole('menuitem', { name }).click();
  await expect(page).toHaveURL(`/projects/${key}/tasks/new?request=${reference}`);
  await expect(page.getByRole('main')).toContainText(
    `It’s filled in from ${reference} “${title}”, which stays as it is, linked to the new task. Everyone who sees the project can read the task, so check what it says before you create it.`,
  );
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue(title);
  await expect(await markdownEditor(page, 'Description (optional)')).toContainText(
    `The checkout button does nothing on phones ${suffix}.`,
  );

  // Cancel goes back to the request, and nothing was created.
  await page.getByRole('link', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(`/requests/${reference}`);
  await expect(tasks).toContainText('No tasks linked yet.');

  await tasks.getByRole('button', { name: 'Turn into a task' }).click();
  await page.getByRole('menuitem', { name }).click();
  await page.getByRole('button', { name: 'Create task' }).click();
  await expect(page).toHaveURL(`/tasks/${created}`);
  const requests = page.getByRole('region', { name: 'Requests', exact: true });
  await expect(requests.getByRole('link', { name: reference })).toHaveAttribute(
    'href',
    `/requests/${reference}`,
  );
  await expect(requests).toContainText(title);

  // The request lists the task, its project and status, and its own status is as it was.
  await page.goto(`/requests/${reference}`);
  const linked = tasks.getByRole('list', { name: 'Linked tasks' });
  await expect(linked.getByRole('link', { name: created })).toHaveAttribute(
    'href',
    `/tasks/${created}`,
  );
  await expect(linked).toContainText(title);
  await expect(linked).toContainText(name);
  await expect(page.getByRole('combobox', { name: 'Status' })).toContainText('In progress');

  // Link another task by its number with its key, then unlink it, with a toast each time.
  await tasks.getByRole('button', { name: 'Link a task' }).click();
  const dialog = page.getByRole('dialog', { name: 'Link a task' });
  await dialog.getByRole('textbox', { name: 'Task number' }).fill(existing);
  await dialog.getByRole('button', { name: 'Link task' }).click();
  await expect(dialog).toBeHidden();
  await expect(toasts(page)).toContainText(`${existing} linked.`);
  await expect(linked.getByRole('listitem')).toHaveCount(2);
  await tasks.getByRole('button', { name: `Remove the link to ${existing}` }).click();
  await expect(toasts(page)).toContainText(`Link to ${existing} removed.`);
  await expect(linked.getByRole('listitem')).toHaveCount(1);
  // A request link leaves no entry in the task's history.
  await page.goto(`/tasks/${existing}`);
  await expect(page.getByRole('region', { name: 'Activity' })).not.toContainText(reference);
});

test('a link between a request and a task shows only to the readers of both', async ({
  browser,
  putBack,
}) => {
  // Three people sign in; no one changes anything.
  test.setTimeout(120_000);
  const suffix = randomUUID().slice(0, 8);
  const key = `V${suffix.slice(0, 6).toUpperCase()}`;
  putBack(() => setProjects(false));
  putBack(() => removeProject(key));
  await setProjects(true);
  await storeProject({ key, name: `Adiutor Tests Visible ${suffix}` });
  const task = await storeTask(key, { title: 'Fix the checkout' });
  const inside = await clientOfNewCompany(browser, `Adiutor Tests Inside ${suffix}`);
  const outside = await clientOfNewCompany(browser, `Adiutor Tests Outside Of It ${suffix}`);
  await storeProjectAccess(key, inside.companyId, 'follow');
  const insideNumber = await storeRequest({
    companySlug: slugOf(`Adiutor Tests Inside ${suffix}`),
    raisedBy: inside.email,
    title: `Checkout of the inside ${suffix}`,
  });
  const outsideNumber = await storeRequest({
    companySlug: slugOf(`Adiutor Tests Outside Of It ${suffix}`),
    raisedBy: outside.email,
    title: `Checkout of the outside ${suffix}`,
  });
  await storeTaskRequestLink(task, insideNumber);
  await storeTaskRequestLink(task, outsideNumber);

  // The company in the project sees the task on its request, and only its own request on the task.
  await inside.page.goto(`/requests/AD-${insideNumber}`);
  const tasks = inside.page.getByRole('region', { name: 'Tasks', exact: true });
  await expect(tasks.getByRole('link', { name: task })).toBeVisible();
  await expect(tasks.getByRole('button')).toHaveCount(0);
  await inside.page.goto(`/tasks/${task}`);
  const requests = inside.page.getByRole('region', { name: 'Requests', exact: true });
  await expect(requests).toContainText(`Checkout of the inside ${suffix}`);
  await expect(requests).not.toContainText(`Checkout of the outside ${suffix}`);
  await expect(requests).not.toContainText('Internal');
  await expect(requests.getByRole('button')).toHaveCount(0);

  // The other company, outside the project, sees no Tasks card on its request.
  await outside.page.goto(`/requests/AD-${outsideNumber}`);
  await expect(outside.page.getByRole('heading', { level: 1 })).toContainText(
    `Checkout of the outside ${suffix}`,
  );
  await expect(outside.page.getByRole('region', { name: 'Tasks', exact: true })).toHaveCount(0);
  await expect(outside.page.getByText(task)).toHaveCount(0);
});

test('files go with a task’s texts, every reader opens them, and workers and a comment’s author remove them', async ({
  browser,
  putBack,
}) => {
  const suffix = randomUUID().slice(0, 8);
  const key = `F${suffix.slice(0, 6).toUpperCase()}`;
  const reference = `${key}-1`;
  putBack(() => setProjects(false));
  putBack(() => removeProject(key));
  await setProjects(true);
  await storeProject({ key, name: `Adiutor Tests Task Files ${suffix}` });

  const worker = await clientOfNewCompany(browser, `Adiutor Tests Files Works ${suffix}`);
  const follower = await clientOfNewCompany(browser, `Adiutor Tests Files Follows ${suffix}`);
  const outsider = await clientOfNewCompany(browser, `Adiutor Tests Files Outside ${suffix}`);
  await storeProjectAccess(key, worker.companyId, 'work');
  await storeProjectAccess(key, follower.companyId, 'follow');

  // The Client who works on it creates the task with a file on its description.
  await worker.page.goto(`/projects/${key}/tasks/new`);
  await worker.page.getByRole('textbox', { name: 'Title' }).fill('Swap the logo');
  await typeInto(worker.page, 'Description (optional)', 'The new logo is attached.');
  await chooseFile(worker.page, 'logo.txt', 'the new logo');
  await expect(worker.page.getByRole('list', { name: '1 file to send' })).toBeVisible();
  await worker.page.getByRole('button', { name: 'Create task' }).click();
  await expect(worker.page).toHaveURL(`/tasks/${reference}`);
  const logo = worker.page
    .getByRole('region', { name: 'Description' })
    .getByRole('link', { name: 'Download logo.txt, 12 bytes' });
  await expect(logo).toBeVisible();
  const logoHref = (await logo.getAttribute('href')) ?? '';

  // The Client of the company that follows it comments with a file of their own.
  await follower.page.goto(`/tasks/${reference}`);
  await typeInto(follower.page, 'Your comment', 'The old one, to compare.');
  await chooseFile(follower.page, 'old logo.txt', 'the old logo');
  await expect(follower.page.getByRole('list', { name: '1 file to send' })).toBeVisible();
  await follower.page.getByRole('button', { name: 'Add comment' }).click();
  await expect(toasts(follower.page)).toContainText('Comment added.');
  const activity = follower.page.getByRole('region', { name: 'Activity' });
  const oldLogo = activity.getByRole('link', { name: 'Download old logo.txt, 12 bytes' });
  await expect(oldLogo).toBeVisible();
  const oldLogoHref = (await oldLogo.getAttribute('href')) ?? '';

  // The follower downloads the description's file, under its name.
  const download = follower.page.waitForEvent('download');
  await follower.page
    .getByRole('region', { name: 'Description' })
    .getByRole('link', { name: 'Download logo.txt, 12 bytes' })
    .click();
  expect((await download).suggestedFilename()).toBe('logo.txt');
  const served = await follower.page.request.get(logoHref);
  expect(served.status()).toBe(200);
  expect(await served.text()).toBe('the new logo');

  // The page loads afresh first: the toast about the comment is a layer, and would take the
  // viewer's Escape.
  await follower.page.reload();
  // The Files card lists both: the description's first, then the comment's, linking to each.
  const card = follower.page.getByRole('region', { name: 'Files (2)' });
  const rows = card.getByRole('list', { name: 'Files on this task' }).getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('logo.txt');
  await expect(card.getByRole('link', { name: 'Description' })).toHaveAttribute(
    'href',
    `/tasks/${reference}#task-description`,
  );
  // Opened from its row, the viewer gives focus back to that row.
  const row = card.getByRole('button', { name: /^Open old logo\.txt/ });
  await row.click();
  await expect(follower.page.getByRole('dialog', { name: 'old logo.txt' })).toContainText('2 of 2');
  await follower.page.keyboard.press('Escape');
  await expect(follower.page.getByRole('dialog')).toHaveCount(0);
  await expect(row).toBeFocused();
  // The comment is on the page: the link brings it into view and focuses it.
  await card.getByRole('link', { name: /^Your comment, / }).click();
  await expect(follower.page.locator('li[id^="comment-"]:focus')).toContainText(
    'The old one, to compare.',
  );

  // Someone at a company without access gets neither file, even by its address.
  expect((await outsider.page.request.get(logoHref)).status()).toBe(404);
  expect((await outsider.page.request.get(oldLogoHref)).status()).toBe(404);

  // The follower removes their own comment's file, never the description's.
  await expect(follower.page.getByRole('button', { name: 'Remove logo.txt' })).toHaveCount(0);
  await activity.getByRole('button', { name: 'Remove old logo.txt' }).click();
  await follower.page
    .getByRole('alertdialog', { name: 'Remove old logo.txt?' })
    .getByRole('button', { name: 'Remove file' })
    .click();
  await expect(toasts(follower.page)).toContainText('old logo.txt removed.');
  await expect(activity.getByText(`Removed by ${follower.name}`)).toBeVisible();
  await expect(activity.getByRole('heading', { name: 'Activity' })).toBeFocused();
  await expect(follower.page.getByRole('region', { name: 'Files (1)' })).toBeVisible();
  expect((await follower.page.request.get(oldLogoHref)).status()).toBe(404);

  // The worker removes the description's file, which leaves the task without files.
  await worker.page.reload();
  await worker.page
    .getByRole('region', { name: 'Description' })
    .getByRole('button', { name: 'Remove logo.txt' })
    .click();
  await worker.page
    .getByRole('alertdialog', { name: 'Remove logo.txt?' })
    .getByRole('button', { name: 'Remove file' })
    .click();
  await expect(toasts(worker.page)).toContainText('logo.txt removed.');
  await expect(
    worker.page.getByRole('region', { name: 'Description' }).getByText(`Removed by ${worker.name}`),
  ).toBeVisible();
  await expect(worker.page.getByRole('region', { name: /^Files/ })).toHaveCount(0);
  expect((await worker.page.request.get(logoHref)).status()).toBe(404);
});

test('a staff Admin keeps a project’s milestones and labels, a task gets them from its page, the list filters by them, and a closed milestone stays on its task', async ({
  page,
  putBack,
}) => {
  const suffix = randomUUID().slice(0, 8);
  const key = `M${suffix.slice(0, 6).toUpperCase()}`;
  putBack(() => setProjects(false));
  putBack(() => removeProject(key));
  await setProjects(true);
  await storeProject({ key, name: `Adiutor Tests Milestones ${suffix}` });
  await storeProjectMember(key, PLATFORM_ADMIN.email);
  const tagged = await storeTask(key, { title: 'Replace the hero image' });
  await storeTask(key, { title: 'Check the contact form' });
  await signIn(page, PLATFORM_ADMIN);

  // The Settings tab starts without either: each card adds its own.
  await page.goto(`/projects/${key}/settings`);
  const milestones = page.getByRole('region', { name: 'Milestones' });
  const labels = page.getByRole('region', { name: 'Labels' });
  await expect(milestones).toContainText('No milestones yet');
  await expect(labels).toContainText('No labels yet');
  await milestones.getByRole('button', { name: 'Add milestone' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Launch');
  await dialog.getByRole('textbox', { name: 'Description' }).fill('The website goes live.');
  await dialog.getByLabel('Due date').fill('2030-03-01');
  await dialog.getByRole('button', { name: 'Add milestone' }).click();
  await expect(dialog).toBeHidden();
  await expect(toasts(page)).toContainText('Milestone added.');
  const milestoneRow = milestones.getByRole('listitem').filter({ hasText: 'Launch' });
  await expect(milestoneRow).toContainText('Open');
  await expect(milestoneRow).toContainText('The website goes live.');
  await inOrder(['Design', 'Copy'], async (name) => {
    await labels.getByRole('button', { name: 'Add label' }).click();
    await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
    await dialog.getByRole('button', { name: 'Add label' }).click();
    await expect(dialog).toBeHidden();
    await expect(labels.getByRole('listitem').filter({ hasText: name })).toBeVisible();
  });

  // A task gets the milestone and a label through the Add menu; the Details card and the
  // activity show both.
  await page.goto(`/tasks/${tagged}`);
  const details = page.getByRole('region', { name: 'Details' });
  const activity = page.getByRole('region', { name: 'Activity' });
  const addMenu = page.getByRole('button', { name: 'Add', exact: true });
  await addMenu.click();
  await page.getByRole('menuitem', { name: 'Milestone…' }).click();
  await page.getByRole('combobox', { name: 'Milestone' }).click();
  await page.getByRole('option', { name: 'Launch' }).click();
  await page.getByRole('button', { name: 'Save milestone' }).click();
  await expect(toasts(page)).toContainText('Milestone saved.');
  await expect(details).toContainText('Launch');
  await expect(activity).toContainText('You put this task in the milestone “Launch”.');
  await addMenu.click();
  await page.getByRole('menuitem', { name: 'Labels…' }).click();
  const labelsDialog = page.getByRole('dialog', { name: 'Labels' });
  await labelsDialog.getByRole('combobox', { name: 'Labels' }).click();
  await page.getByRole('option', { name: 'Design' }).click();
  await page.keyboard.press('Escape');
  await labelsDialog.getByRole('button', { name: 'Save labels' }).click();
  await expect(toasts(page)).toContainText('Labels saved.');
  await expect(details).toContainText('Design');
  await expect(activity).toContainText('You added the label Design.');

  // The Tasks list finds it by the milestone and by the label, and "No milestone" leaves it out.
  await page.goto(`/projects/${key}/tasks`);
  const list = page.getByRole('table');
  await page.getByRole('button', { name: /^Milestone/ }).click();
  await page.getByRole('menuitemradio', { name: 'Launch' }).click();
  await expect(page).toHaveURL(/milestone=/);
  await expect(list).toContainText('Replace the hero image');
  await expect(list).not.toContainText('Check the contact form');
  await page.getByRole('button', { name: /^Milestone/ }).click();
  await page.getByRole('menuitemradio', { name: 'No milestone' }).click();
  await expect(list).toContainText('Check the contact form');
  await expect(list).not.toContainText('Replace the hero image');
  await page.goto(`/projects/${key}/tasks`);
  await page.getByRole('button', { name: /^Labels/ }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Design' }).click();
  await expect(page).toHaveURL(/labels=design/);
  await expect(list).toContainText('Replace the hero image');
  await expect(list).not.toContainText('Check the contact form');

  // Closing the milestone asks first, and the task keeps it, marked closed.
  await page.goto(`/projects/${key}/settings`);
  await milestoneRow.getByRole('button', { name: 'Close Launch' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Close milestone' }).click();
  await expect(toasts(page)).toContainText('“Launch” closed.');
  await expect(milestoneRow).toContainText('Closed');
  await page.goto(`/tasks/${tagged}`);
  await expect(details).toContainText('Launch');
  await expect(details).toContainText('Closed');
});
