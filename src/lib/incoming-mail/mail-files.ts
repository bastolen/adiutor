/**
 * @file Which parts of an emailed reply are its files, and why one can be
 * left out (decision 0072): the files the person attached, and the images
 * shown in what they wrote above the email's marker line (a photo, a pasted
 * screenshot), never an image shown only in the quoted email or in a
 * signature the mail app marks (a logo), a part that signs or encrypts the
 * mail, or a part without a name. Pure, so it's tested without a mailbox.
 */
import { ATTACHMENT_NAME_MAX_LENGTH } from '../requests';
import { REPLY_MARKER_CLOSE, REPLY_MARKER_OPEN } from './marker';
import type { ReplyRefusal } from './outcomes';

/**
 * The most files of one mail that are looked at: a reply holds far fewer,
 * and one past these counts as past the files a reply may have.
 */
export const MAX_MAIL_FILES = 50;

/**
 * Why a file of an emailed reply was left out while the reply was added,
 * which its person is told:
 *
 * - `off`: files can't be added to requests (attaching is off, or there's no storage);
 * - `type`: its type can't be added;
 * - `notItsType`: it isn't the kind of file its name says;
 * - `tooLarge`: it's over the size a file may be;
 * - `empty`: it's empty;
 * - `tooMany`: the reply had more files than a text may have;
 * - `limit`: they uploaded too many files this hour or today;
 * - `lost`: a held mail's file (decision 0075) was no longer in the storage
 *   when its person confirmed the mail (the storage was changed meanwhile).
 */
export const FILE_LEFT_OUT_REASONS = [
  'off',
  'type',
  'notItsType',
  'tooLarge',
  'empty',
  'tooMany',
  'limit',
  'lost',
] as const;

/** Why a file of an emailed reply was left out. */
export type FileLeftOutReason = (typeof FILE_LEFT_OUT_REASONS)[number];

/** Why a file of an emailed reply was left out, with the limit it went past when it was too large. */
export type LeftOutWhy =
  | {
      /** Why it was left out. */
      reason: Exclude<FileLeftOutReason, 'tooLarge'>;
    }
  | {
      /** It was larger than a file may be. */
      reason: 'tooLarge';
      /** The largest a file may be, in MB. */
      maximum: number;
    };

/** A file of an emailed reply that wasn't added with it, and why. */
export type LeftOutFile = LeftOutWhy & {
  /** Its name, as the mail gave it (`mailFileName`). */
  name: string;
};

/**
 * The files of an emailed reply that weren't added with it, as its person is
 * told of them: the first `MAX_LEFT_OUT_NAMES` by name, and how many more.
 */
export interface LeftOutFiles {
  /** The files named. */
  files: LeftOutFile[];
  /** How many more were left out. */
  more: number;
}

/**
 * What the notice of a reply by email tells its person: why the reply wasn't
 * added, or which of its files were left out of it.
 */
export type ReplyNoticeNews =
  | {
      /** The reply wasn't added. */
      kind: 'refused';
      /** Why. */
      reason: ReplyRefusal;
    }
  | {
      /** The reply was added, without some of its files. */
      kind: 'filesLeftOut';
      /** The files. */
      leftOut: LeftOutFiles;
    };

/** The most files left out of an emailed reply that its notice names. */
export const MAX_LEFT_OUT_NAMES = 20;

/**
 * The files left out of an emailed reply, as its notice names them.
 *
 * @param files - The files left out, in the mail's order.
 * @param unnamed - How many more were left out without being looked at (past `MAX_MAIL_FILES`).
 * @returns The first `MAX_LEFT_OUT_NAMES`, and how many more; `null` when none was left out.
 */
export function leftOutFiles(files: readonly LeftOutFile[], unnamed: number): LeftOutFiles | null {
  if (files.length === 0 && unnamed === 0) {
    return null;
  }
  return {
    files: files.slice(0, MAX_LEFT_OUT_NAMES),
    more: Math.max(0, files.length - MAX_LEFT_OUT_NAMES) + unnamed,
  };
}

