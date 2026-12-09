/**
 * @file End-to-end tests for which pages need signing in, what a Watcher can
 * see, what staff see on a company's page, and who learns which version runs
 * (decision 0067).
 */

import packageJson from '../package.json';
import {
  CLIENT_WATCHER,
  COMPANY_NAME,
  COMPANY_SLUG,
  PLATFORM_ADMIN,
  SEEDED_REQUESTS,
  STAFF_NAME,
} from './support/fixtures';
import { signIn } from './support/helpers';
import { expect, test } from './support/test';

['/', '/companies/x', '/admin/companies', '/account'].forEach((path) => {
  test(`signed out, ${path} redirects to sign in`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/auth(\?|$)/);
  });
});

['/invite/not-a-real-token', '/join/not-a-real-token'].forEach((path) => {
  test(`signed out, ${path} loads and explains the link is unusable`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: "This link can't be used" })).toBeVisible();
  });
});

test('a Watcher can view the company but not manage its members', async ({ page }) => {
  await signIn(page, CLIENT_WATCHER);
  // Company users have no links yet, so open the company directly.
  const companyUrl = `/companies/${COMPANY_SLUG}`;
  await page.goto(companyUrl);
  await expect(page.getByRole('heading', { name: COMPANY_NAME })).toBeVisible();
  // They follow the company's requests, without a way to raise one or to see its members.
  await expect(page.getByRole('main').getByText(SEEDED_REQUESTS.open.title)).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'New request' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Members' })).toHaveCount(0);

  await page.goto(`${companyUrl}/members`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.goto('/admin/companies');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('a staff Admin sees which version runs, in the sidebar and the health check, and nobody else does', async ({
  page,
  browser,
}) => {
  const { version } = packageJson;
  // A local run's build is a development build, given a commit (`playwright.config.ts`), so it
  // shows the commit alone; CI's is built as a release, which shows the version alone.
  const line = new RegExp(
    `^Powered by Adiutor (?:${version.replaceAll('.', '\\.')}|([0-9a-f]{7}))$`,
  );
  await signIn(page, PLATFORM_ADMIN);
  const shown = page.getByRole('complementary').getByText(line);
  await expect(shown).toBeVisible();
  const commit = line.exec((await shown.textContent()) ?? '')?.[1];
  const health = await page.request.get('/api/health');
  expect(health.status()).toBe(200);
  expect(await health.json()).toEqual(
    commit === undefined ? { status: 'ok', version } : { status: 'ok', commit },
  );

  const watcher = await browser.newPage();
  try {
    await signIn(watcher, CLIENT_WATCHER);
    await expect(
      watcher.getByRole('complementary').getByText('Powered by Adiutor', { exact: true }),
    ).toBeVisible();
    expect(await (await watcher.request.get('/api/health')).json()).toEqual({ status: 'ok' });
  } finally {
    await watcher.close();
  }

  const visitor = await browser.newPage();
  try {
    expect(await (await visitor.request.get('/api/health')).json()).toEqual({ status: 'ok' });
  } finally {
    await visitor.close();
  }
});

test('staff see a company’s requests on its page, and can raise one for it', async ({ page }) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.getByRole('link', { name: 'Companies' }).first().click();
  await page.getByRole('row').filter({ hasText: COMPANY_SLUG }).getByRole('link').click();

  await expect(page).toHaveTitle(`Requests · ${COMPANY_NAME} · ${STAFF_NAME}`);
  const main = page.getByRole('main');
  await expect(main.getByText(SEEDED_REQUESTS.open.title)).toBeVisible();
  // Only this company's: the list names no company, and has no company to filter by.
  await expect(main.getByText('Paged request')).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'Company', exact: true })).toHaveCount(0);
  await expect(main.getByRole('link', { name: 'New request' })).toHaveAttribute(
    'href',
    `/requests/new?company=${COMPANY_SLUG}`,
  );
});
