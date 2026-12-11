/**
 * @file Tests for the text of an emailed reply: cutting the reply out of
 * what each mail app sends (above the marker, without its quote header or a
 * signature, or the lines outside the quote when it's written under it), and
 * writing it as Markdown that shows every character as it was.
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';

import cpuTimeOf from '../../../tests/cpu-time';
import { cutReply, literalMarkdown } from './reply-text';

/** The marker line of an email, as a mail app quotes it. */
const MARKER = '##- Reply above this line to answer -##';

/** The text of the email under the marker, as quoted. */
const QUOTED_EMAIL = [
  'THE PRINTER ON THE SECOND FLOOR PRINTS BLANK PAGES',
  '',
  'AD-142 https://adiutor.test/api/auth/request-link/sign-in?token=example · Adiutor Tests',
  '',
  'Sam Support replied:',
  '',
  'Could you send a photo of the test page?',
];

/**
 * A quoted email, each line after a `>`, as most mail apps quote in plain text.
 *
 * @param lines - The lines of the email.
 * @returns The quoted lines.
 */
function quoted(lines: readonly string[]): string[] {
  return lines.map((line) => (line === '' ? '>' : `> ${line}`));
}

describe('cutReply', () => {
  it('takes what stands above the marker, without Gmail’s quote header', () => {
    const text = [
      'Here is the photo.',
      '',
      'Thanks, Casey',
      '',
      'On Thu, Dec 11, 2026 at 10:04 AM Adiutor Tests <no-reply@adiutor.test> wrote:',
      '',
      ...quoted([MARKER, '', ...QUOTED_EMAIL]),
    ].join('\n');

    expect(cutReply(text)).toBe('Here is the photo.\n\nThanks, Casey');
  });

  it('finds a quote header Gmail broke over several lines', () => {
    const text = [
      'Here is the photo.',
      '',
      'On Thu, Dec 11, 2026 at 10:04 AM Adiutor Tests <',
      'no-reply@adiutor.test> wrote:',
      '',
      ...quoted([MARKER, ...QUOTED_EMAIL]),
    ].join('\n');

    expect(cutReply(text)).toBe('Here is the photo.');
  });

  it.each([
    ['Apple Mail', 'On 11 Dec 2026, at 10:04, Adiutor Tests <no-reply@adiutor.test> wrote:'],
    ['Thunderbird', 'On 11/12/2026 10:04, Adiutor Tests wrote:'],
    ['Dutch', 'Op do 11 dec 2026 om 10:04 schreef Adiutor Tests <no-reply@adiutor.test>:'],
    ['Dutch, Apple Mail', 'Op 11 dec 2026, om 10:04 heeft Adiutor Tests het volgende geschreven:'],
    [
      'Spanish',
      'El jue, 11 dic 2026 a las 10:04, Adiutor Tests (<no-reply@adiutor.test>) escribió:',
    ],
  ])('leaves out the quote header of %s', (_app, header) => {
    const text = ['It works again.', '', header, '', ...quoted([MARKER, ...QUOTED_EMAIL])].join(
      '\n',
    );

    expect(cutReply(text)).toBe('It works again.');
  });

  it('leaves out Outlook’s block of headers above the email it quotes, in each language', () => {
    for (const [from, sent, to, subject] of [
      ['From', 'Sent', 'To', 'Subject'],
      ['Van', 'Verzonden', 'Aan', 'Onderwerp'],
      ['De', 'Enviado', 'Para', 'Asunto'],
    ]) {
      const text = [
        'It works again.',
        '',
        '________________________________',
        `${from}: Adiutor Tests <no-reply@adiutor.test>`,
        `${sent}: Thursday, December 11, 2026 10:04`,
        `${to}: Casey Client <casey@adiutor.test>`,
        `${subject}: AD-142: The printer on the second floor prints blank pages`,
        '',
        MARKER,
        ...QUOTED_EMAIL,
      ].join('\n');

      expect(cutReply(text), from).toBe('It works again.');
    }
  });

  it('leaves out a quote header that is quoted too, as Apple Mail on a phone writes it', () => {
    const text = [
      'It works again.',
      '',
      '> On 11 Dec 2026, at 10:04, Adiutor Tests <no-reply@adiutor.test> wrote:',
      '>',
      ...quoted([MARKER, ...QUOTED_EMAIL]),
    ].join('\n');

    expect(cutReply(text)).toBe('It works again.');
  });

  it('takes the lines outside the quote for a reply written under it', () => {
    const text = [
      'On Thu, Dec 11, 2026 at 10:04 AM Adiutor Tests <no-reply@adiutor.test> wrote:',
      ...quoted([MARKER, ...QUOTED_EMAIL]),
      '',
      'Here is the photo.',
    ].join('\n');

    expect(cutReply(text)).toBe('Here is the photo.');
  });

  it('keeps a mail without a marker as it is, but for what it quotes', () => {
    expect(cutReply('A new question.\n\n> An old one.')).toBe('A new question.');
    expect(cutReply('Just this.')).toBe('Just this.');
  });

  it('leaves out a signature and a phone’s “Sent from my …”', () => {
    expect(
      cutReply(
        ['Here is the photo.', '', '-- ', 'Casey Client', 'Adiutor Tests', MARKER].join('\n'),
      ),
    ).toBe('Here is the photo.');
    for (const sentFrom of [
      'Sent from my iPhone',
      'Verzonden vanaf mijn iPhone',
      'Enviado desde mi Android',
    ]) {
      expect(cutReply(['Here is the photo.', '', sentFrom, '', MARKER].join('\n'))).toBe(
        'Here is the photo.',
      );
    }
  });

  it('keeps lines that only look like part of a quote header or signature', () => {
    const text = ['On Monday it worked.', '--', 'From: the second floor', '', MARKER].join('\n');

    expect(cutReply(text)).toBe('On Monday it worked.\n--\nFrom: the second floor');
  });

  it('finds the marker in any language, by its ends', () => {
    const text = [
      'Hier is de foto.',
      '',
      '> ##- Antwoord boven deze regel om te reageren -##',
    ].join('\n');

    expect(cutReply(text)).toBe('Hier is de foto.');
  });

  it('is empty for a reply that holds nothing', () => {
    expect(cutReply(['', 'On Thu wrote:', ...quoted([MARKER, ...QUOTED_EMAIL])].join('\n'))).toBe(
      '',
    );
    // Outlook doesn't quote with ">": nothing above its marker is nothing, never the email.
    const outlook = [
      'From: Adiutor Tests <no-reply@adiutor.test>',
      'Sent: Thursday, December 11, 2026 10:04',
      'To: Casey Client <casey@adiutor.test>',
      '',
      MARKER,
      ...QUOTED_EMAIL,
    ];
    expect(cutReply(outlook.join('\n'))).toBe('');
  });

  it('keeps text that only looks like Outlook’s block of headers', () => {
    /**
     * The reply cut out of a mail with these lines above the quote. Apple Mail on a phone
     * quotes its "On … wrote:", so what stands above the quote is the reply.
     *
     * @param lines - The lines above the quote.
     * @returns The reply.
     */
    const above = (...lines: string[]) =>
      cutReply([...lines, '', ...quoted(['On Thu, Adiutor Tests wrote:', MARKER])].join('\n'));

    expect(above('Hi,', 'the build fails.', 'Details:', 'Error: ETIMEDOUT', 'Host: db1')).toBe(
      'Hi,\nthe build fails.\nDetails:\nError: ETIMEDOUT\nHost: db1',
    );
    expect(above('De printer geeft dit:', 'Foutcode: 50.4', 'Lade: 2')).toBe(
      'De printer geeft dit:\nFoutcode: 50.4\nLade: 2',
    );
    expect(above('From: the logs', 'Error: ETIMEDOUT', 'Host: db1')).toBe(
      'From: the logs\nError: ETIMEDOUT\nHost: db1',
    );
  });

  it('leaves out the line above a quote in other languages and with long names', () => {
    /**
     * A reply written above an email quoted under this line.
     *
     * @param header - The line the mail app wrote above the quote.
     * @returns The reply cut out of it.
     */
    const reply = (...header: string[]) =>
      cutReply(['Here it is.', '', ...header, ...quoted([MARKER, ...QUOTED_EMAIL])].join('\n'));

    expect(
      reply(
        'Op do 11 dec 2026 om 10:04 schreef Adiutor Service Desk <noreply@servicedesk.adiutor.test>:',
      ),
    ).toBe('Here it is.');
    expect(
      reply('Am Do., 11. Dez. 2026 um 10:04 Uhr schrieb Adiutor Tests <no-reply@adiutor.test>:'),
    ).toBe('Here it is.');
    expect(
      reply('Le jeu. 11 déc. 2026 à 10:04, Adiutor Tests <no-reply@adiutor.test> a écrit :'),
    ).toBe('Here it is.');
    // A language it doesn't know, by its shape: a short paragraph that names an address and ends in a colon.
    expect(
      reply(
        'Il giorno gio 11 dic 2026 alle ore 10:04 Adiutor Tests',
        '<no-reply@adiutor.test> ha scritto:',
      ),
    ).toBe('Here it is.');
    // Without one, an answer written under the quote is still found.
    expect(
      cutReply(
        [
          'Il giorno gio 11 dic 2026 alle ore 10:04 Adiutor Tests <no-reply@adiutor.test> ha scritto:',
          ...quoted([MARKER, ...QUOTED_EMAIL]),
          '',
          'Here it is.',
        ].join('\n'),
      ),
    ).toBe('Here it is.');
  });

  it('keeps someone’s own line that ends in a colon above a quote', () => {
    const text = ['These are the steps:', ...quoted([MARKER, ...QUOTED_EMAIL])].join('\n');

    expect(cutReply(text)).toBe('These are the steps:');
    // A mention or an address isn't the line a mail app writes: that names its author in <…>.
    expect(
      cutReply(
        [
          'Thanks!',
          '',
          '@Pat can you check this part:',
          '> The printer prints blank pages',
          '',
          'And this is fixed.',
        ].join('\n'),
      ),
    ).toBe('Thanks!\n\n@Pat can you check this part:\n\nAnd this is fixed.');
    expect(cutReply('The error says:\ncould not reach smtp@adiutor.test:\n> log')).toBe(
      'The error says:\ncould not reach smtp@adiutor.test:',
    );
  });

  it('leaves out the line Outlook draws above its block of headers, in each language', () => {
    for (const rule of [
      '-----Original Message-----',
      '-----Oorspronkelijk bericht-----',
      '-----Mensaje original-----',
    ]) {
      const text = [
        'Thanks, that works.',
        '',
        rule,
        'From: Adiutor Tests <no-reply@adiutor.test>',
        'Sent: Thursday, December 11, 2026 10:04',
        'To: Casey Client <casey@adiutor.test>',
        'Subject: AD-142',
        '',
        MARKER,
        ...QUOTED_EMAIL,
      ].join('\n');

      expect(cutReply(text)).toBe('Thanks, that works.');
    }
    // The new Outlook in Spanish writes "Enviado el:", and leaves out "Para:" for a list.
    const spanish = [
      'Gracias.',
      '',
      '________________________________',
      'De: Adiutor Tests <no-reply@adiutor.test>',
      'Enviado el: jueves, 11 de diciembre de 2026 10:04',
      'Asunto: AD-142',
      '',
      MARKER,
    ].join('\n');
    expect(cutReply(spanish)).toBe('Gracias.');
  });

  it('cuts a long mail that keeps starting quotes quickly', () => {
    const text = 'a\n>\n'.repeat(250_000);

    const { result, ms } = cpuTimeOf(() => cutReply(text));

    expect(result.split('\n')).toHaveLength(250_000);
    expect(ms).toBeLessThan(2000);
  });

  it('cuts a mail whose long line stands above many quotes quickly', () => {
    // Every quote is looked at, but the long line above them only once, and not by every pattern.
    const looksLikeAHeader = `${'schreef '.repeat(12_500)}\n${'>\n\n'.repeat(10_000)}`;
    const long = `${'a'.repeat(200_000)}\n${'>\n\n'.repeat(133_000)}`;

    const first = cpuTimeOf(() => cutReply(looksLikeAHeader));
    const second = cpuTimeOf(() => cutReply(long));

    expect(first.result).toBe('schreef '.repeat(12_500).trim());
    expect(second.result).toBe('a'.repeat(200_000));
    expect(first.ms + second.ms).toBeLessThan(2000);
  });

  it('keeps the answers written between the lines it quotes', () => {
    const text = [
      'On Thu, Dec 11, 2026 at 10:04 AM Adiutor Tests <no-reply@adiutor.test> wrote:',
      ...quoted([MARKER, 'Is it the printer upstairs?']),
      '',
      'Yes, that one.',
      '',
      '> And since when?',
      '',
      'Since Friday.',
    ].join('\n');

    expect(cutReply(text)).toBe('Yes, that one.\n\nSince Friday.');
  });
});

