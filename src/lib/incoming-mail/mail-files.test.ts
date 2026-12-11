/**
 * @file Tests for which parts of an emailed reply are its files: attached
 * files and images shown above the marker line, never an image shown only in
 * the quoted email or in a signature the mail app marks, a part that signs
 * the mail or a part without a name; and for the names and placeholders of
 * those files.
 */
import { describe, expect, it } from 'vitest';

import cpuTimeOf from '../../../tests/cpu-time';
import { ATTACHMENT_NAME_MAX_LENGTH } from '../requests';
import {
  isReplyFile,
  leftOutFiles,
  MAX_LEFT_OUT_NAMES,
  mailFileName,
  mailHtmlImages,
  markerIndexInHtml,
  withoutImagePlaceholders,
} from './mail-files';

/** A mail's HTML, lowercase: a reply with an image, above the quoted email with another. */
const HTML =
  '<p>see below</p><img src="cid:shot@adiutor.test"><blockquote><p>##- reply above this line to answer -##</p><img src="cid:logo@adiutor.test"></blockquote>';

describe('markerIndexInHtml', () => {
  it('finds the marker line, and no line whose ends are far apart', () => {
    expect(markerIndexInHtml(HTML)).toBe(HTML.indexOf('##-'));
    expect(markerIndexInHtml('<p>no marker</p>')).toBe(-1);
    expect(markerIndexInHtml(`##-${'x'.repeat(2000)}-##`)).toBe(-1);
    expect(markerIndexInHtml('##- open only')).toBe(-1);
  });
});

describe('mailHtmlImages', () => {
  it('notes where the HTML first shows each of the mail’s images, and nothing else', () => {
    const html = `${HTML}<div style="background:url(cid:shot@adiutor.test)"></div><img src="cid:other@adiutor.test">`;
    const images = mailHtmlImages(html, ['shot@adiutor.test', 'logo@adiutor.test']);

    expect(images.shown).toEqual(
      new Map([
        ['shot@adiutor.test', HTML.indexOf('cid:shot')],
        ['logo@adiutor.test', HTML.indexOf('cid:logo')],
      ]),
    );
    expect(images.marker).toBe(markerIndexInHtml(HTML));
  });

  it('reads an address in an escaped style and one URL-encoded, and one that doesn’t decode', () => {
    const html = [
      '<div style="background:url(&quot;cid:style@adiutor.test&quot;)"></div>',
      '<img src="cid:photo%40adiutor.test">',
      '<img src="cid:odd%zz@adiutor.test">',
    ].join('');
    const images = mailHtmlImages(html, [
      'style@adiutor.test',
      'photo@adiutor.test',
      'odd%zz@adiutor.test',
    ]);

    expect([...images.shown.keys()]).toEqual([
      'style@adiutor.test',
      'photo@adiutor.test',
      'odd%zz@adiutor.test',
    ]);
  });

  it('finds where a signature the mail app marks starts, and no mark written as text', () => {
    const marks = [
      '<div class="gmail_signature" data-smartmail="gmail_signature">',
      '<div id="signature" class="elementtoproof">',
      '<a name="_mailautosig">',
      '<pre class="moz-signature" cols="72">',
    ];
    for (const mark of marks) {
      const html = `<p>thanks</p>${mark}<img src="cid:logo@adiutor.test">`;
      const { signature } = mailHtmlImages(html, ['logo@adiutor.test']);

      expect(signature).toBe(html.indexOf(mark));
    }
    // Typed in the text, a mark is the person's words: the HTML escapes no quote there.
    expect(mailHtmlImages('<p>use id="signature" on the pad</p>', []).signature).toBe(-1);
    expect(mailHtmlImages('<p>&lt;div class="gmail_signature"&gt;</p>', []).signature).toBe(-1);
    expect(mailHtmlImages('<div id="signature-pad"></div>', []).signature).toBe(-1);
  });

  it('reads a mail of many parts and much HTML in one pass', () => {
    // A crafted mail: about 24 MB of HTML naming images, and 1,000 parts the HTML never shows.
    const html = `<p>##- reply above this line -##</p>${'<img src="cid:x@adiutor.test">'.repeat(800_000)}`;
    const parts = Array.from({ length: 1000 }, (_, index) => ({
      filename: `${index}.png`,
      contentType: 'image/png',
      related: true,
      cid: `${index}@adiutor.test`,
    }));
    const { result, ms } = cpuTimeOf(() => {
      const images = mailHtmlImages(
        html,
        parts.map((part) => part.cid),
      );
      return parts.filter((part) => isReplyFile(part, images)).length;
    });

    expect(result).toBe(1000);
    // A pass per part took over 30 seconds; one pass takes a fraction of one.
    expect(ms).toBeLessThan(3000);
  });

  it('reads HTML crafted against its searches in one pass too', () => {
    // A tag that never ends, near misses of every mark, and addresses that only look encoded.
    const crafted = [
      `<div${' class="gmail_signaturex"'.repeat(300_000)}`,
      '<p id="signaturex">'.repeat(300_000),
      `<img src="cid:${'%4'.repeat(1_000_000)}">`,
    ];
    for (const html of crafted) {
      const { result, ms } = cpuTimeOf(() => mailHtmlImages(html, ['x@adiutor.test']));

      expect(result.signature).toBe(-1);
      expect(ms).toBeLessThan(3000);
    }
  });
});

