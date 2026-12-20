/**
 * @file The pictures in the guide's "Projects" section (`sites/docs`): the docs seed's project
 * "Website relaunch" (`WEB`, `scripts/seed-projects.ts`) as Alex Admin, a staff Admin and one of
 * its staff members, sees it, and My tasks as Sam Support sees it. Each picture is a crop of the
 * part a page explains, at twice the screen's pixels, in light and dark, written to
 * `sites/docs/src/assets/screens/projects/<name>-<mode>.png` (`shots.ts`).
 *
 * Nothing here changes the seeded data: dialogs and menus are opened, never sent.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { DOCS_SEED_NAMES, SEED_PASSWORD, seedAddress } from '../../scripts/seed-names';
import { storageStateFor } from '../support/helpers';
import { expect, test } from '../support/test';
import { GUIDE_SCREENS_DIR } from './settings';
import {
  ALEX,
  card,
  CONTENT,
  DIALOG,
  newWindow,
  openRequest,
  shotOf,
  take,
  WIDE,
  write,
} from './shots';

/** The section, and the folder its pictures go in. */
const SECTION = 'projects';

/** The project every picture shows. */
const PROJECT = '/projects/WEB';

/** The task with everything on it: a checklist, subtasks, links, time, a file and comments. */
const TASK = '/tasks/WEB-5';

/** The seeded request that task is linked to. */
const LINKED_REQUEST = 'Update the opening hours on the website';

/** Each test takes many pictures, opening a page for each: more than the 30-second default. */
test.describe.configure({ timeout: 240_000 });

test.beforeAll(async () => {
  await mkdir(path.join(GUIDE_SCREENS_DIR, SECTION), { recursive: true });
});

/**
 * The page's content column.
 *
 * @param page - The page.
 * @returns The column.
 */
const content = (page: Page): Locator[] => [page.locator('#main')];

/**
 * The open dialog.
 *
 * @param page - The page.
 * @returns The dialog.
 */
const dialog = (page: Page): Locator[] => [page.getByRole('dialog')];

/**
 * Opens a page at its address.
 *
 * @param address - The page's path.
 * @returns What opens it.
 */
function at(address: string): (page: Page) => Promise<void> {
  return async (page) => {
    await page.goto(address);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  };
}

/**
 * Opens the task with everything on it, and an entry of its Add menu.
 *
 * @param entry - The entry's name, e.g. `Time…`.
 * @returns What opens the dialog the entry opens.
 */
function fromAddMenu(entry: string): (page: Page) => Promise<void> {
  return async (page) => {
    await at(TASK)(page);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('menuitem', { name: entry }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  };
}

test('a project, as a staff Admin sees it', async ({ browser }) => {
  const page = await newWindow(browser, await storageStateFor(browser, ALEX));
  await take(page, SECTION, [
    shotOf('projects-list', at('/projects'), content, CONTENT),
    shotOf('overview', at(PROJECT), content, CONTENT),
    shotOf('workload', at(PROJECT), (shown) => [card(shown, 'Workload')]),
    shotOf(
      'new-project',
      async (shown) => {
        await at('/projects/new')(shown);
        await shown.getByRole('textbox', { name: 'Name' }).fill('Website relaunch');
        await shown.getByRole('textbox', { name: 'Key' }).fill('WEB');
        await write(
          shown,
          'Description (optional)',
          'The new website, from its texts to its launch.',
        );
      },
      content,
      CONTENT,
    ),
    shotOf('people-and-companies', at(`${PROJECT}/settings`), (shown) => [
      card(shown, 'Staff members'),
      card(shown, 'Companies'),
    ]),
    shotOf(
      'give-access',
      async (shown) => {
        await at(`${PROJECT}/settings`)(shown);
        await shown.getByRole('button', { name: 'Give access' }).click();
        await expect(shown.getByRole('dialog')).toBeVisible();
      },
      dialog,
      DIALOG,
    ),
    shotOf('milestones-and-labels', at(`${PROJECT}/settings`), (shown) => [
      card(shown, 'Milestones'),
      card(shown, 'Labels'),
    ]),
  ]);
  await page.context().close();
});

test("a project's tasks, as a staff Admin sees them", async ({ browser }) => {
  const page = await newWindow(browser, await storageStateFor(browser, ALEX));
  await take(page, SECTION, [
    shotOf('task-list', at(`${PROJECT}/tasks`), content, CONTENT),
    shotOf('task-board', at(`${PROJECT}/board`), content, { ...CONTENT, width: WIDE }),
    shotOf(
      'new-task',
      async (shown) => {
        await at(`${PROJECT}/tasks/new`)(shown);
        await shown.getByRole('textbox', { name: 'Title' }).fill('Add a search box to every page');
        await write(
          shown,
          'Description (optional)',
          'Visitors find a page by what it says, not only by its name.',
        );
      },
      content,
      CONTENT,
    ),
    shotOf('task-page', at(TASK), content, { ...CONTENT, maxHeight: 1500 }),
    shotOf(
      'task-add-menu',
      async (shown) => {
        await at('/tasks/WEB-10')(shown);
        await shown.getByRole('button', { name: 'Add', exact: true }).click();
        await expect(shown.getByRole('menu')).toBeVisible();
      },
      // By its text: an open menu hides the rest of the page from lookups by role.
      (shown) => [shown.locator('button', { hasText: 'Edit details' }), shown.getByRole('menu')],
      { keepFocus: true },
    ),
    shotOf('task-details', at(TASK), (shown) => [card(shown, 'Details')]),
    shotOf('task-activity', at(TASK), (shown) => [card(shown, 'Activity')], { maxHeight: 1100 }),
    shotOf(
      'link-task',
      async (shown) => {
        await fromAddMenu('Linked task…')(shown);
        await shown.getByRole('textbox', { name: 'Task number' }).fill('WEB-11');
      },
      dialog,
      DIALOG,
    ),
    shotOf(
      'log-time',
      async (shown) => {
        await fromAddMenu('Time…')(shown);
        await shown.getByRole('spinbutton', { name: 'Hours' }).fill('1');
        await shown.getByRole('spinbutton', { name: 'Minutes' }).fill('30');
        await shown
          .getByRole('textbox', { name: 'What was done' })
          .fill('Tried the home page on two phones');
      },
      dialog,
      DIALOG,
    ),
    shotOf(
      'request-tasks',
      async (shown) => {
        await shown.goto('/requests');
        await openRequest(shown, LINKED_REQUEST);
        await card(shown, 'Tasks').getByRole('button', { name: 'Turn into a task' }).click();
        await expect(shown.getByRole('menu')).toBeVisible();
      },
      (shown) => [shown.locator('#tasks'), shown.getByRole('menu')],
      { keepFocus: true },
    ),
  ]);
  await page.context().close();
});

test('My tasks, as a staff member sees it', async ({ browser }) => {
  const sam = { email: seedAddress(DOCS_SEED_NAMES, 'support'), password: SEED_PASSWORD };
  const page = await newWindow(browser, await storageStateFor(browser, sam));
  await take(page, SECTION, [shotOf('my-tasks', at('/tasks'), content, CONTENT)]);
  await page.context().close();
});
