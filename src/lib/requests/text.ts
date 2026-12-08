/**
 * @file The text of a request: cleaning what people type into a description
 * or a reply, knowing the addresses of the staff's pages (which a text the
 * company reads never links to), finding the web addresses in a plain
 * text so they can be shown as links, and where an address written out in a
 * Markdown text may start and links to by itself. A plain text is stored as typed, and
 * shown with its line breaks. Taking links to the staff's pages out of a
 * text that's saved reads its Markdown, so it's on the server
 * (`src/server/requests/staff-links.ts`); where a text is too costly to read
 * that way, or is shown as it was written, a rule that reads no Markdown
 * keeps only their labels (`staffLinksAsLabels` in `./staff-link-labels.ts`).
 */
import { HIDDEN_CHARACTER, withoutControlCharacters } from '../character-rules';

/** Every way a line can end, including the Unicode line and paragraph separators. */
const LINE_BREAKS = /\r\n|[\r\u{2028}\u{2029}]/gu;

/**
 * Every character that hides or reorders text ({@link HIDDEN_CHARACTER}), to
 * remove them all, but for the line and paragraph separators, which end a line.
 */
const HIDDEN_CHARACTERS = new RegExp(`(?![\\u{2028}\\u{2029}])${HIDDEN_CHARACTER.source}`, 'gu');

/**
 * A text without the characters nobody can see: control characters, other
 * than tabs and the ends of lines, invisible characters and text direction
 * marks. The editor takes them out before it writes a text too, as what
 * stands next to formatting decides how it's written.
 *
 * @param text - The text.
 * @returns The text without them.
 */
export const withoutHiddenCharacters = (text: string) =>
  withoutControlCharacters(text.replace(HIDDEN_CHARACTERS, ''), '', '\t\n\r');

/**
 * Cleans a text of several lines, as a form sent it: every line ending
 * becomes a line break, and characters nobody can see
 * ({@link withoutHiddenCharacters}) are dropped. People paste text
 * that carries such characters without knowing; removing them is kinder than
 * refusing the text for something they can't find.
 *
 * @param value - The text as it was typed or pasted.
 * @returns The text, trimmed, with only line breaks and tabs as control characters.
 */
export function cleanMultilineText(value: string): string {
  return withoutHiddenCharacters(value.replace(LINE_BREAKS, '\n')).trim();
}

/** A piece of a text: plain text, or a web address to show as a link. */
export interface TextPart {
  /** The piece as it was written. */
  text: string;
  /** Where it links to, or `null` for plain text. */
  href: string | null;
}

