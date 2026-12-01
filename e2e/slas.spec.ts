/**
 * @file End-to-end tests for SLAs (decision 0061): a staff Admin adds one
 * with times per request type in its dialog, edits it, archives and restores
 * it, and sets the business hours and a closed day. What they add is removed after the tests,
 * and the business hours go back to their default, so later specs count
 * times as they expect.
 */
import { removeSlas, resetSlaCalendar, storeSla } from './support/db';
import { CLIENT_WATCHER, COMPANY_SLUG, PLATFORM_ADMIN } from './support/fixtures';
import { signIn, toasts } from './support/helpers';
import { expect, test } from './support/test';

/** The name of the SLA these tests add. */
const SLA = 'E2E Gold';

/** The name of the SLA these tests give the seeded company. */
const GIVEN = 'E2E Given';

/** The closed day these tests add, far enough ahead that nothing else counts with it. */
const CLOSED_DAY = '2031-12-25';

test.afterAll(async () => {
  await removeSlas([SLA, GIVEN]);
  await resetSlaCalendar([CLOSED_DAY]);
});

test('a staff Admin adds an SLA with times per type, edits it, and archives and restores it', async ({
  page,
}) => {
  await signIn(page, PLATFORM_ADMIN);
  await page.goto('/admin/settings/requests');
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
  await page.goto('/admin/settings/requests');
  const hours = page.getByRole('region', { name: 'Business hours' });
  await hours.getByLabel('Opens at').fill('08:30');
  await hours.getByRole('checkbox', { name: 'Friday' }).uncheck();
  await hours.getByRole('button', { name: 'Save business hours' }).click();
  await expect(toasts(page)).toContainText('Business hours saved.');
  await page.reload();
  await expect(hours.getByLabel('Opens at')).toHaveValue('08:30');
  await expect(hours.getByRole('checkbox', { name: 'Friday' })).not.toBeChecked();

  const days = page.getByRole('region', { name: 'Closed days' });
  await days.getByRole('button', { name: 'Add closed day' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a closed day' });
  await dialog.getByLabel('Date').fill(CLOSED_DAY);
  await dialog.getByRole('textbox', { name: 'Name' }).fill('E2E Christmas');
  await dialog.getByRole('button', { name: 'Add day' }).click();
  await expect(toasts(page)).toContainText('Closed day added.');
  const row = days.getByRole('row').filter({ hasText: 'E2E Christmas' });
  await expect(row).toContainText('Thu, Dec 25, 2031');

  await row.getByRole('button', { name: 'Remove' }).click();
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
  await page.getByRole('combobox', { name: 'SLA' }).click();
  await page.getByRole('option', { name: GIVEN }).click();
  await page.getByRole('button', { name: 'Save SLA' }).click();
  await expect(toasts(page)).toContainText('SLA saved.');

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
    // The people at the company never learn the names of other SLAs.
    await expect(watcher.getByRole('combobox', { name: 'SLA' })).toHaveCount(0);
  } finally {
    await watcher.close();
  }
});
