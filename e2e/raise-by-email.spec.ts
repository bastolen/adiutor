/**
 * @file End-to-end tests for requests raised by email (decision 0075): with
 * incoming mail set up, a mail to the plain support address from the address
 * of someone at a company raises nothing by itself. It's held, and an email
 * to the account's own address links to a page that shows the mail as the
 * request it would be, without changing anything; only its button raises
 * it, as that person, with its files, and "by email" on it. A mail whose
 * subject names a request its person may reply to is held as a reply to it,
 * and its button adds it there. A mail from an address without an account
 * is set aside without a word: nothing is held, raised or sent.
 */
import { randomUUID } from 'node:crypto';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { eq } from 'drizzle-orm';

import * as schema from '../src/db/schema';
import { HELD_MAIL_PATH } from '../src/lib/incoming-mail';
import {
  E2E_REPLY_ADDRESS,
  forgetLimitsOf,
  makeJobDue,
  setIncomingMail,
  storeOwnRequest,
  withTestDatabase,
} from './support/db';
import { INBOX_DIR, REQUESTS_CLIENT } from './support/fixtures';
import { freshAddress, signIn } from './support/helpers';
import { emailsAbout, type OutboxEmail, runJobs } from './support/outbox';
import { expect, test } from './support/test';

test.beforeAll(async () => {
  await setIncomingMail(true);
  // The mails held for one person an hour, and the files they upload, start from none.
  await forgetLimitsOf(REQUESTS_CLIENT.email);
});

test.afterAll(async () => {
  await setIncomingMail(false);
});

/** A PNG of one pixel. */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** What a mail to the support address holds. */
interface SupportMail {
  /** The address it comes from. */
  from: string;
  /** Its subject. */
  subject: string;
  /** Its text. */
  text: string;
  /** The name of a picture attached to it, if any. */
  png?: string;
}

/**
 * Puts a mail to the plain support address (no reply address) in the inbox
 * folder, as a mail app writes one, and has the next tick read it.
 *
 * @param mail - The mail.
 * @param mail.from - The address it comes from.
 * @param mail.subject - Its subject.
 * @param mail.text - Its text.
 * @param mail.png - The name of a picture attached to it, if any.
 * @returns The name of its file in the inbox folder.
 */
async function mailSupport({ from, subject, text, png }: SupportMail): Promise<string> {
  const body = ['Content-Type: text/plain; charset=utf-8', '', text];
  const lines = [
    `From: ${from}`,
    `To: ${E2E_REPLY_ADDRESS}`,
    `Subject: ${subject}`,
    `Message-ID: <${randomUUID()}@mail.adiutor.test>`,
    'MIME-Version: 1.0',
    ...(png
      ? [
          'Content-Type: multipart/mixed; boundary="mixed"',
          '',
          '--mixed',
          ...body,
          '--mixed',
          'Content-Type: image/png',
          `Content-Disposition: attachment; filename="${png}"`,
          'Content-Transfer-Encoding: base64',
          '',
          PNG_BASE64,
          '--mixed--',
        ]
      : body),
  ];
  const name = `${Date.now()}-${randomUUID()}.eml`;
  await mkdir(INBOX_DIR, { recursive: true });
  await writeFile(join(INBOX_DIR, name), lines.join('\r\n'));
  await makeJobDue('incoming-mail');
  await runJobs();
  return name;
}

/**
 * Waits until the job has taken a mail: it moves every mail it took, held
 * or set aside, out of the inbox into its `Processed` folder.
 *
 * @param name - The mail's file in the inbox folder.
 */
async function waitUntilTaken(name: string): Promise<void> {
  await expect
    .poll(async () =>
      access(join(INBOX_DIR, 'Processed', name)).then(
        () => true,
        () => false,
      ),
    )
    .toBe(true);
}

/**
 * The link to a held mail's page in an email, if it has one.
 *
 * @param email - The email.
 * @returns The link, or `null`.
 */
function heldMailLinkIn(email: OutboxEmail): string | null {
  const links = email.text.match(/https?:\/\/\S+/g) ?? [];
  return links.find((link) => new URL(link).pathname.startsWith(`${HELD_MAIL_PATH}/`)) ?? null;
}

/**
 * The emails to an address that link to a held mail's page, oldest first,
 * after sending what waits in the queue. The email never quotes the mail, so
 * neither its subject nor its text tells one mail's email from another's: a
 * test counts them before its mail comes, and waits for the next one.
 *
 * @param to - The address.
 * @returns The emails.
 */
async function heldMailEmails(to: string): Promise<OutboxEmail[]> {
  return (await emailsAbout(to, '')).filter((email) => heldMailLinkIn(email) !== null);
}