describe('isReplyFile', () => {
  const images = mailHtmlImages(HTML, ['shot@adiutor.test', 'logo@adiutor.test']);

  it('takes attached files and images shown above the marker', () => {
    expect(isReplyFile({ filename: 'log.txt', contentType: 'text/plain' }, images)).toBe(true);
    expect(
      isReplyFile(
        { filename: 'shot.png', contentType: 'image/png', related: true, cid: 'Shot@adiutor.test' },
        images,
      ),
    ).toBe(true);
  });

  it('leaves out an image shown only in the quoted email', () => {
    expect(
      isReplyFile(
        { filename: 'logo.png', contentType: 'image/png', related: true, cid: 'logo@adiutor.test' },
        images,
      ),
    ).toBe(false);
  });

  it('leaves out the images of a signature the mail app marks, above the marker or without one', () => {
    const html =
      '<p>see this</p><img src="cid:shot@adiutor.test"><div class="gmail_signature"><img src="cid:logo@adiutor.test"></div><blockquote><p>##- reply above this line to answer -##</p></blockquote>';
    const shot = {
      filename: 'shot.png',
      contentType: 'image/png',
      related: true,
      cid: 'shot@adiutor.test',
    };
    const logo = { ...shot, filename: 'image001.png', cid: 'logo@adiutor.test' };
    const signed = mailHtmlImages(html, [shot.cid, logo.cid]);

    expect(isReplyFile(shot, signed)).toBe(true);
    expect(isReplyFile(logo, signed)).toBe(false);
    expect(isReplyFile(logo, { ...signed, marker: -1 })).toBe(false);
    expect(isReplyFile(logo, { ...signed, signature: -1 })).toBe(true);
  });

  it('takes an image the HTML doesn’t show, and every one when the HTML has no marker', () => {
    const image = { filename: 'logo.png', contentType: 'image/png', related: true };

    expect(isReplyFile({ ...image, cid: 'other@adiutor.test' }, images)).toBe(true);
    expect(isReplyFile({ ...image, cid: 'logo@adiutor.test' }, { ...images, marker: -1 })).toBe(
      true,
    );
    expect(isReplyFile({ ...image, cid: 'logo@adiutor.test' }, null)).toBe(true);
  });

  it('leaves out signatures and parts without a name', () => {
    expect(
      isReplyFile({ filename: 'smime.p7s', contentType: 'application/pkcs7-signature' }, null),
    ).toBe(false);
    expect(
      isReplyFile({ filename: 'signature.asc', contentType: 'Application/PGP-Signature' }, null),
    ).toBe(false);
    expect(isReplyFile({ contentType: 'application/octet-stream' }, null)).toBe(false);
    expect(isReplyFile({ filename: ' \u0000 ', contentType: 'text/plain' }, null)).toBe(false);
  });
});

describe('mailFileName', () => {
  it('drops control and format characters and line breaks, and collapses spaces', () => {
    expect(mailFileName(' report\r\n‮fdp.exe\u0000 ')).toBe('report fdp.exe');
    expect(mailFileName('Café menu.pdf')).toBe('Café menu.pdf');
  });

  it('cuts a long name before its extension, never splitting a character', () => {
    const name = mailFileName(`${'😀'.repeat(ATTACHMENT_NAME_MAX_LENGTH)}.png`);

    expect(Array.from(name)).toHaveLength(ATTACHMENT_NAME_MAX_LENGTH);
    expect(name.endsWith('😀.png')).toBe(true);
    expect(Array.from(mailFileName('😀'.repeat(300)))).toHaveLength(ATTACHMENT_NAME_MAX_LENGTH);
  });
});

describe('withoutImagePlaceholders', () => {
  it('drops the placeholders mail apps write for the reply’s images', () => {
    const files = [
      { name: 'screenshot.png', cid: null },
      { name: 'image001.png', cid: 'image001.png@01DC6A2B.5E0F1A20' },
    ];

    expect(
      withoutImagePlaceholders(
        'See [image: screenshot.png] and [cid:image001.png@01DC6A2B.5E0F1A20]\n￼\nDone.',
        files,
      ),
    ).toBe('See  and \n\nDone.');
  });

  it('keeps text that only looks like a placeholder', () => {
    expect(withoutImagePlaceholders('[image: other.png] stays', [])).toBe(
      '[image: other.png] stays',
    );
  });
});

describe('leftOutFiles', () => {
  it('is nothing when no file was left out', () => {
    expect(leftOutFiles([], 0)).toBeNull();
  });

  it(`names the first ${MAX_LEFT_OUT_NAMES} files and counts the rest, those not looked at too`, () => {
    const files = Array.from({ length: MAX_LEFT_OUT_NAMES + 2 }, (_, index) => ({
      name: `log-${index}.txt`,
      reason: 'tooMany' as const,
    }));

    expect(leftOutFiles(files, 3)).toEqual({
      files: files.slice(0, MAX_LEFT_OUT_NAMES),
      more: 5,
    });
  });

  it('counts the files past the ones a mail is looked at for, also with none named', () => {
    expect(leftOutFiles([], 4)).toEqual({ files: [], more: 4 });
  });
});
