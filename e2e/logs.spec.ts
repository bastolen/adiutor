/**
 * @file End-to-end tests for the Logs pages: staff Admins find events in the
 * audit log by search, group and days, and look up the reference an error
 * page showed (however it's typed); Managers see the audit log and the jobs
 * but not the errors (Support staff's missing Logs is checked in
 * `not-found.spec.ts`, the Jobs page in `jobs.spec.ts`).
 */
import { type Page } from '@playwright/test';

import { defined } from '../src/lib/defined';
import { TIME_ZONE_COOKIE } from '../src/lib/i18n/time-zones';
import { findCompanyId, storeAppError, storeAuditEvent } from './support/db';
import {
  CLIENT_WATCHER,
  COMPANY_SLUG,
  E2E_BASE_URL,
  PLATFORM_ADMIN,
  STEP_UP_MANAGER,
} from './support/fixtures';
import { signIn } from './support/helpers';
import { signedInOnce } from './support/stored-sign-in';
import { expect, test } from './support/test';

/** Gives the staff Admin's sign-in cookies, signed in once for the spec. */
const adminCookies = signedInOnce(PLATFORM_ADMIN);

/**
 * The audit log's table (named by its caption).
 *
 * @param page - The browser page.
 * @returns The table.
 */
function auditTable(page: Page) {
  return page.getByRole('table', { name: /^Audit log/ });
}

/**
 * The row of the errors table that links to a reference.
 *
 * @param page - The browser page.
 * @param reference - The reference.
 * @returns The row.
 */
function errorRow(page: Page, reference: string) {
  return page
    .getByRole('row')
    .filter({ has: page.getByRole('link', { name: `Look up ${reference}` }) });
}

