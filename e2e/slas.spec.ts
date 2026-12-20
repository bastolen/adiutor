/**
 * @file End-to-end tests for SLAs (decision 0061): a staff Admin adds one
 * with times per request type in its dialog, edits it, archives and restores
 * it, and sets the business hours and a closed day; a company is given one,
 * and a request raised there gets deadlines that its page, the list and the
 * board show to the company and the staff, and a line in its conversation
 * once one is missed; the staff find overdue requests from the dashboard and
 * sort by the next deadline; and the company's report links to the requests
 * it counts, which the staff's Reports page shows too. What they add is removed after the tests,
 * and the business hours go back to their default, so later specs count
 * times as they expect.
 */
import type { Page } from '@playwright/test';

import {
  backdateRequest,
  giveCompanySla,
  removeSlas,
  resetSlaCalendar,
  storeLateDeadlines,
  storeOwnRequest,
  storeSla,
} from './support/db';
import {
  CLIENT_WATCHER,
  COMPANY_SLUG,
  PLATFORM_ADMIN,
  REQUESTS_CLIENT,
  SUPPORT_STAFF,
} from './support/fixtures';
import {
  markdownEditor,
  openSetting,
  settingRow,
  signIn,
  signOut,
  toasts,
} from './support/helpers';
import { expect, test } from './support/test';

/** The name of the SLA these tests add. */
const SLA = 'E2E Gold';

/** The name of the SLA these tests give the seeded company. */
const GIVEN = 'E2E Given';

/** The name of the SLA the request with deadlines is worked out with. */
const DEADLINES = 'E2E Deadlines';

/** The name of the SLA the overdue request's deadlines are worked out with. */
const OVERDUE = 'E2E Overdue';

/** The name of the SLA the report's test gives the seeded company. */
const REPORTED = 'E2E Reported';

/** The closed day these tests add, far enough ahead that nothing else counts with it. */
const CLOSED_DAY = '2031-12-25';

test.afterAll(async () => {
  await removeSlas([SLA, GIVEN, DEADLINES, OVERDUE, REPORTED]);
  await resetSlaCalendar([CLOSED_DAY]);
});

test('a staff Admin adds an SLA with times per type, edits it, and archives and restores it', async ({
  page,
}) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/slas');
  const card = page.getByRole('region', { name: 'SLAs' });
  await card.getByRole('button', { name: 'Add SLA' }).click();
  const add = page.getByRole('dialog', { name: 'Add an SLA' });
  await add.getByRole('textbox', { name: 'Name' }).fill(SLA);
  const bug = add.getByRole('group', { name: 'Bug' });
  await bug.getByRole('combobox', { name: 'Counted on' }).click();
  await page.getByRole('option', { name: 'Business hours' }).click();
  await bug
    .getByRole('group', { name: 'Response time' })
    .getByRole('spinbutton', { name: 'Hours' })
    .fill('4');
  await bug
    .getByRole('group', { name: 'Resolution time' })
    .getByRole('spinbutton', { name: 'Hours' })
    .fill('40');
  await add
    .getByRole('group', { name: 'Hotfix' })
    .getByRole('group', { name: 'Response time' })
    .getByRole('spinbutton', { name: 'Minutes' })
    .fill('30');
  await add.getByRole('button', { name: 'Add SLA' }).click();
  await expect(add).toHaveCount(0);
  await expect(toasts(page)).toContainText('SLA added.');
  const item = card.getByRole('listitem').filter({ hasText: SLA });
  await expect(item).toContainText('Times for 2 request types');

  // Its dialog opens with what was saved, and saves a change.
  await item.getByRole('button', { name: `Edit ${SLA}` }).click();
  const edit = page.getByRole('dialog', { name: `Edit ${SLA}` });
  const editedBug = edit.getByRole('group', { name: 'Bug' });
  await expect(editedBug.getByRole('combobox', { name: 'Counted on' })).toHaveText(
    'Business hours',
  );
  await expect(
    editedBug
      .getByRole('group', { name: 'Resolution time' })
      .getByRole('spinbutton', { name: 'Hours' }),
  ).toHaveValue('40');
  await edit
    .getByRole('group', { name: 'Support' })
    .getByRole('group', { name: 'Resolution time' })
    .getByRole('spinbutton', { name: 'Hours' })
    .fill('24');
  await edit.getByRole('button', { name: 'Save SLA' }).click();
  await expect(toasts(page)).toContainText('SLA saved.');
  await expect(item).toContainText('Times for 3 request types');

  // Archived, its times stay as they are.
  await item.getByRole('button', { name: `Archive ${SLA}` }).click();
  await page
    .getByRole('alertdialog', { name: `Archive ${SLA}?` })
    .getByRole('button', { name: 'Archive SLA' })
    .click();
  await expect(toasts(page)).toContainText(`${SLA} archived.`);
  await item.getByRole('button', { name: `Edit ${SLA}` }).click();
  await expect(edit).toContainText('its times stay as they are until you restore it');
  await expect(edit.getByRole('spinbutton').first()).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(edit).toHaveCount(0);

  await item.getByRole('button', { name: `Restore ${SLA}` }).click();
  await expect(toasts(page)).toContainText(`${SLA} restored.`);
  await expect(item.getByRole('button', { name: `Archive ${SLA}` })).toBeVisible();
});

