/**
 * @file Tests for reading a mail from the mailbox, against mails as Gmail,
 * Outlook, Apple Mail and an HTML-only mail app send them, an auto-reply and
 * a bounce: what each answers, who sent it, where it went, whether a machine
 * sent it, the reply cut out of its text, and its files.
 * @vitest-environment node
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  cutReply,
  isAutomaticMail,
  MAX_MAIL_FILES,
  replyTokenOf,
  withoutImagePlaceholders,
} from '@/lib/incoming-mail';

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

/**
 * The reply a mail holds, as `takeMail` cuts it: without the mail app's
 * placeholders for its images.
 *
 * @param mail - The mail, as read.
 * @returns The reply.
 */
function replyOf(mail: Awaited<ReturnType<typeof readMail>>) {
  return withoutImagePlaceholders(cutReply(mail.text), mail.files).trim();
}

/**
 * A mail's files by name and size.
 *
 * @param mail - The mail, as read.
 * @returns Its files' names and sizes.
 */
function filesOf(mail: Awaited<ReturnType<typeof readMail>>) {
  return mail.files.map((file) => ({ name: file.name, size: file.content.byteLength }));
}

describe('readMail', () => {
  it('reads a reply from Gmail: its plain text, cut above the marker', async () => {
    const mail = await fixture('gmail-reply.eml');

    expect(mail).toMatchObject({
      messageId: '<CAgmail0001@mail.adiutor.test>',
      answers: [`<reply.${TOKEN}@adiutor.test>`],
      from: 'casey@adiutor.test',
      subject: 'Re: AD-142: The printer on the second floor prints blank pages',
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

  it('reads the files of a reply from Gmail: attached, and pasted above the line', async () => {
    const mail = await fixture('gmail-files-reply.eml');

    // The image in the quoted email (its logo) isn't the reply's.
    expect(filesOf(mail)).toEqual([
      { name: 'screenshot.png', size: 70 },
      { name: 'test-page.pdf', size: 15 },
    ]);
    expect(mail.moreFiles).toBe(0);
    expect(replyOf(mail)).toBe('Here is the error, and the test page is attached.');
  });

  it('leaves a Gmail signature’s logo out of the files, and keeps what was pasted above it', async () => {
    const mail = await fixture('gmail-signature-reply.eml');

    expect(filesOf(mail)).toEqual([{ name: 'screenshot.png', size: 70 }]);
    expect(replyOf(mail)).toBe('Here is the error.');
  });

  it('leaves an Outlook signature’s logo out of the files, and keeps the photo above it', async () => {
    const mail = await fixture('outlook-signature-reply.eml');

    expect(filesOf(mail)).toEqual([{ name: 'test-page.png', size: 70 }]);
  });

  it('reads a photo from an iPhone, shown in the reply’s text', async () => {
    const mail = await fixture('iphone-photo-reply.eml');

    expect(filesOf(mail)).toEqual([{ name: 'IMG_0002.jpeg', size: 22 }]);
    expect(replyOf(mail)).toBe('Here it is.');
  });

  it('leaves a mail’s signature and parts without a name out of its files', async () => {
    const mail = await fixture('outlook-signed-files-reply.eml');

    // An attached mail and Outlook's winmail.dat are files, which `takeMail` leaves out by type.
    expect(filesOf(mail)).toEqual([
      { name: 'winmail.dat', size: 7 },
      { name: 'Printer quote.eml', size: 134 },
    ]);
    expect(replyOf(mail)).toBe("The supplier's quote and the printer's log are attached.");
  });

  it('takes every image of a mail whose HTML holds no marker, and names files safely', async () => {
    const mail = await readMail(
      Buffer.from(
        [
          'From: casey@adiutor.test',
          'To: support@adiutor.test',
          'Content-Type: multipart/related; boundary="rel"',
          '',
          '--rel',
          'Content-Type: text/html; charset=utf-8',
          '',
          '<p>Both screens:</p><img src="cid:first@adiutor.test">',
          '--rel',
          'Content-Type: image/png',
          'Content-Disposition: inline; filename="first.png"',
          'Content-ID: <first@adiutor.test>',
          '',
          'png',
          '--rel',
          'Content-Type: image/png',
          'Content-Disposition: inline; filename="=?utf-8?Q?second=0A_=E2=80=AEgnp.png?="',
          'Content-ID: <second@adiutor.test>',
          '',
          'png',
          '--rel--',
        ].join('\r\n'),
      ),
    );

    // The second isn't shown in the HTML, so it's no image of the quote either.
    expect(mail.files.map((file) => file.name)).toEqual(['first.png', 'second gnp.png']);
    expect(mail.files.map((file) => file.cid)).toEqual([
      'first@adiutor.test',
      'second@adiutor.test',
    ]);
  });

  it(`reads the first ${MAX_MAIL_FILES} files of a mail, and counts the rest`, async () => {
    const parts = Array.from({ length: MAX_MAIL_FILES + 3 }, (_, index) =>
      [
        '--mixed',
        'Content-Type: text/plain',
        `Content-Disposition: attachment; filename="log-${index}.txt"`,
        '',
        `line ${index}`,
      ].join('\r\n'),
    );
    const mail = await readMail(
      Buffer.from(
        [
          'From: casey@adiutor.test',
          'To: support@adiutor.test',
          'Content-Type: multipart/mixed; boundary="mixed"',
          '',
          '--mixed',
          'Content-Type: text/plain',
          '',
          'The logs.',
          ...parts,
          '--mixed--',
        ].join('\r\n'),
      ),
    );

    expect(mail.files).toHaveLength(MAX_MAIL_FILES);
    expect(mail.files.at(-1)?.name).toBe(`log-${MAX_MAIL_FILES - 1}.txt`);
    expect(mail.moreFiles).toBe(3);
    expect(mail.text.trim()).toBe('The logs.');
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