test.describe('as a staff Admin', () => {
  test.beforeEach(async ({ context }) => {
    await context.addCookies(adminCookies());
  });

  test('the audit log narrows by search, group and days, keeping the other filters', async ({
    page,
  }) => {
    await page.goto('/dashboard');
    await page.getByRole('link', { name: 'Logs', exact: true }).first().click();
    await expect(page).toHaveURL('/admin/logs');
    await expect(page.getByRole('heading', { level: 1, name: 'Logs' })).toBeVisible();
    await expect(
      page
        .getByRole('navigation', { name: 'Log sections' })
        .getByRole('link', { name: 'Audit log' }),
    ).toHaveAttribute('aria-current', 'page');
    // The Admin's own sign-in is there.
    await expect(auditTable(page).getByText('Signed in').first()).toBeVisible();

    await page
      .getByRole('searchbox', { name: 'Search people or companies' })
      .fill(PLATFORM_ADMIN.email);
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page).toHaveURL(/[?&]q=admin%40adiutor\.test/);
    await expect(
      auditTable(page).getByRole('link', { name: PLATFORM_ADMIN.name }).first(),
    ).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Filter events' })
      .getByRole('link', { name: 'Sign-ins' })
      .click();
    await expect(page).toHaveURL(/[?&]group=sign-ins/);
    await expect(page).toHaveURL(/[?&]q=admin%40adiutor\.test/);
    await expect(auditTable(page)).toBeVisible();

    // Today, in the reader's zone (UTC in the tests): the sign-in is still there, and the other
    // filters stay.
    const today = new Date().toISOString().slice(0, 10);
    await page.getByLabel('From', { exact: true }).fill(today);
    await page.getByLabel('To', { exact: true }).fill(today);
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page).toHaveURL(new RegExp(`[?&]from=${today}`));
    await expect(page).toHaveURL(/[?&]group=sign-ins/);
    await expect(auditTable(page).getByText('Signed in').first()).toBeVisible();

    // Clear removes only the dates.
    await page.getByRole('link', { name: 'Clear', exact: true }).click();
    await expect(page).not.toHaveURL(/[?&]from=/);
    await expect(page).toHaveURL(/[?&]group=sign-ins/);
  });

  test('the days start and end at midnight where the reader is', async ({ context, page }) => {
    // The cookie that mirrors the account's zone, as if the Admin's were Tokyo's (no daylight saving).
    await context.addCookies([{ name: TIME_ZONE_COOKIE, value: 'Asia/Tokyo', url: E2E_BASE_URL }]);
    // 20:00 in UTC on March 4 is 5:00 on March 5 in Tokyo; nothing else is that old.
    await storeAuditEvent({
      action: 'role_changed',
      actorEmail: PLATFORM_ADMIN.email,
      targetEmail: CLIENT_WATCHER.email,
      companyId: await findCompanyId(COMPANY_SLUG),
      details: { from: 'client', to: 'watcher' },
      at: new Date('2020-03-04T20:00:00Z'),
    });

    await page.goto('/admin/logs?from=2020-03-05&to=2020-03-05');
    // The day in Tokyo, with the time there on hover (the row shows it once per screen width).
    const shown = auditTable(page).getByText('Mar 5, 2020').filter({ visible: true }).first();
    await expect(shown).toHaveAttribute('title', 'Mar 5, 2020, 5:00 AM');
    await page.goto('/admin/logs?from=2020-03-04&to=2020-03-04');
    await expect(page.getByText('Nothing in this selection')).toBeVisible();
  });

  test('a range with nothing in it, or the wrong way round, says so', async ({ page }) => {
    await page.goto('/admin/logs?from=2020-01-01&to=2020-01-02');
    await expect(page.getByText('Nothing in this selection')).toBeVisible();

    await page.goto('/admin/logs?from=2026-11-04&to=2026-11-03');
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(
      'Choose a “from” date on or before the “to” date.',
    );
    // The range is left out, so the log still shows.
    await expect(auditTable(page)).toBeVisible();
  });

  test('a sign-in error is found by its reference, however it’s typed, and is in the recent list', async ({
    page,
    browser,
  }) => {
    // Someone signed out runs into a sign-in error and sends the reference.
    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto('/api/auth/error?error=state_mismatch&error_description=State%20mismatch');
    const reference = defined(
      await visitor.getByText(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/).textContent(),
      'the reference',
    );
    await visitor.context().close();

    await page.goto('/admin/logs');
    await page
      .getByRole('navigation', { name: 'Log sections' })
      .getByRole('link', { name: 'Errors' })
      .click();
    await expect(page).toHaveURL('/admin/logs/errors');
    await expect(page.getByRole('link', { name: `Look up ${reference}` })).toBeVisible();

    await page
      .getByRole('searchbox', { name: 'Look up a reference' })
      .fill(reference.replace('-', ' ').toLowerCase());
    await page.getByRole('button', { name: 'Search' }).click();
    const result = page.getByRole('region', { name: `Reference ${reference}` });
    await expect(result).toContainText('Sign-in error');
    await expect(result).toContainText('state_mismatch');
    await expect(result).toContainText('State mismatch');
    await expect(result).toContainText('No one');

    await page.getByRole('searchbox', { name: 'Look up a reference' }).fill('ZZZZ-ZZZZ');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByText('Nothing recorded under ZZZZ-ZZZZ')).toBeVisible();

    await page.getByRole('searchbox', { name: 'Look up a reference' }).fill('not one');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByText('That isn’t a reference')).toBeVisible();
  });

  test('a failed query shows why it failed, its code and its SQL, and keeps its row short', async ({
    page,
  }) => {
    const columns = Array.from({ length: 60 }, (_, index) => `"task"."column_${index}"`).join(', ');
    const query = `select ${columns} from "task" where "task"."id" = $1`;
    const failed = await storeAppError({
      message: 'column "parent_id" does not exist',
      code: '42703',
      query,
    });
    const long = await storeAppError({ message: `${'Something went wrong. '.repeat(22)}…` });

    await page.goto(`/admin/logs/errors?q=${failed}`);
    const result = page.getByRole('region', { name: `Reference ${failed}` });
    await expect(result).toContainText('Error: column "parent_id" does not exist');
    await expect(result).toContainText('42703');
    await expect(result).toContainText(query);

    // The list says what failed, never the SQL, and a long message keeps to two lines.
    await expect(errorRow(page, failed)).toContainText('column "parent_id" does not exist');
    await expect(errorRow(page, failed)).not.toContainText('select');
    const summary = errorRow(page, long).getByRole('cell').nth(1).locator('span').first();
    await expect(summary).toContainText('Something went wrong.');
    expect(await summary.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      true,
    );
  });

  test('an error’s stack trace is folded on its lookup and opens with the keyboard', async ({
    page,
  }) => {
    const stack = [
      'at loadTasks (src/server/tasks/list.ts:42:7)',
      'at async TasksPage (src/app/(app)/tasks/page.tsx:18:3)',
    ].join('\n');
    const reference = await storeAppError({ message: 'x is undefined', stack });

    await page.goto(`/admin/logs/errors?q=${reference}`);
    const result = page.getByRole('region', { name: `Reference ${reference}` });
    const frame = result.getByText('src/server/tasks/list.ts:42:7', { exact: false });
    await expect(frame).toBeHidden();
    // The list never shows the stack.
    await expect(errorRow(page, reference)).not.toContainText('loadTasks');

    await result.getByText('Show 2 lines').focus();
    await page.keyboard.press('Enter');
    await expect(frame).toBeVisible();
  });
});

test('a Manager sees the audit log and the jobs, and not the errors', async ({ page }) => {
  await signIn(page, STEP_UP_MANAGER);
  await page.goto('/admin/logs');
  await expect(page.getByRole('heading', { level: 1, name: 'Logs' })).toBeVisible();
  const tabs = page.getByRole('navigation', { name: 'Log sections' });
  await expect(tabs.getByRole('link')).toHaveText(['Audit log', 'Jobs']);
  await expect(auditTable(page)).toBeVisible();

  await page.goto('/admin/logs/errors');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});