test('a staff Admin sets the business hours and adds and removes a closed day', async ({
  page,
}) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/slas');
  // Shown with or without SLAs; the a11y spec opens its dialogs before any SLA exists.
  await expect(page.getByRole('region', { name: 'Working time' })).toBeVisible();
  const hours = await openSetting(page, 'Business hours');
  const opensAt = hours.getByLabel('Opens at');
  // Typed as people write it: what isn't a time is refused, and a time is tidied on leaving.
  await opensAt.fill('25:00');
  await opensAt.press('Tab');
  await expect(hours.getByRole('alert')).toHaveText('Enter a time, like 09:30.');
  await opensAt.fill('830');
  await opensAt.press('Tab');
  await expect(opensAt).toHaveValue('08:30');
  await hours.getByRole('checkbox', { name: 'Friday' }).uncheck();
  await hours.getByRole('button', { name: 'Save business hours' }).click();
  await expect(toasts(page)).toContainText('Business hours saved.');
  const row = settingRow(page, 'Business hours');
  await expect(row).toContainText('Thursday, 08:30 to');
  await page.reload();
  await expect(row).toContainText('Thursday, 08:30 to');
  await openSetting(page, 'Business hours');
  await expect(opensAt).toHaveValue('08:30');
  await expect(hours.getByRole('checkbox', { name: 'Friday' })).not.toBeChecked();
  await page.keyboard.press('Escape');

  const days = page.getByRole('group', { name: 'Closed days' });
  await days.getByRole('button', { name: 'Add closed day' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a closed day' });
  await dialog.getByLabel('Date').fill(CLOSED_DAY);
  await dialog.getByRole('textbox', { name: 'Name' }).fill('E2E Christmas');
  await dialog.getByRole('button', { name: 'Add day' }).click();
  await expect(toasts(page)).toContainText('Closed day added.');
  const day = days.getByRole('row').filter({ hasText: 'E2E Christmas' });
  await expect(day).toContainText('Thu, Dec 25, 2031');

  await day.getByRole('button', { name: 'Remove' }).click();
  await page
    .getByRole('alertdialog', { name: 'Remove E2E Christmas?' })
    .getByRole('button', { name: 'Remove day' })
    .click();
  await expect(toasts(page)).toContainText('E2E Christmas removed.');
  await expect(days.getByRole('row').filter({ hasText: 'E2E Christmas' })).toHaveCount(0);
});

test('a staff Admin gives a company an SLA, whose people then find it on its SLA tab', async ({
  page,
  browser,
}) => {
  await storeSla(GIVEN);
  await signIn(page, PLATFORM_ADMIN);
  await page.goto(`/companies/${COMPANY_SLUG}/sla`);
  await expect(page.getByRole('region', { name: 'SLA' })).toContainText('has no SLA yet');
  await page.getByRole('button', { name: 'Edit Current SLA' }).click();
  const choose = page.getByRole('dialog', { name: 'Current SLA' });
  await choose.getByRole('combobox', { name: 'SLA' }).click();
  await page.getByRole('option', { name: GIVEN }).click();
  await choose.getByRole('button', { name: 'Save SLA' }).click();
  await expect(toasts(page)).toContainText('SLA saved.');
  await expect(choose).toHaveCount(0);

  const watcher = await browser.newPage();
  try {
    await signIn(watcher, CLIENT_WATCHER);
    await watcher.goto(`/companies/${COMPANY_SLUG}`);
    await watcher
      .getByRole('navigation', { name: 'Company sections' })
      .getByRole('link', { name: 'SLA' })
      .click();
    const times = watcher.getByRole('list', { name: 'Times by request type' });
    await expect(times.getByRole('listitem').filter({ hasText: 'Hotfix' })).toContainText(
      'Response within 30 min',
    );
    await expect(times.getByRole('listitem').filter({ hasText: 'Bug' })).toContainText(
      'No resolution deadline',
    );
    // Bug's time is counted in business hours, so the card says which those are.
    await expect(watcher.getByRole('region', { name: 'Times by request type' })).toContainText(
      /Business hours are .+ to .+\./,
    );
    // The people at the company never learn the names of other SLAs.
    await expect(watcher.getByRole('combobox', { name: 'SLA' })).toHaveCount(0);
  } finally {
    await watcher.close();
  }
});

/**
 * The value of one of the rows in a request's Dates and deadlines.
 *
 * @param page - The browser page, on a request.
 * @param term - The row's name, e.g. "Response".
 * @returns The row's value.
 */
const detail = (page: Page, term: string) =>
  page
    .getByRole('region', { name: 'Dates and deadlines' })
    .locator('dt', { hasText: new RegExp(`^${term}$`) })
    .locator('xpath=following-sibling::dd[1]');

test('a request gets deadlines from its company’s SLA, which its page and the list show', async ({
  page,
}) => {
  // Hotfix: a 30-minute response and a 4-hour resolution, counted on all days.
  await giveCompanySla(COMPANY_SLUG, await storeSla(DEADLINES));
  await signIn(page, REQUESTS_CLIENT);
  await page.goto('/requests/new');
  await page.getByRole('textbox', { name: 'Title' }).fill('The payment page is down');
  await (await markdownEditor(page, 'Description')).fill('Nobody can pay since this morning.');
  await page.getByRole('combobox', { name: 'Type' }).click();
  await page.getByRole('option', { name: /^Hotfix/ }).click();
  await page.getByRole('button', { name: 'Raise request' }).click();
  await expect(toasts(page)).toContainText('Request raised.');
  const number = Number(new URL(page.url()).pathname.split('-').pop());
  await expect(detail(page, 'SLA')).toHaveText(DEADLINES);
  await expect(detail(page, 'Response')).toContainText('Due ');
  await expect(detail(page, 'Resolution')).toContainText('Due ');

  // Two hours later, the response is overdue, and the list says so under its title. Searched for:
  // backdated, it sorts after every request other specs stored since, which can fill a page.
  await backdateRequest(number, 120);
  await page.goto(`/requests?q=${encodeURIComponent(`AD-${number}`)}`);
  const row = page
    .getByRole('main')
    .getByRole('row')
    .filter({ hasText: `AD-${number}` });
  await expect(row).toContainText('Response overdue');
  await expect(row).not.toContainText('Resolution');
  await signOut(page);

  // The staff's late reply decides it: missed, by the counted time over.
  await signIn(page, SUPPORT_STAFF);
  await page.goto(`/requests/AD-${number}`);
  await expect(detail(page, 'Response')).toContainText('Overdue');
  // It asks for attention, so Details shows it too.
  await expect(page.getByRole('region', { name: 'Details' })).toContainText('Overdue');
  await (await markdownEditor(page, 'Your reply')).fill('We’re looking into it.');
  await page.getByRole('button', { name: 'Send reply' }).click();
  await expect(toasts(page)).toContainText('Reply sent.');
  await expect(detail(page, 'Response')).toContainText(/^Missed1 h 3\d min over$/);
  await expect(detail(page, 'Resolution')).toContainText('Due ');

  // Waiting for the company stands the resolution's clock still, on the board too.
  await page.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'Waiting for the company' }).click();
  await expect(toasts(page)).toContainText('Status saved.');
  await expect(detail(page, 'Resolution')).toContainText(/^Paused.+ left$/);
  await page.goto('/requests/board');
  const card = page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ hasText: `AD-${number}` });
  await expect(card).toContainText('Response missed');
  await expect(card).toContainText('Resolution paused');
  await signOut(page);

  // The job notes the miss: a line in the conversation, by nobody, which the company reads too.
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/logs/jobs');
  await page.getByRole('button', { name: 'Run now: missed-deadlines' }).click();
  await expect(toasts(page).getByText('missed-deadlines ran.')).toBeVisible();
  await signOut(page);
  await signIn(page, REQUESTS_CLIENT);
  await page.goto(`/requests/AD-${number}`);
  const line = page
    .getByRole('region', { name: 'Conversation' })
    .getByRole('listitem')
    .filter({ hasText: 'The response deadline was missed.' });
  await expect(line).toHaveCount(1);
  await expect(line).not.toContainText(SUPPORT_STAFF.name);
});

