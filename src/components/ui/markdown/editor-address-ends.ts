/**
 * @file Where the server ends an address written out in a text (`www.…`,
 * `https://…`), so the editor links the same characters. The server reads
 * such addresses twice: micromark's literal autolinks
 * (`micromark-extension-gfm-autolink-literal`, `lib/syntax.js`: its domain,
 * path and trail), and remark's own pass over the text for the ones micromark
 * didn't take (`mdast-util-gfm-autolink-literal`, `lib/index.js`: `findUrl`,
 * `isCorrectDomain`, `splitUrl`). Marked ends an address by a rule of its
 * own: it keeps a closing `]` (`[www.adiutor.dev]` failed as an address) and
 * needs a letter after `www.` (`www.!www.adiutor.dev` linked half). Loaded
 * only with the editor (`MarkdownField`'s `import()`).
 */
import { referenceAt } from './editor-references';

/** An address written out as the server finds it. */
export interface FoundAddress {
  /** Its length as written. */
  end: number;
  /** Where it links to. */
  href: string;
  /** The words its link shows. */
  text: string;
  /**
   * Whether micromark read it (as one piece, so a square bracket in it opens
   * nothing), not remark's pass after it (`serverAddress`).
   */
  micromark?: boolean;
}

/** The character before an address, as written (for micromark) and as read (for remark). */
export interface CharacterBefore {
  /** As written: `;` after a character reference, the escaped character after an escape. */
  written: string;
  /** As read: what a character reference before it stands for. */
  read: string;
}

/** Whitespace, as micromark reads it (line endings, spaces and Unicode whitespace). */
const WHITESPACE = /\s/;

/** Punctuation or a symbol, as micromark reads it (`unicodePunctuation`). */
const PUNCTUATION = /[\p{P}\p{S}]/u;

/** A letter from a to z, in capitals or not. */
const ASCII_LETTER = /[A-Za-z]/;

/** The characters of micromark's trail that need nothing after them (`tokenizeTrail`). */
const TRAIL_CHARACTERS = new Set('!"\')*,.:;?_~');

/** The characters at which micromark's path checks for a trail (`tokenizePath`). */
const PATH_PUNCTUATION = new Set('!"&\')*,.:;<?]_~');

/** A `www.` in capitals or not, which micromark takes as the start of a domain. */
const WWW_PREFIX = /^[wW]{3}\./;

/** `http://` or `https://`, in capitals or not, as micromark reads a protocol. */
const PROTOCOL_PREFIX = /^[hH][tT][tT][pP][sS]?:\/\//;

/**
 * The characters, as written, before which micromark allows a `www.`
 * (`previousWww`): none, a space, a tab, a line ending, `(`, `*`, `_`, `[`,
 * `]` or `~` (not other whitespace, such as a no-break space).
 */
