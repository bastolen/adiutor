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
 * - A project's board: a staff member on the project narrows the Tasks table
 *   to their own tasks and takes the filter to the board with the toggle,
 *   under the same Tasks tab; they move a card with its Move menu (focus
 *   following it) and another by dragging it; a lane links to the table of
 *   all its tasks; and a Client at a company that follows the project reads
 *   the board without a Move menu or a grip.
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
  storeTask,
  storeTaskAssignee,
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
import { repeatInOrder } from './support/sequence';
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