/** A web address with its scheme, up to the next space, quote or angle bracket. */
const WEB_ADDRESS = /https?:\/\/[^\s<>"'`]+/gi;

/**
 * The longest address a plain text links: a longer one stays text. No page
 * people share has an address this long (2,048 characters has long been the
 * most that browsers and search engines take), so a longer one is only a
 * way to make a text slow to show, page after page and email after email.
 * A link written in Markdown is read by the Markdown renderer instead.
 */
export const LINKED_ADDRESS_MAX_LENGTH = 2048;

/**
 * What may follow a web address without being part of it: the punctuation
 * that ends or pauses a sentence (also the ellipsis and the full-width marks
 * of Chinese and Japanese), and the quotation marks that close what the
 * address was quoted in (”, ’, » and ›; the straight ones never get into an
 * address, see {@link WEB_ADDRESS}). Each is a single UTF-16 unit, so an
 * address is read one unit at a time.
 */
const TRAILING_PUNCTUATION: ReadonlySet<string> = new Set('.,;:!?…。、！？”’»›');

/** A closing bracket and the bracket that opens it, also the full-width and corner ones. */
const BRACKETS: ReadonlyMap<string, string> = new Map([
  [')', '('],
  [']', '['],
  ['}', '{'],
  ['）', '（'],
  ['」', '「'],
  ['』', '『'],
]);

/**
 * Takes the punctuation off the end of a web address that belongs to the
 * sentence around it: full stops, commas and closing quotation marks, and a
 * closing bracket the address didn't open itself. Brackets are counted, not
 * looked for: "(see https://adiutor.dev/wiki/Printer_(office))" ends with
 * two closing brackets and opened one, so the last one is the sentence's and
 * the one before it stays.
 *
 * It reads the address once to count its characters, and once backwards from
 * its end, so its time grows in proportion to the address's length, also
 * for one that ends in a long run of punctuation and closing brackets.
 *
 * @param address - The address as it was matched.
 * @returns The address without that punctuation.
 */
function withoutTrailingPunctuation(address: string): string {
  const counts = new Map<string, number>();
  for (let at = 0; at < address.length; at += 1) {
    const char = address.charAt(at);
    counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  let end = address.length;
  let tookBracket = true;
  while (tookBracket) {
    while (end > 0 && TRAILING_PUNCTUATION.has(address.charAt(end - 1))) {
      end -= 1;
    }
    const last = address.charAt(end - 1);
    const opening = BRACKETS.get(last);
    const closed = counts.get(last) ?? 0;
    // One closing bracket at a time, so each is weighed against what's left of the address.
    tookBracket = opening !== undefined && closed > (counts.get(opening) ?? 0);
    if (tookBracket) {
      counts.set(last, closed - 1);
      end -= 1;
    }
  }
  return address.slice(0, end);
}

/**
 * A whole `http` or `https` address, as a browser reads it: with a scheme
 * and a host, and with a user name before the host or without. It tells
 * which host an address is on ({@link isStaffPage}), which must also be
 * known of an address with a user name, which never links; whether an
 * address may be a link is {@link linkTarget}'s to say.
 *
 * @param address - The address as it was written.
 * @returns The address as a browser reads it, or `null` when it isn't a whole http or https
 *   address.
 */
export function webAddress(address: string): URL | null {
  if (!URL.canParse(address)) {
    return null;
  }
  const url = new URL(address);
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname) {
    return null;
  }
  return url;
}

/**
 * Where a web address links to, if it's one a browser can open. Only whole
 * `http` and `https` addresses count ({@link webAddress}): an address
 * without a scheme or a host would open a page of Adiutor itself, and any
 * other scheme isn't a page. Nor does one with a user name or a password
 * before its host (decision 0065): `https://adiutor.dev@docs.adiutor.dev` goes
 * to `docs.adiutor.dev` while it names another host first, which only hides
 * where the link goes, and a password in a text is one every reader has.
 *
 * @param address - The address as it was written.
 * @returns The address to link to, or `null` when it isn't a usable http or https address.
 */
export function linkTarget(address: string): string | null {
  const url = webAddress(address);
  return url !== null && url.username === '' && url.password === '' ? url.href : null;
}

/**
 * The start of an address that GitHub Flavored Markdown links without a
 * scheme: `www.`, in capitals or not, as the server's parser reads it.
 */
const WWW_ADDRESS = /^www\./i;

/**
 * Where an address written out in a Markdown text links to by itself, as
 * the server reads it (GitHub Flavored Markdown's autolinks): one that
 * starts with `www.` links to `http://` and the address, as GFM gives it,
 * and any other only when it's a whole `http` or `https` address
 * ({@link linkTarget}). A `www.` address with an `@` before its path
 * doesn't link: GFM reads `www.sam@adiutor.dev` as an email address
 * (`mailto:`), and the part before the `@` of any other
 * (`www.sam:secret@adiutor.dev`, which GFM does link) is a user name, which
 * no link has. The editor links an address typed or pasted by this rule, so
 * it shows the link the text will have once it's sent.
 *
 * Only for an address written out in Markdown: a link's own address must
 * be whole (`[text](www.adiutor.dev)` is no link), and a plain text links
 * only what was spelled out with `http` or `https` ({@link splitLinks}).
 *
 * @param address - The address as it was written, such as `www.adiutor.dev/docs`.
 * @returns The address it links to, or `null` when it doesn't link by itself.
 */
export function autolinkTarget(address: string): string | null {
  return linkTarget(WWW_ADDRESS.test(address) ? `http://${address}` : address);
}

/** The start of an address with a scheme that GitHub Flavored Markdown links by itself. */
const SCHEME_ADDRESS = /^https?:\/\//i;

/** What a `www.` address may follow: a space, a punctuation mark or a symbol. */
const BEFORE_WWW_ADDRESS = /[\s\p{P}\p{S}]/u;

/** What an address with a scheme may not follow: a letter from a to z. */
const ASCII_LETTER = /[A-Za-z]/;

/** A numeric character reference at the end of a text (`&#65;`, `&#x41;`), as Markdown reads one. */
const TRAILING_NUMERIC_REFERENCE = /&#(?:(\d{1,7})|[xX]([\dA-Fa-f]{1,6}));$/;

/** The length of the longest numeric character reference Markdown reads (`&#1234567;`, `&#x10FFFF;`). */
const NUMERIC_REFERENCE_MAX_LENGTH = 10;

/**
 * The character a numeric character reference stands for, as Markdown reads
 * it (micromark's rule): a control character other than a tab or a line
 * ending, half of a surrogate pair, a noncharacter and a number past the last
 * code point stand for the replacement character. The editor reads the
 * references in a link's address by it too.
 *
 * @param code - The number the reference was written with.
 * @returns The character, one or two UTF-16 units.
 */
export function referencedCharacter(code: number): string {
  const isCharacter =
    code >= 0x09 &&
    code !== 0x0b &&
    (code <= 0x0d || code >= 0x20) &&
    (code <= 0x7e || code >= 0xa0) &&
    (code < 0xd800 || code > 0xdfff) &&
    (code < 0xfdd0 || code > 0xfdef) &&
    code % 0x10000 < 0xfffe &&
    code <= 0x10ffff;
  return isCharacter ? String.fromCodePoint(code) : '�';
}

/**
 * The last character of a text as it's read, one UTF-16 unit: a numeric
 * character reference at its end counts as the character it stands for
 * ({@link referencedCharacter}). The editor hands over the text as it reads,
 * with a named one (`&eacute;`) already turned into a number, so a named one
 * written out here counts as its `;`. Only the text's end is looked at, so a
 * long text costs no more than a short one.
 *
 * @param text - The text as it was written.
 * @returns Its last character, or an empty string for an empty text.
 */
export function lastCharacterRead(text: string): string {
  const reference = text.endsWith(';')
    ? TRAILING_NUMERIC_REFERENCE.exec(text.slice(-NUMERIC_REFERENCE_MAX_LENGTH))
    : null;
  if (reference === null) {
    return text.slice(-1);
  }
  const [, decimal, hexadecimal] = reference;
  const code = decimal === undefined ? Number.parseInt(hexadecimal ?? '', 16) : Number(decimal);
  return referencedCharacter(code).slice(-1);
}

/**
 * Whether an address written out in a Markdown text may link by itself where
 * it starts, after the text just before it, as the server's parser decides
 * (GitHub Flavored Markdown's autolinks, and remark's own look through the
 * text for the ones they missed): one that starts with `www.` only at the
 * start of a text or after a space, a punctuation mark or a symbol, so never
 * inside a word (`wwww.adiutor.dev`, `1www.adiutor.dev`, `éwww.adiutor.dev`),
 * though after a `.` or a `/` it does (`docs.adiutor.dev/www.html` links
 * `www.html`); one with `http://` or `https://` anywhere but after a letter
 * from a to z (`xhttps://adiutor.dev`). Like the server, it compares one
 * UTF-16 unit, so an emoji before a `www.` counts as neither. Before a
 * `www.` a numeric character reference counts as the character it stands for
 * (`&#65;www.adiutor.dev` is inside a word), and before an address with a
 * scheme as its `;`, as the server reads each.
 *
 * Only where the address starts: where it links to, if anywhere, is
 * {@link autolinkTarget}'s to say. The editor reads Markdown by this rule, so
 * an edit saved from it never links what the server leaves as text.
 *
 * @param before - The text written just before the address (empty at the start of a text).
 * @param written - The text from the address on, such as `www.adiutor.dev/docs today`.
 * @returns Whether an address may start there.
 */
export function autolinksAfter(before: string, written: string): boolean {
  if (WWW_ADDRESS.test(written)) {
    const previous = lastCharacterRead(before);
    return previous === '' || BEFORE_WWW_ADDRESS.test(previous);
  }
  if (SCHEME_ADDRESS.test(written)) {
    return !ASCII_LETTER.test(before.slice(-1));
  }
  return true;
}

/**
 * Where the staff's pages are (Users, Companies, Logs and the rest): every
 * page under this path is for the staff only, and its address can hold the
 * ID of a person or a company.
 */
const STAFF_PAGES_PATH = '/admin';

/**
 * A run of path separators, which a path is read with as one slash: Next.js
 * answers a path with repeated slashes or a backslash in it with a redirect
 * to the same path with single slashes (`//admin/users` to `/admin/users`).
 * The URL parser already reads a backslash as a slash; one decoded from
 * `%5C` counts as one too (a typed one reaches a rendered link's address
 * that way).
 */
const PATH_SEPARATORS = /[/\\]+/g;

/**
 * A host name as a browser goes to it: without the dot a fully qualified
 * name may end in (`adiutor.dev.` is `adiutor.dev`).
 *
 * @param hostname - The host name, as a parsed address gives it.
 * @returns The host name without a trailing dot.
 */
export function hostOf(hostname: string): string {
  return hostname.replace(/\.$/, '');
}

/**
 * Whether an address is one of Adiutor's own pages for the staff: a whole
 * `http` or `https` address on Adiutor's host, at `/admin` or under it.
 * Whatever its scheme or port, so an `http://` address still counts for an
 * Adiutor on `https://`, and however the path is spelled: in capitals, with
 * its letters percent-encoded (`/%61dmin`), with repeated slashes or
 * backslashes (`//admin`, which Next.js redirects to `/admin`;
 * {@link PATH_SEPARATORS}), or on the host written with a trailing dot. A
 * path that can't be decoded on Adiutor's host counts as one: it's shown as
 * text rather than risk a link. With a user name before the host too
 * ({@link webAddress}): such an address never links, but it's still taken
 * out where a page for the staff is kept out of a text, since its path can
 * hold an ID. An address of another site is never one, whatever its path.
 *
 * @param address - The address, as it was written or pasted.
 * @param appUrl - Adiutor's own address: the app's public URL on the server, the page's in a
 *   browser.
 * @returns Whether it's a page for the staff.
 */
export function isStaffPage(address: string, appUrl: string): boolean {
  const url = webAddress(address);
  const app = webAddress(appUrl);
  if (url === null || app === null) {
    return false;
  }
  if (hostOf(url.hostname) !== hostOf(app.hostname)) {
    return false;
  }
  let path: string;
  try {
    path = decodeURIComponent(url.pathname).toLowerCase().replace(PATH_SEPARATORS, '/');
  } catch {
    return true;
  }
  return path === STAFF_PAGES_PATH || path.startsWith(`${STAFF_PAGES_PATH}/`);
}

/**
 * Where an address in a request's text links to, as the text is shown: a
 * whole `http` or `https` address ({@link linkTarget}), but never one of
 * Adiutor's own pages for the staff ({@link isStaffPage}) in a text the
 * company reads. Such a link shows as its text, also in a text saved before
 * links to the staff's pages were kept out of it; only an internal note,
 * which only the staff read, links to them.
 *
 * @param address - The address, as it was written.
 * @param appUrl - Adiutor's own address, for a text the company reads; `null` for a text
 *   only the staff read.
 * @returns The address to link to, or `null` when it isn't one to link to here.
 */
export function textLinkTarget(address: string, appUrl: string | null): string | null {
  const target = linkTarget(address);
  return target !== null && appUrl !== null && isStaffPage(target, appUrl) ? null : target;
}

/**
 * Splits a text into plain pieces and the web addresses in it. Only
 * addresses written with `http://` or `https://` count; everything else
 * stays text, so nothing becomes a link the writer didn't spell out. An
 * address longer than {@link LINKED_ADDRESS_MAX_LENGTH} stays text too. Its
 * time grows in proportion to the text's length, whatever the text holds.
 *
 * @param text - The text.
 * @returns The pieces in order; joined, their texts are the text again.
 */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of text.matchAll(WEB_ADDRESS)) {
    const address = withoutTrailingPunctuation(match[0]);
    const href = address.length > LINKED_ADDRESS_MAX_LENGTH ? null : linkTarget(address);
    if (href !== null) {
      if (match.index > end) {
        parts.push({ text: text.slice(end, match.index), href: null });
      }
      parts.push({ text: address, href });
      end = match.index + address.length;
    }
  }
  if (end < text.length) {
    parts.push({ text: text.slice(end), href: null });
  }
  return parts;
}