describe('literalMarkdown', () => {
  it('makes every punctuation mark literal, so nothing becomes formatting', () => {
    expect(literalMarkdown('# Not a heading\n* not a list\n1. not numbered\n**not bold**')).toBe(
      '\\# Not a heading\n\\* not a list\n1\\. not numbered\n\\*\\*not bold\\*\\*',
    );
    expect(literalMarkdown('<b>no HTML</b> & no &amp; entity')).toBe(
      '\\<b\\>no HTML\\<\\/b\\> \\& no \\&amp\\; entity',
    );
  });

  it('keeps every line break, and leaves out the spaces a line starts with', () => {
    expect(literalMarkdown('One\nTwo\n\n    Not code')).toBe('One\nTwo\n\nNot code');
  });

  it('links whole web addresses as a reply on the page would, and nothing else', () => {
    expect(literalMarkdown('See https://adiutor.test/docs/a_b, or www.adiutor.test.')).toBe(
      'See <https://adiutor.test/docs/a_b>\\, or www\\.adiutor\\.test\\.',
    );
  });

  it('never writes a mention, not even in an address', () => {
    const marker = '[@Sam](mention:abcdefghijklmnopqrstuv)';

    expect(literalMarkdown(marker)).not.toContain(marker);
    expect(literalMarkdown(`https://adiutor.test/${marker}`)).not.toContain(marker);
    expect(literalMarkdown(`https://adiutor.test/${marker}`)).not.toContain('<https');
  });
});
