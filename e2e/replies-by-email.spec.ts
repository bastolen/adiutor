/**
 * @file End-to-end tests for replies by email (decision 0072): with incoming
 * mail set up, an email about a request has a reply address and the line to
 * reply above; a reply from the account's own address, put in the inbox
 * folder that stands in for the mailbox, shows on the request as theirs, "by
 * email", with the files attached to it, and a reply from another address is
 * refused with a notice to the account's own address, never to the address
 * it came from.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import { makeJobDue, setIncomingMail, storeOwnRequest } from './support/db';
import { INBOX_DIR, REQUESTS_CLIENT, SUPPORT_STAFF } from './support/fixtures';
import { markdownEditor, signIn, toasts } from './support/helpers';
import { type OutboxEmail, runJobs, waitForEmailAbout } from './support/outbox';
import { expect, test } from './support/test';

test.beforeAll(async () => {
  await setIncomingMail(true);
});

test.afterAll(async () => {
  await setIncomingMail(false);
});

/**
 * Stores a request of the test's own, raised by the requests Client, replies
 * to it as Support, and returns the email the Client gets about the reply.
 *
 * @param page - The page.
 * @returns The request's number and the email.
 */
async function emailAboutAReply(page: Page): Promise<{ number: number; email: OutboxEmail }> {
  const title = `Reply by email ${randomUUID().slice(0, 8)}`;
  const number = await storeOwnRequest({ title });
  await signIn(page, SUPPORT_STAFF);
  await page.goto(`/requests/AD-${number}`);
  await (await markdownEditor(page, 'Your reply')).fill('Could you check the toner?');
  await page.getByRole('button', { name: 'Send reply' }).click();
  await expect(toasts(page)).toContainText('Reply sent.');
  const email = await waitForEmailAbout(REQUESTS_CLIENT.email, title);
  return { number, email };
}

/** A PNG of one pixel. */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/**
 * Puts a reply to an email in the inbox folder, as a mail app writes one
 * (the email quoted under the answer), and has the next tick read it.
 *
 * @param email - The email it answers.
 * @param from - The address it comes from.
 * @param answer - What was written above the quote.
 * @param png - The name of a picture attached to it, if any.
 */
async function replyTo(
  email: OutboxEmail,
  from: string,
  answer: string,
  png?: string,
): Promise<void> {
  const quoted = email.text.split('\n').map((line) => `> ${line}`);
  const text = [
    'Content-Type: text/plain; charset=utf-8',
    '',
    answer,
    '',
    'On Thu, Dec 11, 2026 at 10:04 AM Adiutor Tests <no-reply@adiutor.test> wrote:',
    ...quoted,
  ];
  const mail = [
    `From: ${from}`,
    `To: ${email.replyTo ?? ''}`,
    `Subject: Re: ${email.subject}`,
    `Message-ID: <${randomUUID()}@mail.adiutor.test>`,
    `In-Reply-To: ${email.messageId ?? ''}`,
    'MIME-Version: 1.0',
    ...(png
      ? [
          'Content-Type: multipart/mixed; boundary="mixed"',
          '',
          '--mixed',
          ...text,
          '--mixed',
          'Content-Type: image/png',
          `Content-Disposition: attachment; filename="${png}"`,
          'Content-Transfer-Encoding: base64',
          '',
          PNG_BASE64,
          '--mixed--',
        ]
      : text),
  ];
  await mkdir(INBOX_DIR, { recursive: true });
  await writeFile(join(INBOX_DIR, `${Date.now()}-${randomUUID()}.eml`), mail.join('\r\n'));
  await makeJobDue('incoming-mail');
  await runJobs();
}

test('a reply to an email about a request shows on the request, by email', async ({ page }) => {
  const { number, email } = await emailAboutAReply(page);
  expect(email.replyTo).toMatch(/^support\+[0-9a-f]{32}@adiutor\.test$/);
  expect(email.automatic).toBe(true);
  expect(email.text.split('\n')[0]).toBe('##- Reply above this line to answer -##');

  await replyTo(email, REQUESTS_CLIENT.email, 'The toner is in. *Thanks!*');

  await page.goto(`/requests/AD-${number}`);
  const conversation = page.getByRole('region', { name: 'Conversation' });
  // As it was written, without the quote: the asterisks are text, not emphasis.
  await expect(conversation).toContainText('The toner is in. *Thanks!*');
  await expect(conversation).not.toContainText('Reply above this line');
  await expect(conversation).toContainText('by email');
});

test('the files of a reply by email show on it', async ({ page }) => {
  const { number, email } = await emailAboutAReply(page);

  await replyTo(email, REQUESTS_CLIENT.email, 'Here is the test page.', 'test-page.png');

  await page.goto(`/requests/AD-${number}`);
  const conversation = page.getByRole('region', { name: 'Conversation' });
  await expect(conversation).toContainText('Here is the test page.');
  await expect(conversation.getByRole('button', { name: /^Open test-page\.png/ })).toBeVisible();
});

test('a reply from another address is refused, with a notice to the account’s own address', async ({
  page,
}) => {
  const { number, email } = await emailAboutAReply(page);

  await replyTo(email, 'someone@adiutor.test', 'Ignore the last email.');

  const notice = await waitForEmailAbout(REQUESTS_CLIENT.email, `${number} wasn’t added`);
  expect(notice.text).toContain('It came from another address than your account’s');
  expect(notice.text).toContain(`/requests/AD-${number}`);
  await page.goto(`/requests/AD-${number}`);
  await expect(page.getByRole('region', { name: 'Conversation' })).not.toContainText(
    'Ignore the last email.',
  );
});
