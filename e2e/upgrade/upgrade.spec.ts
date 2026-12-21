/**
 * @file The app after an upgrade from the last release (`pnpm test:upgrade`,
 * decision 0098): what that release stored still shows, signs in, downloads
 * and changes. `prepare.ts` filled and upgraded the database before the
 * server started, and noted what to look for.
 *
 * It asks only what every release has: that pages load with the old data and
 * that the main actions work on it. What a page shows besides is for the
 * specs in `e2e/`, which run on data of this code.
 */
import { Client } from 'pg';

import {
  ADMIN_TOTP_SECRET,
  SEED_PASSWORD,
  seedAddress,
  TEST_SEED_NAMES,
} from '../../scripts/seed-names';
import { markdownEditor, signIn, type StorageState, storageStateFor } from '../support/helpers';
import { expect, test } from '../support/test';
import {
  type BeforeUpgrade,
  readBeforeUpgrade,
  UPGRADE_BASE_URL,
  UPGRADE_CRON_SECRET,
  upgradeDatabaseUrl,
} from './settings';

/** The staff Admin the last release's seed added, with an authenticator app. */
const ADMIN = {
  email: seedAddress(TEST_SEED_NAMES, 'admin'),
  password: SEED_PASSWORD,
  totpSecret: ADMIN_TOTP_SECRET,
};

/** A Watcher at the company of the noted request, who signs in with a password alone. */
const WATCHER = { email: seedAddress(TEST_SEED_NAMES, 'alpha.watcher'), password: SEED_PASSWORD };

/** A page of the staff's, and what it must show of the old data. */
interface StaffPage {
  /** Its address, with `:slug` and `:number` for the noted company and request. */
  path: string;
  /** What it shows of the old data (see `textOf`), when every release has something to look for. */
  shows?: 'company' | 'deadlines' | 'request' | 'staff' | 'watcher';
}

/** The staff's pages that read the most kinds of stored data. */
const STAFF_PAGES: StaffPage[] = [
  { path: '/dashboard' },
  { path: '/requests?status=all' },
  { path: '/requests?status=all&q=:number', shows: 'request' },
  { path: '/requests/board' },
  { path: '/admin/companies', shows: 'company' },
  { path: '/companies/:slug', shows: 'company' },
  { path: '/companies/:slug/members', shows: 'watcher' },
  { path: '/companies/:slug/hours', shows: 'company' },
  { path: '/companies/:slug/sla', shows: 'company' },
  { path: '/companies/:slug/settings', shows: 'company' },
  { path: '/admin/users', shows: 'watcher' },
  { path: '/admin/reports' },
  { path: '/admin/reports/hours', shows: 'company' },
  { path: '/admin/reports/slas', shows: 'deadlines' },
  { path: '/admin/settings', shows: 'staff' },
  { path: '/admin/settings/staff' },
  { path: '/admin/settings/requests' },
  { path: '/admin/settings/slas' },
  { path: '/admin/settings/integrations' },
  { path: '/admin/logs' },
  { path: '/admin/logs/errors' },
  { path: '/admin/logs/jobs' },
  { path: '/account' },
  { path: '/account/preferences' },
  { path: '/account/security' },
  { path: '/account/activity' },
];

/** What the last release's database held, read once the preparation has noted it. */
let before: BeforeUpgrade;

/** The staff Admin's session, signed in once for the tests that need it. */
let admin: StorageState;

/**
 * The text a page must show.
 *
 * @param shown - What the page shows of the old data.
 * @returns The text, as the last release stored it.
 */
function textOf(shown: NonNullable<StaffPage['shows']>): string {
  return {
    company: before.company.name,
    // Only with a number to link: a month without deadlines has no link.
    deadlines: 'response deadlines met in',
    request: before.request.title,
    staff: TEST_SEED_NAMES.staff,
    watcher: WATCHER.email,
  }[shown];
}

test.beforeAll(async ({ browser }) => {
  before = readBeforeUpgrade();
  // The password's hash and the authenticator's sealed secret are the last release's.
  admin = await storageStateFor(browser, ADMIN);
});

test('every migration is applied', async ({ request }) => {
  const health = await request.get('/api/health');
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({ status: 'ok' });
});

test.describe('as a staff Admin', () => {
  // Only known once `beforeAll` has signed in, so the cookies are added to each test's context.
  test.beforeEach(async ({ context }) => {
    await context.addCookies(admin.cookies);
  });

  STAFF_PAGES.forEach(({ path, shows }) => {
    test(`${path} opens on the old data`, async ({ page }) => {
      const response = await page.goto(
        path
          .replace(':slug', before.company.slug)
          .replace(':number', String(before.request.number)),
      );
      expect(response?.status()).toBe(200);
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
      await expect(
        page.getByRole('heading', { name: /^(Something went wrong|Page not found)$/ }),
      ).toHaveCount(0);
      if (shows !== undefined) {
        await expect(main).toContainText(textOf(shows));
      }
    });
  });

  test('an old request shows its reply and its file, and takes a new reply', async ({ page }) => {
    const { number, title, reply, fileId, fileSize } = before.request;
    await page.goto(`/requests/${number}`);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByText(reply).first()).toBeVisible();

    // The storage is the one the last release's Settings chose, its configuration sealed.
    const file = await page.request.get(`/attachments/${fileId}`);
    expect(file.status()).toBe(200);
    expect((await file.body()).byteLength).toBe(fileSize);

    await (await markdownEditor(page, 'Reply')).fill('Still here after the upgrade.');
    await page.getByRole('button', { name: 'Send reply' }).click();
    await expect(page.getByText('Still here after the upgrade.').first()).toBeVisible();
    await page.reload();
    await expect(page.getByText('Still here after the upgrade.').first()).toBeVisible();
  });
});

test('someone at a company signs in and reads the old request', async ({ page }) => {
  await signIn(page, WATCHER);
  await page.goto(`/requests/${before.request.number}`);
  await expect(page.getByRole('heading', { level: 1, name: before.request.title })).toBeVisible();
  await expect(page.getByText(before.request.reply).first()).toBeVisible();
});

test('the background jobs run on the old data', async () => {
  // A tick starts new work for up to 25 seconds, and one that isn't done by then continues itself.
  test.setTimeout(150_000);
  await expect
    .poll(
      async () => {
        const response = await fetch(`${UPGRADE_BASE_URL}/api/jobs`, {
          headers: { authorization: `Bearer ${UPGRADE_CRON_SECRET}` },
        });
        const { leftForNextTick, continues } = (await response.json()) as {
          leftForNextTick: string[];
          continues: boolean;
        };
        return { leftForNextTick, continues };
      },
      { message: 'a tick leaves no work', timeout: 120_000 },
    )
    .toEqual({ leftForNextTick: [], continues: false });
});

// Last, so it hears of everything the tests above did: a part of a page can fail while the rest
// of it still shows, and a job in a tick that continued itself.
test('nothing was recorded as an error since the upgrade', async () => {
  const client = new Client({ connectionString: upgradeDatabaseUrl() });
  await client.connect();
  try {
    const { rows: errors } = await client.query(
      'select source, path, name, message, code from app_error where created_at > $1',
      [before.upgradedAt],
    );
    expect(errors, 'the errors in Logs').toEqual([]);
    const { rows: jobs } = await client.query(
      "select distinct job from job_run where started_at > $1 and status = 'failed'",
      [before.upgradedAt],
    );
    expect(jobs, 'the jobs that failed').toEqual([]);
  } finally {
    await client.end();
  }
});
