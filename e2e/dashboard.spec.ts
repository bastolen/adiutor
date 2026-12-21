/**
 * @file End-to-end tests for the dashboard and the main navigation, for staff
 * and for company users, each showing only what the person can use (decision
 * 0101).
 */
import { randomUUID } from 'node:crypto';

import {
  createCompany,
  removeSlas,
  setStoredRequestStatus,
  storeLateDeadlines,
  storeOwnRequest,
  storePerson,
  storeRequest,
  storeRequestAssignees,
  storeSla,
} from './support/db';
import {
  COMPANY_NAME,
  COMPANY_SLUG,
  GITHUB_ONLY_MANAGER,
  PLATFORM_ADMIN,
  REQUESTS_CLIENT,
  SEEDED_REQUESTS,
  STAFF_NAME,
  SUPPORT_STAFF,
} from './support/fixtures';
import { freshAddress, signIn } from './support/helpers';
import { expect, test } from './support/test';

/** An SLA for this file's tests: the staff's Overdue tile counts the deadlines SLAs set. */
const SLA = 'E2E SLA dashboard';

/** The password of the people this file stores. */
const PASSWORD = 'e2e-dashboard-password';

/** A request that's overdue and assigned to the staff who sign in here, for the tiles that count. */
let assignedRequest: number;

test.beforeAll(async () => {
  assignedRequest = await storeOwnRequest({ title: 'A request for the dashboard' });
  await storeLateDeadlines(assignedRequest, await storeSla(SLA));
  await storeRequestAssignees(assignedRequest, [PLATFORM_ADMIN.email, SUPPORT_STAFF.email]);
});

test.afterAll(async () => {
  await removeSlas([SLA]);
  // Closed, so it's no work for the staff in the specs after this one.
  await setStoredRequestStatus(assignedRequest, 'done');
});

test('an Admin opens Settings from the dashboard and the menu', async ({ page }) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/dashboard');

  // Each tile is named by its title, then its description.
  const main = page.getByRole('main');
  await expect(main.getByRole('listitem').getByRole('link')).toHaveText([
    /^Requests/,
    /^Assigned to you/,
    /^Overdue/,
    /^Users/,
    /^Companies/,
    /^Reports/,
    /^Settings/,
    /^Logs/,
  ]);
  await main.getByRole('link', { name: /^Settings/ }).click();
  await expect(page).toHaveURL('/admin/settings');
  await page
    .getByRole('navigation', { name: 'Settings sections' })
    .getByRole('link', { name: 'Staff' })
    .click();
  await expect(page).toHaveURL('/admin/settings/staff');
  // The staff table shows each address under the name.
  await expect(
    page.getByRole('main').getByRole('row').filter({ hasText: PLATFORM_ADMIN.email }),
  ).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }),
  ).toHaveAttribute('aria-current', 'page');
});

test("staff who can't manage the staff get no Settings tile or menu item", async ({ page }) => {
  await signIn(page, SUPPORT_STAFF);
  await page.goto('/dashboard');

  const tiles = page.getByRole('main').getByRole('listitem').getByRole('link');
  await expect(tiles).toHaveText([
    /^Requests/,
    /^Assigned to you/,
    /^Overdue/,
    /^Users/,
    /^Companies/,
    /^Reports/,
  ]);
  // Requests counts the open requests waiting to be picked up (the seed has some; specs add more),
  // and still opens the whole list.
  const requests = tiles.filter({ hasText: /^Requests/ });
  await expect(requests).toContainText(
    /[1-9]\d* open requests? (is|are) waiting to be picked up\./,
  );
  await expect(requests).toHaveAttribute('href', '/requests');
  // Support works on requests: the tile leads to the ones assigned to them.
  await expect(tiles.filter({ hasText: /^Assigned to you/ })).toHaveAttribute(
    'href',
    '/requests?assignee=me',
  );
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveText([
    'Dashboard',
    'Requests',
    'Users',
    'Companies',
    'Reports',
  ]);
});

test('a staff Admin is warned about users whose MFA came from a provider that is off', async ({
  page,
}) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/dashboard');

  // GitHub sign-in is off in these tests, and one Manager signs in only with GitHub (2FA on).
  const warning = page.getByRole('region', { name: 'Users without MFA' });
  await expect(warning).toContainText('GitHub sign-in is off');
  await expect(warning).toContainText('1 user whose role requires MFA has no MFA now');
  await warning.getByRole('link', { name: 'See users without MFA' }).click();
  await expect(page).toHaveURL('/admin/users?filter=without_mfa');
  await expect(
    page.getByRole('main').getByRole('cell', { name: GITHUB_ONLY_MANAGER.email, exact: true }),
  ).toBeVisible();
});

