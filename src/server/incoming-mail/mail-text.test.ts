/**
 * @file Unit tests for reading a mail's text as a request's text, shared by
 * replies and held mails: what's cut, cleaned and refused, and that the
 * text shows as it was written.
 */
import { describe, expect, it } from 'vitest';

import { literalMarkdown } from '@/lib/incoming-mail';
import { REQUEST_TEXT_MAX_LENGTH } from '@/lib/input-rules';

import { MAIL_TEXT_MAX_LENGTH, mailTextOf } from './mail-text';

/** The app's host in these tests. */
const HOST = 'adiutor.test';

/**
 * Reads a text without files.
 *
 * @param text - The mail's text.
 * @returns What it becomes.
 */
function read(text: string) {
  return mailTextOf({ text, files: [] }, HOST);
}

describe('mailTextOf', () => {
  it('gives the text cleaned, and Markdown that shows it as it was written', () => {
    const text = 'It *jams* on <b>every</b> page.\n\nSee [this](javascript:alert(1)).\n\n';

    expect(read(text)).toEqual({
      text: 'It *jams* on <b>every</b> page.\n\nSee [this](javascript:alert(1)).',
      body: literalMarkdown('It *jams* on <b>every</b> page.\n\nSee [this](javascript:alert(1)).'),
    });
  });

  it('cuts off a quoted email below the reply', () => {
    expect(read('Thanks, that works.\n\nOn Mon, Ann wrote:\n> The old text\n')).toMatchObject({
      text: 'Thanks, that works.',
    });
  });

  it('leaves out the placeholders a mail app writes for its pictures', () => {
    const files = [{ name: 'jam.png', cid: null, content: Buffer.from('') }];

    expect(mailTextOf({ text: 'Here [image: jam.png] it is.\n', files }, HOST)).toMatchObject({
      text: 'Here  it is.',
    });
  });

  it('finds nothing written in an empty mail or one that only quotes', () => {
    expect(read('')).toEqual({ problem: 'empty' });
    expect(read('\n \n')).toEqual({ problem: 'empty' });
    expect(read('> Only the quoted email\n')).toEqual({ problem: 'empty' });
  });

  it('refuses a text longer than a request’s, and one too long to look through', () => {
    expect(read('a'.repeat(REQUEST_TEXT_MAX_LENGTH + 1))).toEqual({ problem: 'tooLong' });
    expect(read(`a\n${' '.repeat(MAIL_TEXT_MAX_LENGTH)}`)).toEqual({ problem: 'tooLong' });
  });

  it('refuses a text whose Markdown would grow past a request’s length', () => {
    expect(read('*'.repeat(REQUEST_TEXT_MAX_LENGTH))).toEqual({ problem: 'tooLong' });
  });

  it('refuses a text that holds the link of an email that signs its reader in', () => {
    expect(
      read(`See https://${HOST}/api/auth/request-link/sign-in?token=0123 · Adiutor Tests`),
    ).toEqual({ problem: 'holdsEmail' });
  });
});
