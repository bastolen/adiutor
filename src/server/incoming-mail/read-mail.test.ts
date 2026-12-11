/**
 * @file Tests for reading a mail from the mailbox, against mails as Gmail,
 * Outlook, Apple Mail and an HTML-only mail app send them, an auto-reply and
 * a bounce: what each answers, who sent it, where it went, whether a machine
 * sent it, and the reply cut out of its text.
 * @vitest-environment node
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { cutReply, isAutomaticMail, replyTokenOf } from '@/lib/incoming-mail';

import readMail from './read-mail';

/** The token the fixtures' reply address holds. */
const TOKEN = '0123456789abcdef0123456789abcdef';

/**
 * Reads a fixture mail.
 *
 * @param name - Its file in `tests/fixtures/mail`.
 * @returns What was read from it.
 */
async function fixture(name: string) {
  return readMail(await readFile(join(process.cwd(), 'tests/fixtures/mail', name)));
}

/**
 * The reply address a mail answers, for the fixtures' reply address.
 *
 * @param mail - The mail, as read.
 * @returns Its token.
 */
function tokenOf(mail: Awaited<ReturnType<typeof readMail>>) {
  return replyTokenOf(mail, 'support@adiutor.test', 'adiutor.test');
}

describe('readMail', () => {
  it('reads a reply from Gmail: its plain text, cut above the marker', async () => {
    const mail = await fixture('gmail-reply.eml');

    expect(mail).toMatchObject({
      messageId: '<CAgmail0001@mail.adiutor.test>',
      answers: [`<reply.${TOKEN}@adiutor.test>`],
      from: 'casey@adiutor.test',
      recipients: [`support+${TOKEN}@adiutor.test`],
    });
    expect(isAutomaticMail(mail.headers)).toBe(false);
    expect(tokenOf(mail)).toBe(TOKEN);
    expect(cutReply(mail.text)).toBe(
      'Here is the photo of the test page.\n\nIt prints the top half only.',
    );
  });

  it('reads a reply from Outlook in Dutch, sent to the plain reply address', async () => {
    const mail = await fixture('outlook-reply.eml');

    expect(mail.from).toBe('Casey@Adiutor.test');
    expect(mail.recipients).toEqual(['support@adiutor.test']);
    // Found by the email it answers.
    expect(tokenOf(mail)).toBe(TOKEN);
    expect(cutReply(mail.text)).toBe('Het werkt weer, bedankt!\n\nGroet,\nCasey');
  });

  it('reads a reply from Apple Mail, its flowed lines joined, without “Sent from my iPhone”', async () => {
    const mail = await fixture('apple-mail-reply.eml');

    expect(tokenOf(mail)).toBe(TOKEN);
    expect(cutReply(mail.text)).toBe(
      'This line is long enough that Apple Mail wraps it, and format=flowed joins it again.',
    );
  });

  it('reads a mail with only HTML as text, its quote marked as quoted', async () => {
    const mail = await fixture('html-only-reply.eml');

    expect(tokenOf(mail)).toBe(TOKEN);
    expect(cutReply(mail.text)).toBe('Fixed it myself: the paper tray was empty.');
  });

  it('knows an auto-reply and a bounce for what a machine sent', async () => {
    expect(isAutomaticMail((await fixture('auto-reply.eml')).headers)).toBe(true);
    expect(isAutomaticMail((await fixture('bounce.eml')).headers)).toBe(true);
  });

  it('names no sender for a mail from several, and none for a mail from nobody', async () => {
    /**
     * A mail from this sender.
     *
     * @param from - Its From header.
     * @returns The mail's source.
     */
    const source = (from: string) =>
      Buffer.from(`From: ${from}\r\nTo: support@adiutor.test\r\nSubject: Hi\r\n\r\nText\r\n`);

    expect((await readMail(source('a@adiutor.test, b@adiutor.test'))).from).toBeNull();
    expect((await readMail(source('Undisclosed:;'))).from).toBeNull();
    expect((await readMail(source('Casey <casey@adiutor.test>'))).from).toBe('casey@adiutor.test');
    // Two From lines: the parser reads the first, a mail host may judge the other.
    expect(
      (await readMail(source('casey@adiutor.test\r\nFrom: someone@adiutor.test'))).from,
    ).toBeNull();
  });

  it('answers the email named in In-Reply-To, else the newest of References, never older ones', async () => {
    /**
     * A mail with these threading headers.
     *
     * @param headers - Its In-Reply-To and References lines.
     * @returns The mail's source.
     */
    const source = (...headers: string[]) =>
      Buffer.from(
        ['From: casey@adiutor.test', 'To: support@adiutor.test', ...headers, '', 'Text'].join(
          '\r\n',
        ),
      );
    const older = `<reply.${TOKEN}@adiutor.test>`;

    expect(
      (
        await readMail(
          source('In-Reply-To: <b@adiutor.test>', `References: ${older} <b@adiutor.test>`),
        )
      ).answers,
    ).toEqual(['<b@adiutor.test>']);
    expect((await readMail(source(`References: ${older} <c@adiutor.test>`))).answers).toEqual([
      '<c@adiutor.test>',
    ]);
    // A token further up the thread (a forwarded or copied mail carries it along) isn't found.
    expect(tokenOf(await readMail(source(`References: ${older} <c@adiutor.test>`)))).toBeNull();
    expect((await readMail(source())).answers).toEqual([]);
  });

  it('reads the addresses a mail was delivered to', async () => {
    const mail = await readMail(
      Buffer.from(
        [
          `Delivered-To: support+${TOKEN}@adiutor.test`,
          'X-Original-To: <support@adiutor.test>',
          'From: casey@adiutor.test',
          'To: undisclosed-recipients:;',
          '',
          'Text',
        ].join('\r\n'),
      ),
    );

    expect(mail.recipients).toEqual([`support+${TOKEN}@adiutor.test`, 'support@adiutor.test']);
    expect(mail.messageId).toBeNull();
  });
});