/** The types of the parts that sign or encrypt a mail (S/MIME, PGP): nothing anyone attached. */
const SIGNATURE_TYPES: ReadonlySet<string> = new Set([
  'application/pkcs7-signature',
  'application/x-pkcs7-signature',
  'application/pkcs7-mime',
  'application/x-pkcs7-mime',
  'application/pgp-signature',
  'application/pgp-encrypted',
  'application/pgp-keys',
]);

/**
 * How far after the start of the marker line its end may stand in a mail's
 * HTML, in characters: its sentence, and the markup a mail app may put in it.
 */
const MARKER_HTML_SPAN = 1000;

/** A part of a mail as the parser gives it, as far as choosing its files needs. */
export interface MailPart {
  /** The file's name, when the part names one. */
  filename?: string;
  /** Its type, e.g. `image/png`. */
  contentType: string;
  /** Whether it's shown in the mail's HTML: it has a `Content-ID` inside `multipart/related`. */
  related?: boolean;
  /** Its `Content-ID`, without angle brackets, which the HTML shows it by (`cid:…`). */
  cid?: string;
}

/** The longest extension a long name keeps when it's cut, its dot included. */
const KEPT_EXTENSION_LENGTH = 16;

/**
 * A file's name as the mail gave it, safe to show and to store: without
 * control or format characters and line breaks, its spaces collapsed, at
 * most `ATTACHMENT_NAME_MAX_LENGTH` characters, a longer one cut before its
 * extension so its type stays known.
 *
 * @param name - The name the mail gave.
 * @returns The name; empty when nothing of it is left.
 */
export function mailFileName(name: string): string {
  const cleaned = name
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const characters = Array.from(cleaned);
  if (characters.length <= ATTACHMENT_NAME_MAX_LENGTH) {
    return cleaned;
  }
  const dot = cleaned.lastIndexOf('.');
  const extension =
    dot > 0 && cleaned.length - dot <= KEPT_EXTENSION_LENGTH ? Array.from(cleaned.slice(dot)) : [];
  return [...characters.slice(0, ATTACHMENT_NAME_MAX_LENGTH - extension.length), ...extension].join(
    '',
  );
}

/**
 * Where the email's marker line starts in a mail's HTML.
 *
 * @param html - The mail's HTML, lowercase.
 * @returns Its index, or `-1` when the HTML doesn't hold it (nothing of it is the quoted email).
 */
export function markerIndexInHtml(html: string): number {
  const open = html.indexOf(REPLY_MARKER_OPEN);
  if (open === -1) {
    return -1;
  }
  const close = html.indexOf(REPLY_MARKER_CLOSE, open + REPLY_MARKER_OPEN.length);
  return close !== -1 && close - open <= MARKER_HTML_SPAN ? open : -1;
}

/**
 * Where a mail's HTML shows its images, as far as choosing its files needs:
 * read in one pass over the HTML, however many parts the mail has.
 */
export interface MailHtmlImages {
  /** Where the HTML first shows each of the mail's images, by its `Content-ID`, lowercase. */
  shown: ReadonlyMap<string, number>;
  /** Where the marker line starts in the HTML, `-1` when it doesn't hold it (`markerIndexInHtml`). */
  marker: number;
  /** Where a signature the mail app marks starts in the HTML, `-1` when it has none. */
  signature: number;
}

/**
 * A `cid:` address in a mail's HTML, up to where an attribute, a CSS `url()` or an escaped
 * quote (`&quot;`, as a `url()` in a `style` attribute is written) ends it.
 */
