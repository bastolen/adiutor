/**
 * @file A link's address as the editor reads it from Markdown, checks it and
 * writes it back: as the server's Markdown reader (micromark) reads it and
 * renders it, so the editor checks and keeps the address the server will
 * link to, and the server reads exactly the address the editor kept.
 *
 * Its own reader (marked) leaves the character references in an address as
 * they were written (`[x](http://a&#x40;b)` would be checked as an address on
 * the host `a&`, which the server reads as `http://a@b`), the server renders
 * an address in micromark's encoding (a `\` as `%5C`, where a browser reads a
 * `/`), and Tiptap writes an address back as it is, which the server may read
 * as another (`&#x40;`, an unbalanced `)`, a space). Loaded only with the
 * editor (`MarkdownField`'s `import()`).
 */
import { decodeString } from 'micromark-util-decode-string';
import { normalizeUri } from 'micromark-util-sanitize-uri';

import { sharedMarked } from './editor-marked';
import { withReferencesRead } from './editor-references';

/** Marked's own rule for a link or an image written `[text](address "title")`. */
const LINK_WITH_ADDRESS = sharedMarked.Lexer.rules.inline.normal.link;

/**
 * The address of a link or an image written `[text](address)`, exactly as it
 * was written (between its angle brackets, when it has them), from the
 * Markdown marked read it from.
 *
 * @param raw - The link's Markdown, as marked hands it over.
 * @returns The address as written, or `null` for a link written any other way.
 */
export function writtenAddress(raw: string): string | null {
  const address = LINK_WITH_ADDRESS.exec(raw)?.[2]?.trim();
  if (address === undefined) {
    return null;
  }
  return address.startsWith('<') && address.endsWith('>') ? address.slice(1, -1) : address;
}

/**
 * The address of a link or an image read from Markdown as the server reads
 * it. Written `[text](address)`, its backslash escapes and character
 * references are read in one go from how it was written, as micromark does
 * (a backslash inside a reference, `&sol\;`, keeps it from being one); defined
 * below the text, marked has read its escapes already, and only its
 * references are left to read. An address written out, also between angle
 * brackets, isn't read here: it keeps its references, on the server too.
 *
 * @param raw - The link's Markdown, as marked hands it over.
 * @param href - The address as marked read it.
 * @returns The address the server links to.
 */
export function addressAsRead(raw: string, href: string): string {
  const written = writtenAddress(raw);
  return written === null ? withReferencesRead(href) : decodeString(written);
}

/**
 * An address as the server renders it in a link's `href` (micromark's
 * encoding): a character that doesn't belong in an address is
 * percent-encoded, so a `\` is `%5C` (where a browser would read a `/`) and a
 * line break `%0A` (where a browser would drop it). Whether an address may be
 * a link is decided on this, as on the server.
 *
 * @param address - The address.
 * @returns The address as rendered.
 */
export function renderedAddress(address: string): string {
  return normalizeUri(address);
}

/**
 * How an address the server keeps on a link starts: `http:` or `https:` in
 * small letters, as its sanitizer compares them (`HTTPS://adiutor.dev` is
 * text there).
 */
const KEPT_SCHEME = /^https?:/;

/**
 * Whether an address may be a link by a rule, read both ways the server reads
 * it: as written, as the check when a text is saved reads it
 * (`withoutStaffPageLinks`), and as rendered ({@link renderedAddress}), as
 * the page reads it. A link either would refuse is no link in the editor,
 * nor one with a scheme in capitals.
 *
 * @param address - The address.
 * @param mayLink - The rule, for one reading.
 * @returns Whether it may be a link both ways.
 */
export function linksBothWays(address: string, mayLink: (reading: string) => boolean): boolean {
  return KEPT_SCHEME.test(address) && mayLink(address) && mayLink(renderedAddress(address));
}

/**
 * Whether an address written out starts the way one the server keeps on a
 * link does: with `www.` (in capitals or not, `http://` comes before it) or
 * with `http:` or `https:` in small letters.
 *
 * @param written - The address as it was written.
 * @returns Whether it starts that way.
 */
export function startsAsKeptLink(written: string): boolean {
  return /^www\./i.test(written) || KEPT_SCHEME.test(written);
}

/**
 * The key of a mention's marker, matched as the server matches one: only
 * written `[@Name](mention:key)`, with the `@` as it is (not a reference or
 * escaped) and nothing more around the address (no angle brackets, title or
 * reference), as it's stored.
 *
 * @param raw - The link's Markdown, as marked hands it over.
 * @param keyOf - The rule that reads a key from an address (`writtenMentionKey`).
 * @returns The key, or `null` when it's no marker.
 */
export function markerKey(raw: string, keyOf: (address: string) => string | null): string | null {
  const written = writtenAddress(raw);
  return written !== null && raw.startsWith('[@') && raw.endsWith(`(${written})`)
    ? keyOf(written)
    : null;
}

/**
 * Whitespace but the vertical tab: Markdown would end an address at it, a
 * table cell would make it one space and marked would trim it off the end,
 * so it's written as a reference, which both readers bring back.
 */
const WHITESPACE = /[^\S\v]/g;

/**
 * Every other control character, and the vertical tab, which no reference
 * brings back: written percent-encoded, as the server renders it anyway.
 */
// eslint-disable-next-line no-control-regex -- control characters are what it finds.
const CONTROL_CHARACTER = /[\u0000-\u0008\v\u000e-\u001f\u007f]/g;

/** The characters Markdown reads in an address, which a backslash keeps as they are. */
const READ_IN_ADDRESS = /[\\()<>]/g;

/**
 * A link's address written as Markdown, so that it's read back, by the
 * server and by the editor alike, as this address: `&` as `&amp;` (so nothing
 * after it is read as a reference), a backslash before `\`, `(`, `)`, `<` and
 * `>`, whitespace as a reference (`&#x20;`) and any other control character
 * percent-encoded, as the server renders it.
 *
 * @param href - The link's address.
 * @returns The address as Markdown, for between a link's brackets.
 */
export function markdownAddress(href: string): string {
  return href
    .replaceAll('&', '&amp;')
    .replace(READ_IN_ADDRESS, '\\$&')
    .replace(WHITESPACE, (space) => `&#x${space.charCodeAt(0).toString(16)};`)
    .replace(CONTROL_CHARACTER, (control) => encodeURIComponent(control));
}
