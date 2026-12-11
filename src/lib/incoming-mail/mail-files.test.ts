/**
 * @file Tests for which parts of an emailed reply are its files: attached
 * files and images shown above the marker line, never an image shown only in
 * the quoted email, a signature or a part without a name; and for the names
 * and placeholders of those files.
 */
import { describe, expect, it } from 'vitest';

import { ATTACHMENT_NAME_MAX_LENGTH } from '../requests';
import {
  isReplyFile,
  leftOutFiles,
  MAX_LEFT_OUT_NAMES,
  mailFileName,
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

describe('isReplyFile', () => {
  const marker = markerIndexInHtml(HTML);

  it('takes attached files and images shown above the marker', () => {
    expect(isReplyFile({ filename: 'log.txt', contentType: 'text/plain' }, HTML, marker)).toBe(
      true,
    );
    expect(
      isReplyFile(
        { filename: 'shot.png', contentType: 'image/png', related: true, cid: 'Shot@adiutor.test' },
        HTML,
        marker,
      ),
    ).toBe(true);
  });

  it('leaves out an image shown only in the quoted email', () => {
    expect(
      isReplyFile(
        { filename: 'logo.png', contentType: 'image/png', related: true, cid: 'logo@adiutor.test' },
        HTML,
        marker,
      ),
    ).toBe(false);
  });

  it('takes an image the HTML doesn’t show, and every one when the HTML has no marker', () => {
    const image = { filename: 'logo.png', contentType: 'image/png', related: true };

    expect(isReplyFile({ ...image, cid: 'other@adiutor.test' }, HTML, marker)).toBe(true);
    expect(isReplyFile({ ...image, cid: 'logo@adiutor.test' }, HTML, -1)).toBe(true);
    expect(isReplyFile({ ...image, cid: 'logo@adiutor.test' }, null, -1)).toBe(true);
  });

  it('leaves out signatures and parts without a name', () => {
    expect(
      isReplyFile({ filename: 'smime.p7s', contentType: 'application/pkcs7-signature' }, null, -1),
    ).toBe(false);
    expect(
      isReplyFile(
        { filename: 'signature.asc', contentType: 'Application/PGP-Signature' },
        null,
        -1,
      ),
    ).toBe(false);
    expect(isReplyFile({ contentType: 'application/octet-stream' }, null, -1)).toBe(false);
    expect(isReplyFile({ filename: ' \u0000 ', contentType: 'text/plain' }, null, -1)).toBe(false);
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
