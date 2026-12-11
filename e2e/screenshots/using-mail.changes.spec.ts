/**
 * @file The picture of a held mail in the guide's "Using Adiutor" section: the page a company's
 * Admin, Avery Alpha, reaches from the email that asks whether a mail she sent to the support
 * address should be raised as a request (`/mail/<token>`, decision 0075), pictured before she
 * presses its button (`shots.ts`).
 *
 * The mail is held for her the way the incoming-mail job holds one (only the hash of its token is
 * stored, in the docs database the pictures are taken from), which adds a row to the seeded data,
 * so this file runs after every other spec (`*.changes.spec.ts`, the last project in
 * `playwright.screenshots.config.ts`). Nothing is raised: opening the page changes nothing.
 */
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';

import * as schema from '../../src/db/schema';
import { firstRow } from '../../src/lib/defined';
import { HELD_MAIL_DAYS, heldMailPath } from '../../src/lib/incoming-mail';
import { generateToken, hashToken } from '../../src/lib/sign-in/tokens';
import { storageStateFor } from '../support/helpers';
import { expect, test } from '../support/test';
import { docsDatabaseUrl } from './settings';
import { AVERY, newWindow, shotOf, take } from './shots';

/** A day in milliseconds. */
const DAY = 24 * 60 * 60 * 1000;

/** The title the held mail would be raised with, in the docs seed's voice. */
const MAIL_TITLE = 'Please add Robin to the shared calendar';

/**
 * Holds a mail from Avery for the docs database's request raising, with the files it came with,
 * as the incoming-mail job would have (decision 0075).
 *
 * @returns The path of the page its link ends on (`/mail/<token>`).
 */
async function holdMailFromAvery(): Promise<string> {
  const token = generateToken();
  const client = new Client({ connectionString: docsDatabaseUrl() });
  await client.connect();
  try {
    const db = drizzle(client, { schema });
    const person = firstRow(
      await db
        .select({ id: schema.user.id })
        .from(schema.user)
        .where(eq(schema.user.email, AVERY.email)),
      'Avery',
    );
    const held = firstRow(
      await db
        .insert(schema.heldMail)
        .values({
          userId: person.id,
          kind: 'request',
          title: MAIL_TITLE,
          body: 'Hi,\n\nRobin starts on Monday. Could you add them to the shared calendar, so they get the team’s invitations from day one?\n\nThanks,\nAvery',
          tokenHash: hashToken(token),
          heldAt: new Date(),
          expiresAt: new Date(Date.now() + HELD_MAIL_DAYS * DAY),
        })
        .returning({ id: schema.heldMail.id }),
      'the held mail',
    );
    await db
      .insert(schema.heldMailFile)
      .values({ heldMailId: held.id, name: 'team-calendar.png', size: 84_213, position: 0 });
  } finally {
    await client.end();
  }
  return heldMailPath(token);
}

test('a held mail, before its person raises it', async ({ browser }) => {
  const link = await holdMailFromAvery();
  const page = await newWindow(browser, await storageStateFor(browser, AVERY));
  await take(page, 'using', [
    shotOf(
      'held-mail',
      async (current) => {
        await current.goto(link);
        await expect(current.getByRole('button', { name: 'Raise the request' })).toBeVisible();
        await expect(current.locator('#main')).toContainText(MAIL_TITLE);
      },
      // The page's own block, as the sign-in picture frames it: the logo sits above it.
      (current) => [current.locator('#main > div')],
    ),
  ]);
  await page.context().close();
});