test('company users get Requests in the menu and on the dashboard, and their companies', async ({
  page,
}) => {
  // An account no other test changes, so it stays in one company.
  await signIn(page, REQUESTS_CLIENT);

  await expect(page).toHaveURL('/dashboard');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Welcome, /);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link')).toHaveText(['Dashboard', 'Requests']);
  const main = page.getByRole('main');
  await expect(main).toContainText('Raise a request, or see how the open ones are coming along.');

  // Their Requests says what it holds, without a count.
  await expect(main.getByRole('link', { name: /^Requests/ })).toContainText(
    'What was asked, and where it stands.',
  );
  // The tile and the menu item both open the requests they may see.
  await main.getByRole('link', { name: /^Requests/ }).click();
  await expect(page).toHaveURL('/requests');
  await expect(nav.getByRole('link', { name: 'Requests' })).toHaveAttribute('aria-current', 'page');
  // Their company's requests are there. Specs before this one add requests to it too, so the seeded
  // one is found by its title rather than on the first page.
  await page.goto(`/requests?q=${encodeURIComponent(SEEDED_REQUESTS.open.title)}`);
  await expect(main.getByRole('link', { name: SEEDED_REQUESTS.open.title })).toBeVisible();
  await nav.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page).toHaveURL('/dashboard');

  // Their company, with their role in it, is the way to its page.
  const company = page.getByRole('region', { name: 'Your company' });
  await expect(company.getByRole('listitem')).toHaveText(new RegExp(`${COMPANY_NAME}\\s*Client$`));
  await company.getByRole('link', { name: COMPANY_NAME }).click();
  await expect(page).toHaveURL(`/companies/${COMPANY_SLUG}`);
  await expect(page).toHaveTitle(`Requests · ${COMPANY_NAME} · ${STAFF_NAME}`);

  // The staff pages stay out of reach.
  await page.goto('/admin/users');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('a Watcher gets Requests once their company has one', async ({ page }) => {
  const slug = `quiet-${randomUUID().slice(0, 8)}`;
  const companyId = await createCompany({ name: 'Adiutor Tests Quiet', slug });
  const watcher = {
    name: 'Quiet Watcher',
    email: freshAddress('quiet-watcher'),
    password: PASSWORD,
  };
  await storePerson(watcher, companyId, 'watcher');
  await signIn(page, watcher);

  await expect(page).toHaveURL('/dashboard');
  const links = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
  const main = page.getByRole('main');
  await expect(main.getByRole('region', { name: 'Your company' })).toBeVisible();
  await expect(links).toHaveText(['Dashboard']);
  await expect(main.getByRole('link', { name: /^Requests/ })).toHaveCount(0);

  // Hiding it is no check: the page still opens by its address, empty.
  await page.goto('/requests');
  await expect(main.getByText('No active requests')).toBeVisible();
  await expect(links).toHaveText(['Dashboard']);

  await storeRequest({
    companySlug: slug,
    raisedBy: watcher.email,
    title: 'The first request of a quiet company',
  });
  await page.goto('/dashboard');
  await expect(links).toHaveText(['Dashboard', 'Requests']);
  await main.getByRole('link', { name: /^Requests/ }).click();
  await expect(
    main.getByRole('link', { name: 'The first request of a quiet company' }),
  ).toBeVisible();
});

test('someone in no company is told so, and gets no empty Requests', async ({ page }) => {
  const person = { name: 'Drifter', email: freshAddress('drifter'), password: PASSWORD };
  await storePerson(person, null);
  await signIn(page, person);

  await expect(page).toHaveURL('/dashboard');
  const main = page.getByRole('main');
  await expect(main).toContainText(
    "You're not in an active company right now. Once you are, its requests show up here.",
  );
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveText([
    'Dashboard',
  ]);
  await expect(main.getByRole('link', { name: /^Requests/ })).toHaveCount(0);

  await page.goto('/requests');
  await expect(page.getByRole('heading', { level: 1, name: 'Requests' })).toBeVisible();
});
