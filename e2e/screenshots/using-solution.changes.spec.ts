/**
 * @file The solution pictures in the guide's "Using Adiutor" section: a staff member (Morgan
 * Manager) sends a reply as the solution on one of Adiutor Alpha's requests, then the notice and
 * the Deny dialog are pictured as its Admin, Avery Alpha, sees them (`shots.ts`).
 *
 * Sending the solution changes the seeded data (the request moves to Waiting for approval), so
 * this file runs after every other spec (`*.changes.spec.ts`, the last project in
 * `playwright.screenshots.config.ts`): the README's and the website's board pictures still show
 * the data as the seed has it.
 */
import type { Locator, Page } from '@playwright/test';

import { storageStateFor } from '../support/helpers';
import { expect, test } from '../support/test';
import {
  ALPHA,
  AVERY,
  card,
  DIALOG,
  MORGAN,
  newWindow,
  openRequest,
  shotOf,
  take,
  write,
} from './shots';

/** The seeded request the staff send a solution on: in progress at Adiutor Alpha. */
const SOLUTION_REQUEST = 'Checkout shows an error after paying';

test('a solution, sent by the staff and answered by the Admin', async ({ browser }) => {
  const staff = await newWindow(browser, await storageStateFor(browser, MORGAN));
  await staff.goto('/requests');
  await openRequest(staff, SOLUTION_REQUEST);
  await write(
    staff,
    'Your reply',
    'Fixed: the checkout now waits for the payment to be confirmed before it shows the receipt. Could you check it on your side?',
  );
  await staff.getByRole('button', { name: 'Send as solution' }).click();
  await expect(staff.getByRole('button', { name: 'Send as solution' })).toHaveCount(0);
  await staff.context().close();

  const page = await newWindow(browser, await storageStateFor(browser, AVERY));
  /**
   * The notice above the reply form while a solution waits for an answer.
   *
   * @param current - The page.
   * @returns The notice.
   */
  const notice = (current: Page): Locator => card(current, 'The staff proposed a solution');
  await take(page, 'using', [
    shotOf(
      'solution-notice',
      async (current) => {
        await current.goto(ALPHA);
        await openRequest(current, SOLUTION_REQUEST);
        await expect(notice(current)).toBeVisible();
      },
      (current) => [notice(current)],
    ),
    shotOf(
      'deny-solution',
      async (current) => {
        await notice(current).getByRole('button', { name: 'Deny' }).click();
        await expect(current.getByRole('dialog')).toBeVisible();
      },
      (current) => [current.getByRole('dialog')],
      DIALOG,
    ),
  ]);
  await page.context().close();
});