const BEFORE_MICROMARK_WWW = /^$|[ \t\n\r(*_[\]~]/;

/** The characters, as read, after which remark's pass looks for an address (`previous`). */
const BEFORE_REMARK_ADDRESS = /^$|[\s\p{P}\p{S}]/u;

/**
 * Remark's own address (`findUrl`'s pattern): its protocol (or `www` before a
 * dot), its domain and its path, up to a space, a tab or a line ending.
 */
const REMARK_ADDRESS = /^(https?:\/\/|www(?=\.))([\w-]*\.[\w\-.]*)([^\t\n\r ]*)/i;

/** Remark's address up to its domain ({@link REMARK_ADDRESS} without its path). */
const REMARK_DOMAIN = /^(https?:\/\/|www(?=\.))([\w-]*\.[\w\-.]*)/i;

/** An ASCII punctuation character, which a backslash before it escapes in Markdown. */
const ESCAPABLE = /[!-/:-@[-`{-~]/;

/** The characters `splitUrl` takes off the end of an address. */
const SPLIT_TRAIL = new Set('!"&\'),.:;<>?]}');

/**
 * How far an address is looked for: far beyond any address people share
 * (2,048 characters has long been the most browsers take), so that a long
 * text without spaces and with many address starts costs no more than its
 * length. A longer address is read to here.
 */
export const ADDRESS_SCAN_LIMIT = 4096;

/**
 * How long a domain is read: a name on the internet is 253 characters at
 * most, so one that runs on further is no address, and a text full of
 * address starts costs no more than its length. The server reads on.
 */
const DOMAIN_LIMIT = 255;

/** What ends the word remark's pass reads an address in: a space, a tab or a line ending. */
const REMARK_WORD_END = /[\t\n\r ]/;

/**
 * The word an address of remark's pass can stretch over: up to the next
 * space, tab or line ending (a no-break space is part of its path, where
 * micromark ends its own addresses at any whitespace), and no further than
 * {@link ADDRESS_SCAN_LIMIT}.
 *
 * @param src - The text from the address on.
 * @returns The word.
 */
function wordAt(src: string): string {
  const scanned = src.slice(0, ADDRESS_SCAN_LIMIT);
  const end = scanned.search(REMARK_WORD_END);
  return end === -1 ? scanned : scanned.slice(0, end);
}

/**
 * Micromark's trail (`tokenizeTrail`) in a text, worked out as far as it's
 * asked and remembered: whether a trail starts at a place and runs to
 * whitespace, a `<` or the end, so the domain and the path cost no more than
 * the characters they look at.
 */
class Trails {
  /** The answers found so far, by place. */
  private readonly known: (boolean | undefined)[] = [];

  /**
   * Remembers the text.
   *
   * @param text - The text, from the address on.
   * @param limit - Where it ends at the latest.
   */
  constructor(
    private readonly text: string,
    private readonly limit: number,
  ) {}

  /**
   * One character of the text, or an empty string at whitespace or its end.
   *
   * @param at - The place.
   * @returns The character.
   */
  characterAt(at: number): string {
    const character = at < this.limit ? this.text.charAt(at) : '';
    return WHITESPACE.test(character) ? '' : character;
  }

  /**
   * Whether a trail starts at a place: read forward to where it's settled,
   * and remembered for every place on the way.
   *
   * @param start - The place.
   * @returns Whether a trail starts there.
   */
  startsAt(start: number): boolean {
    const passed: number[] = [];
    let at = start;
    let starts: boolean | undefined;
    while (starts === undefined) {
      const character = this.characterAt(at);
      const remembered = this.known[at];
      if (remembered !== undefined) {
        starts = remembered;
      } else if (character === '' || character === '<') {
        starts = true;
      } else if (TRAIL_CHARACTERS.has(character)) {
        passed.push(at);
        at += 1;
      } else if (character === '&') {
        let end = at + 1;
        while (ASCII_LETTER.test(this.characterAt(end))) {
          end += 1;
        }
        if (end > at + 1 && this.characterAt(end) === ';') {
          passed.push(at);
          at = end + 1;
        } else {
          starts = false;
        }
      } else if (character === ']') {
        const next = this.characterAt(at + 1);
        if (next === '' || next === '(' || next === '[') {
          starts = true;
        } else {
          passed.push(at);
          at += 1;
        }
      } else {
        starts = false;
      }
    }
    passed.forEach((place) => {
      this.known[place] = starts;
    });
    return starts;
  }
}

/**
 * Where micromark ends a domain (`tokenizeDomain`): at whitespace or
 * punctuation other than `-`, `.` and `_`, or at a `.` or `_` that starts a
 * trail. It refuses one with an `_` in its last two labels, or without a
 * character of its own (and here one longer than {@link DOMAIN_LIMIT}).
 *
 * @param trails - The text and its trails.
 * @param start - Where the domain starts.
 * @returns Where the domain ends, or `null` when micromark refuses it.
 */
function domainEnd(trails: Trails, start: number): number | null {
  let at = start;
  let seen = false;
  let underscoreInLast = false;
  let underscoreInLastButOne = false;
  for (;;) {
    const character = trails.characterAt(at);
    if (character === '.' || character === '_') {
      if (trails.startsAt(at)) {
        break;
      }
      if (character === '_') {
        underscoreInLast = true;
      } else {
        underscoreInLastButOne = underscoreInLast;
        underscoreInLast = false;
      }
    } else if (character === '' || (character !== '-' && PUNCTUATION.test(character))) {
      break;
    } else {
      seen = true;
    }
    at += 1;
    if (at - start > DOMAIN_LIMIT) {
      return null;
    }
  }
  return underscoreInLast || underscoreInLastButOne || !seen ? null : at;
}

/**
 * Where micromark ends a path (`tokenizePath`): at whitespace or the end, or
 * where a trail starts, with a `)` kept only when the path opened as many `(`.
 *
 * @param trails - The text and its trails.
 * @param start - Where the path starts (the domain's end).
 * @returns Where the path ends.
 */
function pathEnd(trails: Trails, start: number): number {
  let opened = 0;
  let closed = 0;
  for (let at = start; ; at += 1) {
    const character = trails.characterAt(at);
    if (character === '') {
      return at;
    }
    if (character === '(') {
      opened += 1;
    } else if (character === ')' && closed < opened) {
      closed += 1;
    } else if (PATH_PUNCTUATION.has(character)) {
      if (trails.startsAt(at)) {
        return at;
      }
      if (character === ')') {
        closed += 1;
      }
    }
  }
}

/**
 * Where micromark ends the domain of a literal autolink that starts here
 * (its `www.` or protocol start and domain), or `null` when it makes none.
 *
 * @param src - The text from the address on.
 * @param trails - Its trails.
 * @returns Where its domain ends, or `null`.
 */
function micromarkDomainEnd(src: string, trails: Trails): number | null {
  if (WWW_PREFIX.test(src)) {
    // The `www.` is part of the domain, and something must come after it: a space will do.
    return src.length <= 4 ? null : domainEnd(trails, 0);
  }
  const protocol = PROTOCOL_PREFIX.exec(src)?.[0];
  if (protocol === undefined) {
    return null;
  }
  const first = trails.characterAt(protocol.length);
  // eslint-disable-next-line no-control-regex -- a control character ends a protocol's address.
  if (first === '' || /[\u0000-\u001f\u007f]/.test(first) || PUNCTUATION.test(first)) {
    return null;
  }
  return domainEnd(trails, protocol.length);
}

/**
 * Where micromark ends a literal autolink that starts here (its `www.` or
 * protocol start, domain and path), or `null` when it makes none.
 *
 * @param src - The text from the address on.
 * @returns The address's length, or `null`.
 */
function micromarkAddressEnd(src: string): number | null {
  const trails = new Trails(src, Math.min(src.length, ADDRESS_SCAN_LIMIT));
  const domain = micromarkDomainEnd(src, trails);
  return domain === null ? null : pathEnd(trails, domain);
}

/**
 * Whether remark's pass takes a domain (`isCorrectDomain`): two labels at
 * least, the last two with a letter or digit and no `_`.
 *
 * @param domain - The domain, `www.` and all.
 * @returns Whether it's taken.
 */
function isCorrectDomain(domain: string): boolean {
  const labels = domain.split('.');
  const last = labels.at(-1) ?? '';
  const lastButOne = labels.at(-2) ?? '';
  /**
   * Whether one of the last two labels is taken: empty, or with a letter or digit and no `_`.
   *
   * @param label - The label.
   * @returns Whether it's taken.
   */
  const correct = (label: string) =>
    label === '' || (!label.includes('_') && /[\dA-Za-z]/.test(label));
  return labels.length >= 2 && correct(last) && correct(lastButOne);
}

/**
 * The address remark's pass keeps of what it matched (`splitUrl`): the
 * punctuation at its end taken off, but a `)` given back while the address
 * opened more `(` than it closed.
 *
 * @param address - The domain and path as matched.
 * @returns The address it links.
 */
function splitAddress(address: string): string {
  let end = address.length;
  while (end > 0 && SPLIT_TRAIL.has(address.charAt(end - 1))) {
    end -= 1;
  }
  let kept = address.slice(0, end);
  let trail = address.slice(end);
  const opened = [...kept].filter((character) => character === '(').length;
  let closed = [...kept].filter((character) => character === ')').length;
  let closing = trail.indexOf(')');
  while (closing !== -1 && opened > closed) {
    kept += trail.slice(0, closing + 1);
    trail = trail.slice(closing + 1);
    closing = trail.indexOf(')');
    closed += 1;
  }
  return kept;
}

/**
 * A word as remark's pass reads it: its backslash escapes and character
 * references read (the server looks through text it has read), with where
 * each character read ends in the word as written.
 *
 * @param word - The word as written.
 * @returns The text as read, and for each of its UTF-16 units the end of what it was written as.
 */
function readWord(word: string): { text: string; ends: number[] } {
  let text = '';
  const ends: number[] = [];
  let at = 0;
  while (at < word.length) {
    const reference = word.charAt(at) === '&' ? referenceAt(word.slice(at, at + 40)) : null;
    let read = word.charAt(at);
    let size = 1;
    if (reference !== null) {
      read = reference.character;
      size = reference.written.length;
    } else if (read === '\\' && ESCAPABLE.test(word.charAt(at + 1))) {
      read = word.charAt(at + 1);
      size = 2;
    }
    at += size;
    text += read;
    for (let unit = 0; unit < read.length; unit += 1) {
      ends.push(at);
    }
  }
  return { text, ends };
}

/**
 * Where remark's pass ends an address that starts here (`findUrl`), what it
 * links to and what it shows, or `null` when it makes none. It reads the
 * text with its escapes and references read, as the server does, so its
 * address is the one read (`&amp;` is `&` in it).
 *
 * @param text - The piece of text remark looks through, from the address on.
 * @param literal - Whether the text is literal (typed), with nothing in it to read.
 * @returns The address as found, or `null`.
 */
function remarkAddress(text: string, literal = false): FoundAddress | null {
  const { text: read, ends } = literal ? { text, ends: null } : readWord(text);
  const match = REMARK_ADDRESS.exec(read);
  if (match === null) {
    return null;
  }
  const [, start = '', rest = '', path = ''] = match;
  const www = /^w/i.test(start);
  const domain = www ? start + rest : rest;
  if (PUNCTUATION.test(domain.charAt(0)) || !isCorrectDomain(domain)) {
    return null;
  }
  const shown = (www ? '' : start) + splitAddress(domain + path);
  // Typed text is read as it is: each character ends where it stands.
  const end = ends === null ? shown.length : ends[shown.length - 1];
  return end === undefined ? null : { end, href: www ? `http://${shown}` : shown, text: shown };
}

/**
 * Whether remark's pass could link a domain as written: its domain itself,
 * and, when it holds an `_` (which may start emphasis and end the server's
 * piece of text there), only that it starts like one. Read before the piece
 * of text is worked out, which costs more.
 *
 * @param src - The text from the address on.
 * @returns Whether remark's pass could take it.
 */
function mayBeRemarkDomain(src: string): boolean {
  const scanned = src.slice(0, DOMAIN_LIMIT + 8);
  const written = REMARK_DOMAIN.exec(scanned);
  // A domain that runs on past the limit is no address ({@link DOMAIN_LIMIT}).
  if (written === null || (written[0].length === scanned.length && src.length > scanned.length)) {
    return false;
  }
  const [, start = '', rest = ''] = written;
  const domain = /^w/i.test(start) ? start + rest : rest;
  if (PUNCTUATION.test(domain.charAt(0))) {
    return false;
  }
  return domain.includes('_') || isCorrectDomain(domain);
}

/** A character of an email address's name, as micromark reads one (`gfmAtext`). */
export const EMAIL_NAME = /[\w.+-]/;

/**
 * An email address as micromark reads one, whose domain {@link
 * emailAddressEnd} checks. Its name and its domain are read no further than
 * a domain is ({@link DOMAIN_LIMIT}), so a long word costs no more than its
 * length; the server reads on.
 */
const EMAIL = /^[\w.+-]{1,255}@((?:[\w-]|\.(?=[\dA-Za-z])){1,255})/;

/**
 * Where micromark ends an email address that starts here
 * (`tokenizeEmailAutolink`): its domain has a dot and ends in a letter. The
 * server shows it as text, but no address starts inside it
 * (`sam@www.adiutor.dev`), and it ends the piece of text remark's pass reads.
 *
 * @param src - The text from the email address on.
 * @param before - The character just before it, as written.
 * @param inLabel - Whether a `[` before it is still open, as micromark sees it.
 * @returns Its length, or 0 where none starts.
 */
export function emailAddressEnd(src: string, before: string, inLabel: boolean): number {
  if (inLabel || before === '/' || EMAIL_NAME.test(before)) {
    return 0;
  }
  const [written = '', domain = ''] = EMAIL.exec(src) ?? [];
  return domain.includes('.') && /[A-Za-z]$/.test(domain) ? written.length : 0;
}

/**
 * Where the name of an email address starts in a text.
 *
 * @param text - The text.
 * @param from - Where it starts at the earliest.
 * @param at - Where its `@` is.
 * @returns Where its name starts (at its `@` where it has none).
 */
export function emailNameStart(text: string, from: number, at: number): number {
  let start = at;
  while (start > from && EMAIL_NAME.test(text.charAt(start - 1))) {
    start -= 1;
  }
  return start;
}

/**
 * The literal autolink micromark reads at the start of a text, where it lets
 * one start (for `www.` only after nothing, a space, a tab, a line ending or
 * `( * _ [ ] ~`; for a protocol anywhere but after a letter from a to z; never
 * inside a `[` that's still open), or `null`. An email address that starts
 * here ({@link emailAddressEnd}) comes first: `www.sam@adiutor.dev`.
 *
 * @param src - The text from the address on.
 * @param before - The character just before it, as written.
 * @param inLabel - Whether a `[` before it is still open, as micromark sees it.
 * @returns The address as found, or `null`.
 */
export function micromarkAddress(
  src: string,
  before: string,
  inLabel: boolean,
): FoundAddress | null {
  const starts =
    !inLabel &&
    (WWW_PREFIX.test(src) ? BEFORE_MICROMARK_WWW.test(before) : !ASCII_LETTER.test(before));
  const end = starts ? micromarkAddressEnd(src) : null;
  if (end === null) {
    return null;
  }
  const written = src.slice(0, end);
  // Read from where it starts: `www.` ending in its dot leaves `www`, which links to `http://www`.
  return { end, href: WWW_PREFIX.test(src) ? `http://${written}` : written, text: written };
}

/**
 * Where the server ends an address written out that starts at `src`, what it
 * links to and what it shows: micromark's literal autolink where micromark
 * lets one start, and remark's own pass for the rest, as the server does.
 * Whether an address may start at all is `autolinksAfter`'s to say, before
 * this.
 *
 * @param src - The text from the address on.
 * @param before - The character just before it, as written and as read.
 * @param inLabel - Whether a `[` before it is still open, as micromark sees it.
 * @param textRun - How much of a word is plain text, read as the server reads it into one
 *   piece (up to emphasis, code or a link): remark's pass looks no further. Asked only when
 *   remark's pass is the one to look, and its domain could do.
 * @param after - What comes after `src`, where it's the text inside formatting (its closing marks
 *   and on): micromark reads addresses before formatting, so `_` ends no address in
 *   `**http://intranet_**a`.
 * @returns The address as found, or `null` when the server links none there.
 */
export function serverAddress(
  src: string,
  before: CharacterBefore,
  inLabel: boolean,
  textRun: (word: string) => number,
  after = '',
): FoundAddress | null {
  const read = src.length < ADDRESS_SCAN_LIMIT && after !== '' ? src + after : src;
  const found = micromarkAddress(read, before.written, inLabel);
  if (found !== null && found.end <= src.length) {
    return { ...found, micromark: true };
  }
  // Remark's pass only looks after nothing, whitespace, punctuation or a symbol (`previous`).
  if (!BEFORE_REMARK_ADDRESS.test(before.read) || !mayBeRemarkDomain(src)) {
    return null;
  }
  const word = wordAt(src);
  return remarkAddress(word.slice(0, textRun(word)));
}

/** How an address starts as read: `www.`, `http://` or `https://`, in capitals or not. */
const ADDRESS_START_READ = /^(?:www\.|https?:\/\/)/i;

/**
 * How much of a text is read to tell whether an address starts in it as read
 * ({@link spelledAddressStart}): enough for `https://` with every character
 * written as a character reference.
 */
const SPELLED_START_LIMIT = 96;

/**
 * Whether an address starts here only as read: with a character of its
 * `www.` or `https://` written as a character reference or escaped
 * (`https:&#47;&#47;adiutor.dev`, `www\.adiutor.dev`). Micromark never reads
 * such an address; remark's pass reads the text with them read, and may.
 *
 * @param src - The text from here on.
 * @returns Whether it starts one.
 */
export function spelledAddressStart(src: string): boolean {
  return (
    /^[hHwW&]/.test(src) &&
    !ADDRESS_START_READ.test(src) &&
    ADDRESS_START_READ.test(readWord(wordAt(src.slice(0, SPELLED_START_LIMIT))).text)
  );
}

/**
 * Where remark's pass ends an address that starts here only as read
 * ({@link spelledAddressStart}), what it links to and what it shows, or
 * `null` where it makes none.
 *
 * @param src - The text from the address on.
 * @param before - The character just before it, as read.
 * @param textRun - How much of a word is plain text, read as the server reads it into one piece.
 * @returns The address as found, or `null`.
 */
export function spelledAddress(
  src: string,
  before: string,
  textRun: (word: string) => number,
): FoundAddress | null {
  if (!BEFORE_REMARK_ADDRESS.test(before)) {
    return null;
  }
  const word = wordAt(src);
  return remarkAddress(word.slice(0, textRun(word)));
}

/**
 * Where a spelled address start ({@link spelledAddressStart}) begins in the
 * text just before a place marked's run of text ends at (a character
 * reference, an escape, a `:`), so the run can end before it instead: up to
 * the letters of `https:/` before that place.
 *
 * @param src - The text.
 * @param cut - Where the run would end.
 * @returns Where the address starts, or -1 where none does.
 */
export function spelledStartBefore(src: string, cut: number): number {
  for (let at = Math.max(0, cut - 7); at < cut; at += 1) {
    if (
      /[hHwW]/.test(src.charAt(at)) &&
      spelledAddressStart(src.slice(at, at + SPELLED_START_LIMIT))
    ) {
      return at;
    }
  }
  return -1;
}

/** Where an address written out may start, anywhere in a text. */
const ADDRESS_STARTS = /www\.|https?:\/\//gi;

/**
 * How deep in square brackets a text ends, as micromark balances them: a `[`
 * opens one, a `]` closes the last open one.
 *
 * @param text - The text.
 * @param depth - How deep it starts.
 * @returns How deep it ends.
 */
export function bracketDepth(text: string, depth = 0): number {
  let open = depth;
  for (let at = 0; at < text.length; at += 1) {
    const character = text.charAt(at);
    if (character === '[') {
      open += 1;
    } else if (character === ']' && open > 0) {
      open -= 1;
    }
  }
  return open;
}

/** An address the server links in a stretch of text, and where it is in it. */
export interface PlacedAddress extends FoundAddress {
  /** Where it starts in the text. */
  start: number;
}

/** The characters the editor writes as references (`&amp;`, `&lt;`, `&gt;`), and how. */
const WRITTEN_AS_REFERENCE: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
};

/** The stand-in Tiptap gives an inline node (a mention, a line break) in a text: a boundary. */
const LEAF = /\uFFFC/g;

/**
 * A literal text as the editor writes it, for micromark's reading: `&`, `<`
 * and `>` as references (micromark leaves a final `&gt;` out of an address),
 * with, for each place in it, the place in the literal text it comes from.
 *
 * @param text - The literal text.
 * @returns The text as written, and the literal place of each of its places (and its end).
 */
function asWritten(text: string): { written: string; literalAt: number[] } {
  let written = '';
  const literalAt: number[] = [];
  for (let at = 0; at < text.length; at += 1) {
    const character = text.charAt(at);
    const asIs = WRITTEN_AS_REFERENCE[character] ?? character;
    written += asIs;
    for (let unit = 0; unit < asIs.length; unit += 1) {
      literalAt.push(at);
    }
  }
  literalAt.push(text.length);
  return { written, literalAt };
}

/**
 * Remark's own pass on a literal text that starts with an address, where
 * micromark took none: after nothing, whitespace, punctuation or a symbol,
 * with its domain checked before anything else (typed text has no emphasis
 * to end it).
 *
 * @param literal - The text from the address on, as typed.
 * @param before - The character before it, as typed.
 * @param mayStart - Whether an address may start after the text before it.
 * @returns The address as found, or `null`.
 */
function literalRemarkAddress(
  literal: string,
  before: string,
  mayStart: (before: string, written: string) => boolean,
): FoundAddress | null {
  if (!mayStart(before, literal) || !BEFORE_REMARK_ADDRESS.test(before)) {
    return null;
  }
  const written = REMARK_DOMAIN.exec(literal.slice(0, DOMAIN_LIMIT + 8));
  const [, start = '', rest = ''] = written ?? [];
  const domain = /^w/i.test(start) ? start + rest : rest;
  if (written === null || PUNCTUATION.test(domain.charAt(0)) || !isCorrectDomain(domain)) {
    return null;
  }
  return remarkAddress(wordAt(literal), true);
}

/**
 * Every address the server links in a stretch of literal text, as typed or
 * pasted, once the editor has written it back: micromark's literal autolinks
 * read on the text as written (`&`, `<` and `>` as references; an inline node
 * a boundary), remark's own pass on the text as typed (its other characters
 * are escaped, so it reads them as they are, and no `[` opens a link's text).
 * Each address that may start ({@link autolinksAfter}, given as `mayStart`)
 * links what was typed, and the next is looked for after it. Where the
 * editor writes a mark's start or end between two characters (bold, code, a
 * link), `writtenBefore` gives its last character, which both readers see
 * before an address there in place of the character typed before it.
 *
 * @param typed - The text, as typed.
 * @param mayStart - Whether an address may start after the text before it (`autolinksAfter`).
 * @param writtenBefore - The character written just before a place in the text, where it isn't
 *   the one typed there (`*`, `~`, a backtick, `)`); nothing elsewhere.
 * @returns The addresses, in order.
 */
export function serverAddresses(
  typed: string,
  mayStart: (before: string, written: string) => boolean,
  writtenBefore: (place: number) => string | undefined = () => undefined,
): PlacedAddress[] {
  const text = typed.replace(LEAF, ' ');
  const { written, literalAt } = asWritten(text);
  const found: PlacedAddress[] = [];
  let next = 0;
  for (const match of written.matchAll(ADDRESS_STARTS)) {
    const at = match.index;
    const start = literalAt[at] ?? 0;
    if (start >= next) {
      const src = written.slice(at);
      const mark = writtenBefore(start);
      const before = mark ?? written.charAt(at - 1);
      const literal = text.slice(start);
      const literalBefore = mark ?? text.charAt(start - 1);
      const micromark = mayStart(before, src) ? micromarkAddress(src, before, false) : null;
      const end =
        micromark === null ? null : (literalAt[at + micromark.end] ?? text.length) - start;
      const address =
        end === null
          ? literalRemarkAddress(literal, literalBefore, mayStart)
          : { end, text: literal.slice(0, end), href: '' };
      if (address !== null && address.end > 0) {
        const shown = literal.slice(0, address.end);
        // Read from where it starts: `www.` ending in its dot shows `www`, linked to `http://www`.
        const href = WWW_PREFIX.test(literal) ? `http://${shown}` : shown;
        found.push({ start, end: address.end, text: shown, href });
        next = start + address.end;
      }
    }
  }
  return found;
}

/** An address's start as the server finds one written out: `www.`, `http://` or `https://`. */
export const ADDRESS_START = /www\.|https?:\/\//i;

/**
 * The characters that mark, while a text is written, how an address the
 * editor shows as text is written (the writer's `withAddresses`,
 * from {@link addressesKeptAsText}): for private use, which no keyboard
 * types, and none of those that stand for the spaces of code then. This one
 * stands for the `[` of a link to nothing.
 */
export const KEPT_OPEN = '\uE005';

/** Stands for the `]()` of a link to nothing; see {@link KEPT_OPEN}. */
export const KEPT_CLOSE = '\uE006';

/** Stands for a backslash; see {@link KEPT_OPEN}. */
export const KEPT_ESCAPE = '\uE007';

/**
 * The end of a link written with its address (`](https://adiutor.dev)`) or
 * to nothing ({@link KEPT_CLOSE}), formatting around it closed.
 */
const LINK_END = new RegExp(`(?:(?<!\\\\)\\]\\(\\S*\\)|${KEPT_CLOSE})[*_~]*$`);

/**
 * Whether words end in a word with an address written out in it
 * ({@link ADDRESS_START}): the server's address runs on to the next space
 * or `<`, so a reference written right after the word (`&#x9;`) would be
 * read as more of the address, where the character it stands for ends it.
 * Nothing runs on from a link written with its address ({@link LINK_END}).
 * Looked at from the end back to the word's start only.
 *
 * @param words - The words, plain or as Markdown.
 * @param end - Where they end in it (all of it when left out).
 * @returns Whether their last word holds an address that runs on.
 */
export function endsInAddress(words: string, end = words.length): boolean {
  let start = end;
  while (start > 0 && !/[\s<]/.test(words.charAt(start - 1))) {
    start -= 1;
  }
  const word = words.slice(start, end);
  return ADDRESS_START.test(word) && !LINK_END.test(word);
}

/** The characters Tiptap's writer escapes with a backslash in a text (`escapeMarkdownSyntax`). */
const ESCAPED_BY_THE_WRITER = /[\\`*_[\]~]/;

/**
 * A text as the editor's writer writes it, for micromark's reading: `&`, `<`
 * and `>` as references, and `\`, a backtick, `*`, `_`, `[`, `]` and `~`
 * escaped, with, for each place in it, the place in the text it comes from.
 *
 * @param text - The text.
 * @returns The text as written, and the place in the text of each of its places (and its end).
 */
function asWrittenByTheWriter(text: string): { written: string; literalAt: number[] } {
  let written = '';
  const literalAt: number[] = [];
  for (let at = 0; at < text.length; at += 1) {
    const character = text.charAt(at);
    const asIs =
      WRITTEN_AS_REFERENCE[character] ??
      (ESCAPED_BY_THE_WRITER.test(character) ? `\\${character}` : character);
    written += asIs;
    for (let unit = 0; unit < asIs.length; unit += 1) {
      literalAt.push(at);
    }
  }
  literalAt.push(text.length);
  return { written, literalAt };
}

/**
 * An email address anywhere in a text as written, as {@link EMAIL}: without
 * an `_`, which the writer escapes (`sam\_lee@adiutor.dev` is none).
 */
const EMAILS = /(?<![\w.+/-])[\dA-Za-z.+-]{1,255}@(?:[\dA-Za-z-]|\.(?=[\dA-Za-z])){1,255}/g;

/**
 * The email addresses micromark reads in a text as the writer writes it
 * ({@link emailAddressEnd}): no address starts in one, and it ends the piece
 * of text remark's pass reads.
 *
 * @param written - The text as written.
 * @param literalAt - For each of its places, the place in the text it comes from.
 * @returns Where each starts and ends in the text, in order.
 */
function emailsIn(
  written: string,
  literalAt: readonly number[],
): readonly { start: number; end: number }[] {
  return [...written.matchAll(EMAILS)].flatMap(({ 0: email, index }) => {
    const length = emailAddressEnd(email, '', false);
    const start = literalAt[index] ?? 0;
    return length > 0 ? [{ start, end: literalAt[index + length] ?? start }] : [];
  });
}

/**
 * Whether micromark reads a literal autolink at the start of a text, as
 * {@link micromarkAddress} does, without reading where its path ends.
 *
 * @param src - The text from the address on.
 * @param before - The character just before it, as written.
 * @returns Whether it does.
 */
function micromarkAddressStarts(src: string, before: string): boolean {
  const starts = WWW_PREFIX.test(src)
    ? BEFORE_MICROMARK_WWW.test(before)
    : !ASCII_LETTER.test(before);
  return (
    starts &&
    micromarkDomainEnd(src, new Trails(src, Math.min(src.length, ADDRESS_SCAN_LIMIT))) !== null
  );
}

/** An address in a text the editor shows as text, and how it's written to stay text once saved. */
export interface KeptAsText {
  /** Where it starts in the text. */
  start: number;
  /** Where it ends, for one written as the text of a link to nothing. */
  end: number;
  /**
   * Where a backslash goes (before the `.` of its `www.` or the `:` of its
   * scheme), so micromark reads no address and remark's pass links none;
   * `null` where remark's pass would link it, so it's written as the text of
   * a link to nothing (`[www.adiutor.dev]()`), which the server shows as text.
   */
  escapeAt: number | null;
}

/**
 * The addresses written out in a text the editor shows as text (no link on
 * them) that the server would link once the editor wrote the text back as it
 * is, and how each is written to stay text. The editor shows an address as
 * text where the server does: inside a `[` that's still open
 * (`[http://adiutor.dev`), spelled with a reference, in a link the server
 * refuses, or where a link was taken off it. Escaping the text's square
 * brackets takes the `[` away, and a backslash the writer puts in a micromark
 * address shows as it is (`!\[www.\](()`).
 *
 * Only whether micromark reads an address at a place counts, so its path
 * isn't read, and remark's pass reads on after an address it found, linked or
 * not, as the server's does: so a long word with many address starts costs no
 * more than its length. An email address ({@link emailsIn}) ends the piece of
 * text that pass reads: read whole, `www."x@adiutor.dev` is one address with a
 * user name, which is never linked, but once its start is escaped, micromark
 * reads the email address, and `www` is left to link.
 *
 * @param text - The text, as the editor holds it.
 * @param mayLink - Whether an address may be a link (the editor's `mayLink`).
 * @returns The addresses, in order.
 */
export function addressesKeptAsText(
  text: string,
  mayLink: (href: string) => boolean,
): KeptAsText[] {
  const { written, literalAt } = asWrittenByTheWriter(text);
  const kept: KeptAsText[] = [];
  const emails = emailsIn(written, literalAt);
  let email = 0;
  let next = 0;
  // Remark's pass reads on after an address it found, one it links or not.
  let remarkNext = 0;
  for (const match of written.matchAll(ADDRESS_STARTS)) {
    const at = match.index;
    const start = literalAt[at] ?? 0;
    while ((emails[email]?.end ?? Infinity) <= start) {
      email += 1;
    }
    const emailStart = emails[email]?.start ?? Infinity;
    // None starts in an email address.
    if (start >= next && start < emailStart) {
      // Before the text, the writer may write anything: an address may start there.
      const micromark = micromarkAddressStarts(
        written.slice(at, at + ADDRESS_SCAN_LIMIT),
        written.charAt(at - 1),
      );
      // Remark's pass reads the text as it is, from the start of its piece of text.
      let remark =
        start >= remarkNext
          ? literalRemarkAddress(text.slice(start), text.charAt(start - 1), () => true)
          : null;
      if (remark !== null) {
        remarkNext = Math.min(start + remark.end, emailStart);
        if (remarkNext === emailStart && !mayLink(remark.href)) {
          remark = remarkAddress(text.slice(start, emailStart), true);
        }
      }
      if (remark !== null && mayLink(remark.href)) {
        kept.push({ start, end: start + remark.end, escapeAt: null });
        next = start + remark.end;
      } else if (micromark) {
        const escapeAt = start + (WWW_PREFIX.test(match[0]) ? 3 : match[0].indexOf(':'));
        kept.push({ start, end: escapeAt + 1, escapeAt });
        next = start + match[0].length;
      }
    }
  }
  return kept;
}
