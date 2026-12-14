/**
 * @file The pictures in the guide's "Working requests" section (`sites/docs`): the staff's
 * screens, as the docs seed's Alex Admin (a staff Admin, with an authenticator app) sees them.
 * Each picture is a crop of the part a page explains, at twice the screen's pixels, in light and
 * dark, written to `sites/docs/src/assets/screens/staff/<name>-<mode>.png` (`shots.ts`).
 *
 * Nothing here changes the seeded data; the pictures that do (a solution sent, signing in as a
 * user) are in `staff.changes.spec.ts`, which runs after every other spec.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { DOCS_SEED_NAMES } from '../../scripts/seed-names';
import { storageStateFor } from '../support/helpers';
import { expect, test } from '../support/test';
import { GUIDE_SCREENS_DIR } from './settings';
import {
  ALEX,
  ALPHA,
  card,
  CONTENT,
  DIALOG,
  newWindow,
  openRequest,
  openUserPage,
  shotOf,
  take,
  WIDE,
  write,
} from './shots';

/** The section, and the folder its pictures go in. */
const SECTION = 'staff';

/** The seeded request most pictures show: in progress, with an internal note and its files. */
const CHECKOUT_REQUEST = 'Checkout shows an error after paying';

/** The seeded request that's still open and repeats the checkout request: the merge dialog's. */
const DUPLICATE_REQUEST = 'Orders fail on the confirmation page';

/** The seeded request with logged time on it: Sam's and Morgan's, one entry that doesn't count. */
const INTRANET_REQUEST = 'Move the intranet to the new server';

/**
 * Opens the request with logged time on it, from the staff's list.
 *
 * @param page - The page, signed in as Alex.
 */
async function openIntranetRequest(page: Page): Promise<void> {
  await page.goto('/requests');
  await openRequest(page, INTRANET_REQUEST);
}

/** Each test takes many pictures, opening a page for each: more than the 30-second default. */
test.describe.configure({ timeout: 240_000 });

test.beforeAll(async () => {
  await mkdir(path.join(GUIDE_SCREENS_DIR, SECTION), { recursive: true });
});

/**
 * Opens the request most pictures show, from the staff's list.
 *
 * @param page - The page, signed in as Alex.
 */
async function openCheckoutRequest(page: Page): Promise<void> {
  await page.goto('/requests');
  await openRequest(page, CHECKOUT_REQUEST);
}

/**
 * Opens a request and one of its dialogs, from the button that opens it.
 *
 * @param button - The button's name.
 * @returns What opens the page in that state.
 */
function withDialog(button: string): (page: Page) => Promise<void> {
  return async (page) => {
    await openCheckoutRequest(page);
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  };
}

/**
 * The writing area under the conversation: its tabs and the form that's showing.
 *
 * @param page - The page.
 * @param button - A button of the form that's showing.
 * @returns The tabs and the form.
 */
function writing(page: Page, button: string): Locator[] {
  return [
    card(page, 'Conversation').getByRole('tablist'),
    page.locator('form').filter({ has: page.getByRole('button', { name: button }) }),
  ];
}

/**
 * The page's content column.
 *
 * @param page - The page.
 * @returns The column.
 */
const content = (page: Page): Locator[] => [page.locator('#main')];

