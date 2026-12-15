/**
 * @file End-to-end tests for the Requests report on Reports: a Support staff
 * member opens the Requests tab, narrows the report to a company of the
 * test's own, reads the requests raised this month and how many are open,
 * and narrows the totals to this month; and the report's old address
 * leads to it with its choices.
 */
import { randomUUID } from 'node:crypto';

import { createCompany, storeRequest } from './support/db';
import { REQUESTS_CLIENT, SUPPORT_STAFF } from './support/fixtures';
import { signIn } from './support/helpers';
import { expect, test } from './support/test';

test('the Requests report counts a company’s requests this month', async ({ page }) => {
  const slug = `adiutor-tests-requests-${randomUUID().slice(0, 8)}`;
  const name = `Adiutor Tests Requests ${slug.slice(-8)}`;
  await createCompany({ name, slug });
  await storeRequest({ companySlug: slug, raisedBy: REQUESTS_CLIENT.email, title: 'E2E One' });
  await storeRequest({
    companySlug: slug,
    raisedBy: REQUESTS_CLIENT.email,
    title: 'E2E Two',
    type: 'support',
  });
  // This month in the default time zone (UTC in the tests), as the report names it.
  const month = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date());

  await signIn(page, SUPPORT_STAFF);
  await page.goto('/admin/reports');
  // Reports opens on the Requests report, its first tab.
  await expect(
    page
      .getByRole('navigation', { name: 'Report sections' })
      .getByRole('link', { name: 'Requests' }),
  ).toHaveAttribute('aria-current', 'page');

  const months = page.getByRole('region', { name: 'By month', exact: true });
  await months.getByRole('button', { name: /^Company/ }).click();
  await page.getByRole('menuitemradio', { name: new RegExp(name) }).click();
  await expect(page).toHaveURL(new RegExp(`company=${slug}`));
  const thisMonth = months
    .getByRole('table', { name: 'Requests by month' })
    .getByRole('row', { name: new RegExp(month) });
  await expect(thisMonth.getByRole('cell')).toHaveText([
    month,
    '2',
    '—None',
    '—None',
    '—None',
    '2',
  ]);
  // Nobody has replied yet and nothing is done, so this month has no times.
  await expect(
    page
      .getByRole('region', { name: 'Response and solution times' })
      .getByRole('table', { name: 'Response and solution times by month' })
      .getByRole('row', { name: new RegExp(month) })
      .getByRole('cell'),
  ).toHaveText([month, '—None', '—None']);

  // The totals of this month: each type, without the companies once one is chosen.
  const totals = page.getByRole('region', { name: 'Totals', exact: true });
  await totals.getByRole('button', { name: /^Month/ }).click();
  await page.getByRole('menuitemradio', { name: month }).click();
  await expect(totals).toContainText(`The requests of each type in ${month}`);
  const types = totals.getByRole('table', { name: 'Requests by type' });
  await expect(types.getByRole('row', { name: /^Bug/ })).toContainText('1');
  await expect(types.getByRole('row', { name: /^Support/ })).toContainText('1');
  await expect(totals.getByRole('table', { name: /Requests by company/ })).toHaveCount(0);
});

test('the Requests report’s old address leads to it, keeping its choices', async ({ page }) => {
  await signIn(page, SUPPORT_STAFF);
  await page.goto('/admin/reports/requests?type=support');
  await expect(page).toHaveURL('/admin/reports?type=support');
  await expect(
    page
      .getByRole('navigation', { name: 'Report sections' })
      .getByRole('link', { name: 'Requests' }),
  ).toHaveAttribute('aria-current', 'page');
});
