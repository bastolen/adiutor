/**
 * @file Tests for the rules for a mail that reaches the mailbox: what a
 * machine sent, and which reply address a mail answers.
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';

import { headerEndsWithin, isAutomaticMail, replyTokenOf } from './mail-rules';

/** A token, as a reply address holds it. */
const TOKEN = '0123456789abcdef0123456789abcdef';

/**
 * Headers, by their lowercase name.
 *
 * @param entries - Each header's name and value.
 * @returns The headers.
 */
function headers(...entries: [string, string][]) {
  const map = new Map<string, string[]>();
  for (const [name, value] of entries) {
    map.set(name, [...(map.get(name) ?? []), value]);
  }
  return map;
}

describe('isAutomaticMail', () => {
  it.each<[string, [string, string][]]>([
    ['an auto-reply', [['auto-submitted', 'auto-replied']]],
    ['a generated mail with parameters', [['auto-submitted', 'Auto-Generated; owner-email=x']]],
    ['bulk mail', [['precedence', 'bulk']]],
    ['an auto_reply precedence', [['precedence', 'auto_reply']]],
    ['an X-Autoreply', [['x-autoreply', 'yes']]],
    ['an X-Autorespond', [['x-autorespond', 'Out of office']]],
    ['a list’s mail', [['list-id', '<support.adiutor.test>']]],
    ['a bounce', [['return-path', '<>']]],
    ['a delivery report', [['content-type', 'multipart/report; report-type=delivery-status']]],
  ])('sets aside %s', (_kind, entries) => {
    expect(isAutomaticMail(headers(...entries))).toBe(true);
  });

  it('takes a mail a person wrote', () => {
    expect(isAutomaticMail(headers())).toBe(false);
    expect(
      isAutomaticMail(
        headers(
          ['auto-submitted', 'no'],
          ['precedence', 'first-class'],
          ['return-path', '<casey@adiutor.test>'],
          ['content-type', 'multipart/alternative; boundary="b"'],
        ),
      ),
    ).toBe(false);
  });
});

describe('replyTokenOf', () => {
  const host = 'adiutor.test';

  it('finds the token in an address the mail went to, in any case', () => {
    expect(
      replyTokenOf(
        {
          recipients: ['casey@adiutor.test', `Support+${TOKEN.toUpperCase()}@Adiutor.test`],
          answers: [],
        },
        'support@adiutor.test',
        host,
      ),
    ).toBe(TOKEN);
  });

  it('finds it in the email it answers, for a reply to the plain reply address', () => {
    expect(
      replyTokenOf(
        {
          recipients: ['support@adiutor.test'],
          answers: [`<reply.${TOKEN}@adiutor.test>`, '<request.0193a1b2@adiutor.test>'],
        },
        'support@adiutor.test',
        host,
      ),
    ).toBe(TOKEN);
  });

  it('finds none in another address, another host or a token of another shape', () => {
    /**
     * The token a mail with these addresses answers.
     *
     * @param recipients - The addresses it went to.
     * @param answers - The emails it answers.
     * @returns The token found, if any.
     */
    const none = (recipients: string[], answers: string[] = []) =>
      replyTokenOf({ recipients, answers }, 'support@adiutor.test', host);

    expect(none(['support@adiutor.test'])).toBeNull();
    expect(none([`help+${TOKEN}@adiutor.test`])).toBeNull();
    expect(none([`support+${TOKEN}@other.adiutor.test`])).toBeNull();
    expect(none([`support+${TOKEN.slice(1)}@adiutor.test`])).toBeNull();
    expect(none([`support+${TOKEN}x@adiutor.test`])).toBeNull();
    expect(none([], [`<reply.${TOKEN}@other.test>`])).toBeNull();
    expect(none([], [`<request.${TOKEN}@adiutor.test>`])).toBeNull();
  });
});

describe('headerEndsWithin', () => {
  it('finds the empty line that ends the headers, with either kind of line ending', () => {
    expect(headerEndsWithin(Buffer.from('From: a\r\nTo: b\r\n\r\nHello'))).toBe(true);
    expect(headerEndsWithin(Buffer.from('From: a\nTo: b\n\nHello'))).toBe(true);
  });

  it('finds none in a start cut inside the headers, folded lines included', () => {
    expect(headerEndsWithin(Buffer.from('From: a\r\nReceived: by x\r\n  via y\r\nTo: su'))).toBe(
      false,
    );
    expect(headerEndsWithin(Buffer.from(''))).toBe(false);
  });
});