test("the staff's screens, as a staff Admin sees them", async ({ browser }) => {
  const page = await newWindow(browser, await storageStateFor(browser, ALEX));
  await take(page, SECTION, [
    shotOf(
      'staff-list',
      async (current) => {
        await current.goto('/requests');
        await expect(current.getByRole('link', { name: CHECKOUT_REQUEST })).toBeVisible();
      },
      content,
      { ...CONTENT, width: WIDE, maxHeight: 760 },
    ),
    shotOf(
      'staff-search',
      async (current) => {
        // A word only the seeded internal note has, which a company's search never finds.
        await current.goto('/requests?q=template');
        await expect(current.getByText(/^In an internal note by/).first()).toBeVisible();
      },
      content,
      { ...CONTENT, width: WIDE, maxHeight: 760 },
    ),
    shotOf(
      'staff-board',
      async (current) => {
        await current.goto('/requests/board');
        await expect(current.getByRole('group', { name: 'Lanes' })).toBeVisible();
      },
      (current) => [current.getByRole('group', { name: 'Lanes' })],
      { width: WIDE, margin: 0, maxHeight: 600 },
    ),
    shotOf(
      'reports',
      async (current) => {
        await current.goto('/admin/reports');
        await expect(current.getByRole('table', { name: 'Deadlines by month' })).toBeVisible();
        await expect(
          current.getByRole('application', { name: /^Resolution deadlines met and missed/ }),
        ).toBeVisible();
      },
      (current) => [current.getByRole('region', { name: 'Deadlines met and missed' })],
      { maxHeight: 1200 },
    ),
    shotOf(
      'reports-requests',
      async (current) => {
        await current.goto('/admin/reports/requests');
        await expect(current.getByRole('table', { name: 'Requests by month' })).toBeVisible();
      },
      (current) => [card(current, 'By month'), card(current, 'Totals')],
      { maxHeight: 2000 },
    ),
    shotOf(
      'reports-hours',
      async (current) => {
        await current.goto('/admin/reports/hours');
        await expect(card(current, 'Reserved hours left')).toContainText('Adiutor Alpha');
        await expect(
          current.getByRole('application', { name: /^The reserved hours each company/ }),
        ).toBeVisible();
      },
      (current) => [
        card(current, 'By month'),
        card(current, 'By company'),
        card(current, 'Reserved hours left'),
      ],
      { maxHeight: 2000 },
    ),
    shotOf(
      'reports-ratings',
      async (current) => {
        await current.goto('/admin/reports/requests');
        await expect(card(current, 'Ratings')).toBeVisible();
        await expect(card(current, 'Ratings').getByRole('application').first()).toBeVisible();
      },
      (current) => [card(current, 'Ratings')],
      // Down to the averages by type: the latest ratings under them would be cut off midway.
      { maxHeight: 1232 },
    ),
    shotOf('request-tags-fields', openCheckoutRequest, (current) => [
      card(current, 'Details'),
      card(current, 'Fields'),
    ]),
    shotOf('related-requests', openCheckoutRequest, (current) => [
      card(current, 'Related requests'),
    ]),
    shotOf(
      // The duplicate that isn't merged yet, with the checkout request's number filled in.
      'merge-request',
      async (current) => {
        await openCheckoutRequest(current);
        const number = /\/requests\/AD-(\d+)/.exec(current.url())?.[1];
        expect(number).toBeDefined();
        await current.goto('/requests');
        await openRequest(current, DUPLICATE_REQUEST);
        await current.getByRole('button', { name: 'Merge into another request…' }).click();
        const dialog = current.getByRole('dialog', { name: 'Merge into another request' });
        await dialog
          .getByRole('textbox', { name: 'Number of the request it repeats' })
          .fill(`AD-${number ?? ''}`);
      },
      (current) => [current.getByRole('dialog')],
      DIALOG,
    ),
    shotOf('reply-buttons', openCheckoutRequest, (current) => writing(current, 'Send reply')),
    shotOf(
      'note-form',
      async (current) => {
        await openCheckoutRequest(current);
        await current.getByRole('tab', { name: 'Internal note' }).click();
        await expect(current.getByRole('button', { name: 'Add note' })).toBeVisible();
      },
      (current) => writing(current, 'Add note'),
    ),
    shotOf('note', openCheckoutRequest, (current) => [
      card(current, 'Conversation')
        .getByRole('listitem')
        .filter({ hasText: 'Logs from the payment provider' }),
    ]),
    shotOf('time', openIntranetRequest, (current) => [card(current, 'Time')]),
    shotOf(
      'time-changes',
      async (current) => {
        await openIntranetRequest(current);
        await card(current, 'Time').getByRole('button', { name: 'Changed' }).click();
        await expect(current.getByRole('dialog', { name: 'Changes to this time' })).toBeVisible();
      },
      (current) => [current.getByRole('dialog')],
      DIALOG,
    ),
    shotOf(
      'log-time',
      async (current) => {
        await openIntranetRequest(current);
        await card(current, 'Time').getByRole('button', { name: 'Log time' }).click();
        const dialog = current.getByRole('dialog', { name: 'Log time' });
        const worked = dialog.getByRole('group', { name: 'Time worked' });
        await worked.getByRole('spinbutton', { name: 'Minutes' }).fill('40');
        await dialog
          .getByRole('textbox', { name: 'What was done' })
          .fill('Set up the redirects from the old addresses.');
      },
      (current) => [current.getByRole('dialog')],
      DIALOG,
    ),
    shotOf(
      'hours',
      async (current) => {
        await current.goto(`${ALPHA}/hours`);
        await expect(card(current, 'Bundles')).toContainText('ORD-0042');
      },
      (current) => [card(current, 'Reserved hours'), card(current, 'Bundles')],
    ),
    shotOf(
      'hours-months',
      async (current) => {
        await current.goto(`${ALPHA}/hours`);
        await expect(card(current, 'By month').getByRole('application')).toBeVisible();
      },
      (current) => [card(current, 'By month')],
    ),
    shotOf(
      'add-bundle',
      async (current) => {
        await current.goto(`${ALPHA}/hours`);
        await card(current, 'Bundles').getByRole('button', { name: 'Add bundle' }).click();
        const dialog = current.getByRole('dialog', { name: 'Add a bundle of reserved hours' });
        await dialog.getByRole('spinbutton', { name: 'Hours' }).fill('20');
        await dialog.getByRole('textbox', { name: 'Reference' }).fill('ORD-0051');
        await expect(dialog).toContainText('With this, ');
      },
      (current) => [current.getByRole('dialog')],
      { ...DIALOG, height: 1100 },
    ),
    shotOf(
      'edit-details',
      withDialog('Edit details'),
      (current) => [current.getByRole('dialog')],
      DIALOG,
    ),
    shotOf(
      'change-assignees',
      withDialog('Change assignees'),
      (current) => [current.getByRole('dialog')],
      DIALOG,
    ),
    shotOf(
      'change-subscribers',
      withDialog('Change subscribers'),
      (current) => [current.getByRole('dialog')],
      DIALOG,
    ),
    shotOf(
      'internal-request',
      async (current) => {
        await current.goto('/requests/new?company=_internal');
        await expect(current.getByText('Only the staff see an internal request.')).toBeVisible();
        await current
          .getByRole('textbox', { name: 'Title' })
          .fill('Renew the certificate of the status page');
      },
      (current) => [
        current
          .locator('form')
          .filter({ has: current.getByRole('button', { name: 'Raise request' }) }),
      ],
    ),
    shotOf(
      'companies-list',
      async (current) => {
        await current.goto('/admin/companies');
        await expect(
          current.getByRole('link', { name: DOCS_SEED_NAMES.companies.alpha.name }),
        ).toBeVisible();
      },
      content,
      { ...CONTENT, maxHeight: 700 },
    ),
    shotOf(
      'add-company',
      async (current) => {
        await current.goto('/admin/companies/new');
        await expect(current.getByRole('textbox', { name: 'Company name' })).toBeVisible();
      },
      content,
      CONTENT,
    ),
    shotOf(
      'company-settings',
      async (current) => {
        await current.goto(`${ALPHA}/settings`);
        await expect(card(current, 'Danger zone')).toBeVisible();
      },
      (current) => [card(current, 'Details'), card(current, 'Danger zone')],
    ),
    shotOf(
      'invite-form',
      async (current) => {
        await current.goto(`${ALPHA}/members`);
        await card(current, 'Members').getByRole('button', { name: 'Invite', exact: true }).click();
        await expect(current.getByRole('dialog', { name: 'Invite by email' })).toBeVisible();
      },
      (current) => [current.getByRole('dialog', { name: 'Invite by email' })],
      DIALOG,
    ),
    shotOf(
      'invite-cards',
      async (current) => {
        await current.goto(`${ALPHA}/members`);
        await expect(card(current, 'Invite links')).toBeVisible();
      },
      (current) => [card(current, 'Open invitations'), card(current, 'Invite links')],
    ),
    shotOf(
      'users-list',
      async (current) => {
        await current.goto('/admin/users');
        await expect(current.getByRole('link', { name: 'Casey Client' })).toBeVisible();
      },
      content,
      { ...CONTENT, width: WIDE, maxHeight: 800 },
    ),
    shotOf('user-overview', (current) => openUserPage(current, 'Casey Client'), content, {
      ...CONTENT,
      maxHeight: 900,
    }),
    shotOf('user-manage', (current) => openUserPage(current, 'Casey Client', '/manage'), content, {
      ...CONTENT,
      maxHeight: 1000,
    }),
    shotOf(
      'audit-log',
      async (current) => {
        await current.goto('/admin/logs');
        await current.getByRole('link', { name: 'People', exact: true }).click();
        await expect(current).toHaveURL(/[?&]/);
        await expect(current.getByRole('table')).toBeVisible();
      },
      // From the event groups down: the date fields' format follows the computer's region, not
      // the page's language, so they're left out.
      (current) => [
        current.getByRole('link', { name: 'All', exact: true }),
        current.getByRole('table'),
      ],
      { maxHeight: 700 },
    ),
    shotOf(
      'jobs',
      async (current) => {
        await current.goto('/admin/logs/jobs');
        await expect(card(current, /^Scheduled jobs/)).toBeVisible();
      },
      content,
      { ...CONTENT, maxHeight: 900 },
    ),
    shotOf(
      'raise-for',
      async (current) => {
        await current.goto(`/requests/new?company=${DOCS_SEED_NAMES.companies.alpha.slug}`);
        await current.getByRole('combobox', { name: 'Raise it for' }).click();
        await current.getByRole('option', { name: 'Casey Client' }).click();
        await current
          .getByRole('textbox', { name: 'Title' })
          .fill('The printer on floor 3 jams on every second page');
        await current.getByRole('combobox', { name: 'Type' }).click();
        await current.getByRole('option', { name: /^Support/ }).click();
        await write(
          current,
          'Description',
          'Casey called: the printer on floor 3 jams on every second page since this morning.',
        );
      },
      (current) => [
        current
          .locator('form')
          .filter({ has: current.getByRole('button', { name: 'Raise request' }) }),
      ],
    ),
  ]);
  await page.context().close();
});