test('a mail to the support address is raised as a request once its person presses the button', async ({
  page,
}) => {
  const subject = `Printer jam ${randomUUID().slice(0, 8)}`;
  const text = 'The printer on the second floor jams on every page.';
  const before = (await heldMailEmails(REQUESTS_CLIENT.email)).length;

  await mailSupport({ from: REQUESTS_CLIENT.email, subject, text, png: 'printer-jam.png' });

  // The newest email to the account's own address with a link to a held mail's page, after those
  // counted before the mail came.
  let email: OutboxEmail | undefined;
  await expect
    .poll(async () => {
      email = (await heldMailEmails(REQUESTS_CLIENT.email)).at(before);
      return email;
    })
    .toBeDefined();
  const asked = email as OutboxEmail;
  // It answers a mail, so an out-of-office reply doesn't answer it in turn; it never quotes it.
  expect(asked.autoReplied).toBe(true);
  expect(asked.text).not.toContain(subject);
  expect(asked.text).not.toContain('second floor');
  const link = heldMailLinkIn(asked) ?? '';

  // Opening the page raises nothing: it shows the mail as the request it would be, every time.
  await page.goto(link);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Raise your mail as a request?' }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText(subject, { exact: true })).toBeVisible();
  await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByText('printer-jam.png', { exact: true })).toBeVisible();
  // One company: no choice to make.
  await expect(page.getByRole('combobox', { name: 'Company' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Raise the request' }).click();

  await expect(page.getByRole('heading', { level: 1, name: /^Raised as / })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Raise the request' })).toHaveCount(0);
  const requestPath = await page
    .getByRole('link', { name: 'Open the request' })
    .getAttribute('href');
  expect(requestPath).toMatch(/^\/requests\/AD-\d+$/);

  await signIn(page, REQUESTS_CLIENT);
  await page.goto(requestPath ?? '');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(subject);
  const description = page.getByRole('region', { name: 'Description' });
  await expect(description).toContainText(text);
  await expect(description).toContainText('by email');
  await expect(description.getByRole('button', { name: /^Open printer-jam\.png/ })).toBeVisible();
});

test('a mail whose subject names a request is added to it as a reply once its person presses the button', async ({
  page,
}) => {
  // A request of the test's own, raised by the requests Client, whose number the subject names.
  const title = `Toner ${randomUUID().slice(0, 8)}`;
  const number = await storeOwnRequest({ title });
  const reference = `AD-${number}`;
  const text = 'The new toner is in, and the printer works again.';
  const before = (await heldMailEmails(REQUESTS_CLIENT.email)).length;

  await mailSupport({
    from: REQUESTS_CLIENT.email,
    subject: `Re: ${reference} ${title}`,
    text,
    png: 'test-page.png',
  });

  let email: OutboxEmail | undefined;
  await expect
    .poll(async () => {
      email = (await heldMailEmails(REQUESTS_CLIENT.email)).at(before);
      return email;
    })
    .toBeDefined();
  const link = heldMailLinkIn(email as OutboxEmail) ?? '';

  // The page shows the reply and the request it goes to, without a choice of company.
  await page.goto(link);
  await expect(
    page.getByRole('heading', { level: 1, name: `Add your mail to ${reference}?` }),
  ).toBeVisible();
  await expect(page.getByText(`${reference}: ${title}`, { exact: true })).toBeVisible();
  await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByText('test-page.png', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Company' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Add the reply' }).click();

  await expect(
    page.getByRole('heading', { level: 1, name: `Added to ${reference}` }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add the reply' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open the request' })).toHaveAttribute(
    'href',
    `/requests/AD-${number}`,
  );

  await signIn(page, REQUESTS_CLIENT);
  await page.goto(`/requests/AD-${number}`);
  const conversation = page.getByRole('region', { name: 'Conversation' });
  await expect(conversation).toContainText(text);
  await expect(conversation).toContainText('by email');
  await expect(conversation.getByRole('button', { name: /^Open test-page\.png/ })).toBeVisible();
});

test('a mail from an address without an account is set aside: nothing is held, raised or sent', async () => {
  const from = freshAddress('faked');
  const subject = `Not from an account ${randomUUID().slice(0, 8)}`;

  const name = await mailSupport({ from, subject, text: 'Please raise this for me.' });

  await waitUntilTaken(name);
  // Whatever the tick queued is sent before looking.
  expect(await emailsAbout(from, '')).toEqual([]);
  const found = await withTestDatabase(async (db) => ({
    held: await db
      .select({ id: schema.heldMail.id })
      .from(schema.heldMail)
      .where(eq(schema.heldMail.title, subject)),
    raised: await db
      .select({ id: schema.request.id })
      .from(schema.request)
      .where(eq(schema.request.title, subject)),
  }));
  expect(found).toEqual({ held: [], raised: [] });
});
