/**
 * @file The pictures in the guide's "Working requests" section that change the seeded data: a
 * request waiting for approval after Morgan Manager sent a solution, and signing in as Casey
 * Client, as Alex Admin sees them (`shots.ts`).
 *
 * It runs after every other spec (`*.changes.spec.ts`, the last project in
 * `playwright.screenshots.config.ts`), and uses its own request ("Move the intranet to the new
 * server"), so it never touches what `using-solution.changes.spec.ts` changes.
 */
import { storageStateFor } from '../support/helpers';
import { expect, test } from '../support/test';
import {
  ALEX,
  card,
  DIALOG,
  MORGAN,
  newWindow,
  openRequest,
  openUserPage,
  shotOf,
  take,
  write,
} from './shots';

/** Two sign-ins, a solution sent and three pictures: more than the 30-second default. */
test.describe.configure({ timeout: 120_000 });

/** The seeded request the solution is sent on: in progress. */
const SOLUTION_REQUEST = 'Move the intranet to the new server';

test('a solution sent, and signing in as a user, as a staff Admin sees them', async ({
  browser,
}) => {
  const staff = await newWindow(browser, await storageStateFor(browser, MORGAN));
  await staff.goto('/requests');
  await openRequest(staff, SOLUTION_REQUEST);
  await write(
    staff,
    'Your reply',
    'The intranet runs on the new server now, and the old one is switched off. Could you check that everything you use still works?',
  );
  await staff.getByRole('button', { name: 'Send as solution' }).click();
  await expect(staff.getByRole('button', { name: 'Send as solution' })).toHaveCount(0);
  await staff.context().close();

  const page = await newWindow(browser, await storageStateFor(browser, ALEX));
  await take(page, 'staff', [
    shotOf(
      'solution-waiting',
      async (current) => {
        await current.goto('/requests');
        await openRequest(current, SOLUTION_REQUEST);
      },
      (current) => [card(current, 'Details')],
    ),
    shotOf(
      'sign-in-as',
      async (current) => {
        await openUserPage(current, 'Casey Client', '/manage');
        await current.getByRole('button', { name: 'Sign in as user' }).click();
        await expect(current.getByRole('dialog')).toBeVisible();
        await current
          .getByRole('dialog')
          .getByRole('textbox', { name: 'Reason (optional)' })
          .fill('Checking the invoice email (AD-3)');
      },
      (current) => [current.getByRole('dialog')],
      DIALOG,
    ),
    shotOf(
      'signed-in-banner',
      async (current) => {
        await current
          .getByRole('dialog')
          .getByRole('button', { name: /^Sign in as/ })
          .click();
        await expect(
          current.getByRole('region', { name: 'Signed in as someone else' }),
        ).toBeVisible();
      },
      (current) => [current.getByRole('region', { name: 'Signed in as someone else' })],
    ),
  ]);
  await page.context().close();
});
