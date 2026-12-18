/**
 * @file End-to-end tests for the emails about a project's tasks (decision
 * 0091), each in a project of the spec's own: a comment reaches the other
 * person on the task, whose email's link signs them in on a browser of
 * their own and opens the task at the comment; assigning someone tells them
 * so; and a person who turned "Emails about tasks" off on their Preferences
 * hears of nothing. Projects are turned off again afterwards.
 */
import { randomUUID } from 'node:crypto';

import type { Browser, Page } from '@playwright/test';

import {
  createCompany,
  removeProject,
  setProjects,
  storePerson,
  storeProject,
  storeProjectAccess,
  storeProjectMember,
  storeTask,
  storeTaskAssignee,
} from './support/db';
import { SUPPORT_STAFF } from './support/fixtures';
import {
  clickLinkInEmail,
  freshAddress,
  markdownEditor,
  randomClientIp,
  settingRow,
  signIn,
  toasts,
} from './support/helpers';
import {
  countEmails,
  emailsAbout,
  linkIn,
  waitForEmailAbout,
  waitForNewEmail,
} from './support/outbox';
import { expect, test, type PutBack } from './support/test';

/** The password of the people this spec stores. */
const PASSWORD = 'e2e-task-emails-password';

/** A Client this spec stored, signed in on a browser of their own. */
interface SignedInClient {
  /** Their name. */
  name: string;
  /** Their email address. */
  email: string;
  /** Their page. */
  page: Page;
}

/**
 * A Client of a company, stored and signed in on a browser of their own.
 *
 * @param browser - The browser.
 * @param companyId - Their company.
 * @param name - Their name.
 * @returns Who they are, and their page.
 */
async function clientAt(
  browser: Browser,
  companyId: string,
  name: string,
): Promise<SignedInClient> {
  const person = { name, email: freshAddress('task-emails'), password: PASSWORD };
  await storePerson(person, companyId, 'client');
  // A client address of its own, so the sign-ins of this spec's people don't share limits.
  const page = await (
    await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': randomClientIp() } })
  ).newPage();
  await signIn(page, person);
  return { name, email: person.email, page };
}

/**
 * A project of its own that a company works on, with a task, a Client who
 * works on it and a colleague of theirs, both signed in.
 *
 * @param browser - The browser.
 * @param putBack - Registers a step that undoes a change when the test ends.
 * @returns The task's number with its key and unique title, and the two people.
 */
async function projectWithTask(
  browser: Browser,
  putBack: PutBack,
): Promise<{
  reference: string;
  title: string;
  worker: SignedInClient;
  colleague: SignedInClient;
}> {
  const suffix = randomUUID().slice(0, 8);
  const key = `E${suffix.slice(0, 6).toUpperCase()}`;
  const title = `Task emails ${suffix}`;
  putBack(() => setProjects(false));
  putBack(() => removeProject(key));
  await setProjects(true);
  await storeProject({ key, name: `Adiutor Tests Task Emails ${suffix}` });
  await storeProjectMember(key, SUPPORT_STAFF.email);
  const companyId = await createCompany({
    name: `Adiutor Tests Task Emails ${suffix}`,
    slug: `adiutor-tests-task-emails-${suffix}`,
  });
  await storeProjectAccess(key, companyId, 'work');
  const worker = await clientAt(browser, companyId, `Worker ${suffix}`);
  const colleague = await clientAt(browser, companyId, `Colleague ${suffix}`);
  const reference = await storeTask(key, { title });
  return { reference, title, worker, colleague };
}

/**
 * Writes a comment on a task's page.
 *
 * @param page - The writer's page.
 * @param reference - The task's number with its key.
 * @param text - The comment.
 */
async function comment(page: Page, reference: string, text: string): Promise<void> {
  await page.goto(`/tasks/${reference}`);
  await (await markdownEditor(page, 'Your comment')).fill(text);
  await page.getByRole('button', { name: 'Add comment' }).click();
  await expect(toasts(page)).toContainText('Comment added.');
}

test('a comment reaches the other person on the task, whose link signs them in at it', async ({
  browser,
  putBack,
}) => {
  test.setTimeout(120_000);
  const { reference, title, worker, colleague } = await projectWithTask(browser, putBack);
  await storeTaskAssignee(reference, colleague.email);

  await comment(worker.page, reference, 'Is the photo final?');
  const email = await waitForEmailAbout(colleague.email, title);
  expect(email.text).toContain('Is the photo final?');
  // Nothing goes to whoever wrote it.
  expect(await emailsAbout(worker.email, title)).toHaveLength(0);

  // On a browser of its own, signed out: the link signs the colleague in and opens the comment.
  const context = await browser.newContext({
    extraHTTPHeaders: { 'X-Forwarded-For': randomClientIp() },
  });
  putBack(() => context.close());
  const page = await context.newPage();
  await clickLinkInEmail(page, linkIn(email));
  await expect(page).toHaveURL(new RegExp(`/tasks/${reference}(\\?.*)?#comment-`));
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Activity' })).toContainText('Is the photo final?');
  await page.goto('/account');
  await expect(page.getByRole('region', { name: 'Profile' })).toContainText(colleague.name);
});

test('assigning someone tells them so by email', async ({ browser, putBack }) => {
  test.setTimeout(120_000);
  const { reference, title, worker, colleague } = await projectWithTask(browser, putBack);

  await worker.page.goto(`/tasks/${reference}`);
  await worker.page
    .getByRole('region', { name: 'Details' })
    .getByRole('button', { name: 'Change assignees' })
    .click();
  const assign = worker.page.getByRole('dialog', { name: 'Change who’s assigned' });
  await assign.getByRole('checkbox', { name: colleague.name, exact: true }).check();
  await assign.getByRole('button', { name: 'Save assignees' }).click();
  await expect(toasts(worker.page)).toContainText('Assignees saved.');

  const email = await waitForEmailAbout(colleague.email, title);
  expect(email.text).toContain(`${worker.name} assigned this task to you.`);
  expect(await emailsAbout(worker.email, title)).toHaveLength(0);
});

test('someone who turned off emails about tasks hears of no comment', async ({
  browser,
  putBack,
}) => {
  test.setTimeout(120_000);
  const { reference, title, worker, colleague } = await projectWithTask(browser, putBack);
  await storeTaskAssignee(reference, colleague.email);
  await storeTaskAssignee(reference, SUPPORT_STAFF.email);

  await colleague.page.goto('/account/preferences#emails');
  const row = settingRow(colleague.page, 'Emails about tasks');
  await row.getByRole('button', { name: 'Turn off' }).click();
  await colleague.page
    .getByRole('alertdialog', { name: 'Turn off emails about tasks?' })
    .getByRole('button', { name: 'Turn off' })
    .click();
  await expect(toasts(colleague.page)).toContainText('Emails about tasks turned off.');
  await expect(row).toContainText('Off');

  const before = await countEmails(SUPPORT_STAFF.email);
  await comment(worker.page, reference, 'Anyone there?');
  // The staff member on the task hears of it, which is sent in the same run as anyone else's.
  await waitForNewEmail(SUPPORT_STAFF.email, before);
  await waitForEmailAbout(SUPPORT_STAFF.email, title);
  expect(await emailsAbout(colleague.email, title)).toHaveLength(0);

  // Put back: on again.
  await row.getByRole('button', { name: 'Turn on' }).click();
  await expect(toasts(colleague.page)).toContainText('Emails about tasks turned on.');
  await expect(row).toContainText('On');
});