const SHOWN_CID = /cid:([^\s"'<>)&]+)/g;

/**
 * The `Content-ID` a `cid:` address names: the address may be URL-encoded (RFC 2392, `%40` for
 * `@`), and one that doesn't decode is taken as written.
 *
 * @param written - The address after `cid:`, lowercase.
 * @returns The `Content-ID`, lowercase.
 */
function cidOf(written: string): string {
  if (!written.includes('%')) {
    return written;
  }
  try {
    return decodeURIComponent(written).toLowerCase();
  } catch {
    return written;
  }
}

/**
 * Where a mail app's signature starts in a mail's HTML, lowercase: the tag
 * that carries the mark the app writes, Gmail's and Thunderbird's class, the
 * `id` of Outlook on the web and the new Outlook, or the bookmark of Outlook
 * for Windows (Apple Mail marks none). Only in a tag: the HTML escapes no
 * `"` in text, so a mark someone typed would match anywhere else. A tag's
 * span ends at the next `<` or `>`, so a search costs the HTML's length.
 */
const SIGNATURE_START =
  /<[a-z][^<>]*\s(?:class="(?:gmail_signature|moz-signature)"|id="signature"|name="_mailautosig")/;

/**
 * Reads where a mail's HTML shows its images, in one pass over it: only the
 * images the mail has a part for are noted, so a mail whose HTML names many
 * others costs no more than its length.
 *
 * @param html - The mail's HTML, lowercase.
 * @param cids - The `Content-ID`s of the mail's parts shown in it, lowercase.
 * @returns Where each is first shown, and where the marker line starts.
 */
export function mailHtmlImages(html: string, cids: Iterable<string>): MailHtmlImages {
  const wanted = new Set(cids);
  const shown = new Map<string, number>();
  if (wanted.size > 0) {
    for (const match of html.matchAll(SHOWN_CID)) {
      const cid = match[1] === undefined ? undefined : cidOf(match[1]);
      if (cid !== undefined && wanted.has(cid) && !shown.has(cid)) {
        shown.set(cid, match.index);
      }
    }
  }
  return { shown, marker: markerIndexInHtml(html), signature: html.search(SIGNATURE_START) };
}

/**
 * Whether a place in a mail's HTML is at or after where something starts in it.
 *
 * @param place - The place.
 * @param start - Where it starts, `-1` when the HTML doesn't hold it.
 * @returns Whether the place is in it or after it.
 */
function isFrom(place: number, start: number): boolean {
  return start !== -1 && place >= start;
}

/**
 * Whether a part of a mail is a file of the reply: it has a name, doesn't
 * sign or encrypt the mail, and isn't an image the HTML first shows below the
 * marker line, in the quoted email (Outlook copies the email's images into a
 * reply), or in a signature the mail app marks (its logo comes with every
 * mail, as its text does). Any other image, one the HTML doesn't show and
 * one in a mail whose HTML has neither a marker nor a marked signature are
 * the person's own.
 *
 * @param part - The part.
 * @param images - Where the mail's HTML shows its images (`mailHtmlImages`), or `null` when it
 *   has no HTML.
 * @returns Whether it's a file of the reply.
 */
export function isReplyFile(part: MailPart, images: MailHtmlImages | null): boolean {
  if (
    mailFileName(part.filename ?? '') === '' ||
    SIGNATURE_TYPES.has(part.contentType.toLowerCase())
  ) {
    return false;
  }
  if (!part.related || !part.cid || images === null) {
    return true;
  }
  const shown = images.shown.get(part.cid.toLowerCase());
  return shown === undefined || (!isFrom(shown, images.marker) && !isFrom(shown, images.signature));
}

/** The character a mail app writes in a text where a file stood in its HTML. */
const OBJECT_REPLACEMENT = '￼';

/**
 * A reply's text without the placeholders mail apps write in the plain text
 * where an image stood in the HTML: Gmail's `[image: photo.jpg]`, Outlook's
 * `[cid:image001.png@…]` and Apple Mail's object replacement character. The
 * images themselves are the reply's files.
 *
 * @param text - The reply's text.
 * @param files - The reply's files: their names and `Content-ID`s.
 * @returns The text without them.
 */
export function withoutImagePlaceholders(
  text: string,
  files: readonly { name: string; cid: string | null }[],
): string {
  let kept = text.replaceAll(OBJECT_REPLACEMENT, '');
  for (const file of files) {
    kept = kept.replaceAll(`[image: ${file.name}]`, '');
    if (file.cid) {
      kept = kept.replaceAll(`[cid:${file.cid}]`, '');
    }
  }
  return kept;
}