test('the staff find overdue requests from the dashboard, and sort by the next deadline', async ({
  page,
}) => {
  const number = await storeOwnRequest({ title: 'A request an hour overdue' });
  await storeLateDeadlines(number, await storeSla(OVERDUE));
  await signIn(page, SUPPORT_STAFF);

  await page.goto('/dashboard');
  const tile = page.getByRole('link', { name: /^Overdue/ });
  await expect(tile).toHaveAccessibleName(/deadline that has passed\.$/);
  await tile.click();
  await expect(page).toHaveURL('/requests?deadline=overdue');
  const rows = page.getByRole('main').getByRole('table').locator('tbody tr');
  await expect(rows.filter({ hasText: `AD-${number}` })).toContainText('Response overdue');
  await expect(page.getByRole('button', { name: /^Deadline/ })).toContainText('Overdue');

  // Its deadline is the soonest of those that run: it passed an hour ago.
  await page.goto('/requests');
  await page.getByRole('button', { name: /^Sort\s*requests/ }).click();
  await page.getByRole('menuitemradio', { name: 'Next deadline, soonest first' }).click();
  await expect(page).toHaveURL(/\/requests\?sort=due/);
  await expect(rows.first()).toContainText(`AD-${number}`);
});

test('the company’s report links to the requests it counts, and the staff see it under Reports', async ({
  page,
}) => {
  const slaId = await storeSla(REPORTED);
  await giveCompanySla(COMPANY_SLUG, slaId);
  const number = await storeOwnRequest({ title: 'A request whose response was missed' });
  await storeLateDeadlines(number, slaId);

  await signIn(page, REQUESTS_CLIENT);
  await page.goto(`/companies/${COMPANY_SLUG}/sla`);
  const report = page.getByRole('region', { name: 'Deadlines met and missed' });
  await expect(report.getByRole('table', { name: 'Deadlines by month' })).toBeVisible();
  await report
    .getByRole('table', { name: 'Deadlines by month' })
    .getByRole('link', { name: /response deadlines? missed in / })
    .first()
    .click();
  await expect(page).toHaveURL(/outcome=response-missed/);
  await expect(page.getByRole('main')).toContainText(
    /Requests whose response deadline was missed in /,
  );
  await expect(
    page
      .getByRole('main')
      .getByRole('row')
      .filter({ hasText: `AD-${number}` }),
  ).toBeVisible();
  await signOut(page);

  await signIn(page, SUPPORT_STAFF);
  await page.goto('/dashboard');
  await page
    .getByRole('main')
    .getByRole('link', { name: /^Reports/ })
    .click();
  await expect(page).toHaveURL('/admin/reports');
  await expect(page.getByRole('heading', { level: 1, name: 'Reports' })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Report sections' })
    .getByRole('link', { name: 'SLAs' })
    .click();
  await expect(page).toHaveURL('/admin/reports/slas');
  await expect(page.getByRole('region', { name: 'Deadlines met and missed' })).toContainText(
    'Totals by request type',
  );
});
