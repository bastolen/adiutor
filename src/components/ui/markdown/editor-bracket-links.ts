/**
 * @file Links and images written with square brackets (`[text](address)`,
 * `![description](address)`, `[text][label]`), found in a text as the
 * server's Markdown reader (micromark) finds them, by CommonMark's rules.
 *
 * The editor's own reader (marked) finds them by rules of its own, so a few
 * texts read otherwise there than for readers: it took `[a](https://adiutor.dev/b(c)`
 * for a link to `https://adiutor.dev/b(c` (an unbalanced `(` makes it text),
 * linked both `[a [b](c) d](e)` and the `[b](c)` inside it (the link inside
 * wins, and the outer brackets are text), trimmed a no-break space off the
 * ends of an address (CommonMark only trims spaces, tabs and line breaks),
 * and took only one level of square brackets in a link's text (`[a [b [c]]](d)`
 * is a link). Loaded only with the editor (`MarkdownField`'s `import()`).
 */

import { EMAIL_NAME, emailAddressEnd, micromarkAddress } from './editor-address-ends';

/** A link or an image written with square brackets, as CommonMark reads it. */
export interface BracketLink {
  /** Whether it's an image (`![description](address)`). */
  image: boolean;
  /** Where it ends in the text: the place after its last character. */
  end: number;
  /** Its text (an image's description), as written between its square brackets. */
  label: string;
  /** Its address as written (without angle brackets), for one written `[text](address)`. */
  destination: string | null;
  /** Its title as written (without its quotes or brackets), when it has one. */
  title: string | null;
  /** The label it's defined by below the text, for a link written `[text][label]`, `[text][]` or `[text]`. */
  reference: string | null;
}

/** An ASCII punctuation character, which a backslash before it escapes. */
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;

/**
 * An autolink between angle brackets (`<https://adiutor.dev>`, an email
 * address), as CommonMark reads one, from where it's tried: a `]` inside it
 * closes no link's text.
 */
const AUTOLINK =
  // eslint-disable-next-line no-control-regex -- control characters end an autolink.
  /<(?:[A-Za-z][\dA-Za-z+.-]{1,31}:[^\u0000- <>\u007f]*|[\w.!#$%&'*+/=?^`{|}~-]+@[\dA-Za-z](?:[\dA-Za-z-]{0,61}[\dA-Za-z])?(?:\.[\dA-Za-z](?:[\dA-Za-z-]{0,61}[\dA-Za-z])?)*)>/y;

/**
 * How deep brackets may nest in an address, as micromark counts them: an
 * unescaped `(` past this makes it no address.
 */
const DESTINATION_NESTING_LIMIT = 32;

/** How long a label below the text may be, as micromark reads one (`[text][label]`). */
const REFERENCE_LABEL_LIMIT = 999;

/**
 * What a footnote's label holds after its `^`, as GitHub Flavored Markdown
 * reads one: one or more characters, none a space, a tab, a line break or a
 * square bracket, unless a backslash escapes it.
 */
const FOOTNOTE_LABEL_BODY = String.raw`(?:\\[[\\\]]|[^ \t\n\r[\]\\]|\\)+`;

/** A footnote's label (`^1`, `^note`), between its square brackets. */
const FOOTNOTE_LABEL = new RegExp(`^\\^${FOOTNOTE_LABEL_BODY}$`);

/**
 * Whether a label is a footnote's, as GitHub Flavored Markdown reads one
 * ({@link FOOTNOTE_LABEL}): `[^1]`, never `[^a b]`.
 *
 * @param label - The label, as written between its square brackets.
 * @returns Whether it is.
 */
export const isFootnoteLabel = (label: string) => FOOTNOTE_LABEL.test(label);

/**
 * Where micromark may read an address written out (`www.`, `http://`,
 * `https://`), from where it's tried.
 */
const ADDRESS_START = /[wW]{3}\.|[hH][tT][tT][pP][sS]?:\/\//y;

/**
 * Whether a character is whitespace between a link's parts as micromark
 * reads it: a space, a tab or a line ending, never a no-break space.
 *
 * @param character - The character (empty at the text's end).
 * @returns Whether it is.
 */
const isSpace = (character: string) =>
  character === ' ' || character === '\t' || character === '\n' || character === '\r';

/**
 * Whether a character is an ASCII control character (a tab and a line ending
 * too), which an address written without angle brackets can't hold.
 *
 * @param character - The character.
 * @returns Whether it is.
 */
function isControl(character: string): boolean {
  const code = character.charCodeAt(0);
  return code < 0x20 || code === 0x7f;
}

/**
 * Where whitespace between a link's parts ends.
 *
 * @param text - The text.
 * @param from - Where it may start.
 * @returns The place after it.
 */
function afterSpace(text: string, from: number): number {
  let at = from;
  while (isSpace(text.charAt(at))) {
    at += 1;
  }
  return at;
}

/**
 * A link's address as micromark reads it, from where it starts: between
 * angle brackets (no line break or unescaped `<` in it), or without them,
 * up to a space or an unbalanced `)`, with no control character and at most
 * {@link DESTINATION_NESTING_LIMIT} brackets open.
 *
 * @param text - The text.
 * @param from - Where the address starts.
 * @returns The address as written and the place after it, or `null` when it's no address.
 */
function destinationAt(text: string, from: number): { written: string; end: number } | null {
  if (text.charAt(from) === '<') {
    for (let at = from + 1; at < text.length; at += 1) {
      const character = text.charAt(at);
      if (character === '>') {
        return { written: text.slice(from + 1, at), end: at + 1 };
      }
      if (character === '<' || character === '\n' || character === '\r') {
        return null;
      }
      if (character === '\\' && /[<>\\]/.test(text.charAt(at + 1))) {
        at += 1;
      }
    }
    return null;
  }
  let open = 0;
  for (let at = from; ; at += 1) {
    const character = text.charAt(at);
    if (open === 0 && (character === '' || character === ')' || isSpace(character))) {
      return at === from ? null : { written: text.slice(from, at), end: at };
    }
    if (character === '(' && open < DESTINATION_NESTING_LIMIT) {
      open += 1;
    } else if (character === ')') {
      open -= 1;
    } else if (character === '' || character === ' ' || character === '(' || isControl(character)) {
      return null;
    } else if (character === '\\' && /[()\\]/.test(text.charAt(at + 1))) {
      at += 1;
    }
  }
}

/**
 * A link's title as micromark reads it, from its opening `"`, `'` or `(`
 * to the matching closing one that no backslash escapes.
 *
 * @param text - The text.
 * @param from - Where the title starts.
 * @returns The title as written and the place after it, or `null` when it doesn't end.
 */
function titleAt(text: string, from: number): { written: string; end: number } | null {
  const opening = text.charAt(from);
  const closing = opening === '(' ? ')' : opening;
  for (let at = from + 1; at < text.length; at += 1) {
    const character = text.charAt(at);
    if (character === closing) {
      return { written: text.slice(from + 1, at), end: at + 1 };
    }
    if (character === '\\' && (text.charAt(at + 1) === closing || text.charAt(at + 1) === '\\')) {
      at += 1;
    }
  }
  return null;
}

/**
 * What follows a link's text when it's written `[text](address "title")`,
 * as micromark reads it, from its `(`: whitespace, the address (none at
 * all is one too), whitespace and a title, whitespace, and the `)`.
 *
 * @param text - The text.
 * @param from - Where the `(` is.
 * @returns The address and title as written and the place after the `)`, or `null` when it's
 *   none (the text is then no link, unless it's defined below the text).
 */
function resourceAt(
  text: string,
  from: number,
): { destination: string; title: string | null; end: number } | null {
  let at = afterSpace(text, from + 1);
  if (text.charAt(at) === ')') {
    return { destination: '', title: null, end: at + 1 };
  }
  const destination = destinationAt(text, at);
  if (destination === null) {
    return null;
  }
  at = destination.end;
  let title: string | null = null;
  if (isSpace(text.charAt(at))) {
    at = afterSpace(text, at);
    if (/["'(]/.test(text.charAt(at))) {
      const found = titleAt(text, at);
      if (found === null) {
        return null;
      }
      title = found.written;
      at = afterSpace(text, found.end);
    }
  }
  return text.charAt(at) === ')' ? { destination: destination.written, title, end: at + 1 } : null;
}

/**
 * A label below the text a link refers to (`[label]` in `[text][label]`),
 * as micromark reads one: no unescaped `[`, something besides whitespace,
 * and at most {@link REFERENCE_LABEL_LIMIT} characters.
 *
 * @param text - The text.
 * @param from - Where its `[` is.
 * @returns The label as written and the place after its `]`, or `null` when it's none.
 */
function referenceLabelAt(text: string, from: number): { label: string; end: number } | null {
  let seen = false;
  for (let at = from + 1; at < text.length && at - from <= REFERENCE_LABEL_LIMIT + 1; at += 1) {
    const character = text.charAt(at);
    if (character === '[') {
      return null;
    }
    if (character === ']') {
      return seen ? { label: text.slice(from + 1, at), end: at + 1 } : null;
    }
    if (character === '\\' && /[[\\\]]/.test(text.charAt(at + 1))) {
      at += 1;
    }
    seen ||= !isSpace(character);
  }
  return null;
}

/**
 * Where every run of backticks in a text starts, by its length: a run of
 * code ends at the next run of the same length.
 *
 * @param text - The text.
 * @returns For each length, where its runs start, in order.
 */
function backtickRuns(text: string): Map<number, number[]> {
  const runs = new Map<number, number[]>();
  for (const run of text.matchAll(/`+/g)) {
    const starts = runs.get(run[0].length) ?? [];
    starts.push(run.index);
    runs.set(run[0].length, starts);
  }
  return runs;
}

/**
 * Where code that starts with a run of backticks ends: after the next run of
 * exactly as many, or nowhere (the backticks are then text).
 *
 * @param runs - The text's runs of backticks ({@link backtickRuns}).
 * @param length - How many backticks open the code.
 * @param after - Where the opening run ends.
 * @returns The place after the closing run, or `null` when none closes it.
 */
function codeEnd(runs: Map<number, number[]>, length: number, after: number): number | null {
  const starts = runs.get(length) ?? [];
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if ((starts[middle] ?? 0) < after) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  const start = starts[low];
  return start === undefined ? null : start + length;
}

/**
 * Where an address or an email address written out that micromark reads at a
 * place ends, outside a `[` that's still open.
 *
 * @param text - The text.
 * @param at - The place.
 * @returns The place after it, or the place itself where none starts.
 */
function literalEnd(text: string, at: number): number {
  const before = text.charAt(at - 1);
  const email = emailAddressEnd(text.slice(at), before, false);
  ADDRESS_START.lastIndex = at;
  return email === 0 && ADDRESS_START.test(text)
    ? at + (micromarkAddress(text.slice(at), before, false)?.end ?? 0)
    : at + email;
}

/** An opening square bracket that's still open, as {@link readRun} keeps it. */
interface OpenBracket {
  /** Where it is: its `[`, or the `!` before it for an image. */
  at: number;
  /** Whether it opens an image's description. */
  image: boolean;
  /** Where its text starts. */
  textStart: number;
}

/**
 * Whether a label is defined below the text, as the server reads one: never
 * one longer than {@link REFERENCE_LABEL_LIMIT}, nor a footnote's
 * ({@link FOOTNOTE_LABEL}; the editor writes footnotes as text). A label that
 * starts with `^` but holds a space or a bracket is no footnote's.
 *
 * @param label - The label, as written.
 * @param isDefined - Whether marked holds a definition of it.
 * @returns Whether it's defined.
 */
const mayBeDefined = (label: string, isDefined: (label: string) => boolean) =>
  label.length <= REFERENCE_LABEL_LIMIT && !FOOTNOTE_LABEL.test(label) && isDefined(label);

/**
 * What follows a link's closing `]` that makes it a link or an image, as
 * micromark reads it: an address in brackets, else a label below the text
 * (`[text][label]`, `[text][]` or `[text]` by itself).
 *
 * @param text - The text.
 * @param after - The place after the `]`.
 * @param label - The link's text, as written.
 * @param isDefined - Whether a label is defined below the text.
 * @returns How it links and where it ends, or `null` when it's no link.
 */
function linkEnd(
  text: string,
  after: number,
  label: string,
  isDefined: (label: string) => boolean,
): Pick<BracketLink, 'end' | 'destination' | 'title' | 'reference'> | null {
  /**
   * Whether the link's own text is a label defined below the text.
   *
   * @returns Whether it is.
   */
  const isOwnDefined = () => mayBeDefined(label, isDefined);
  const next = text.charAt(after);
  if (next === '(') {
    const resource = resourceAt(text, after);
    if (resource !== null) {
      return { ...resource, reference: null };
    }
  } else if (next === '[') {
    const full = referenceLabelAt(text, after);
    if (full !== null && mayBeDefined(full.label, isDefined)) {
      return { end: full.end, destination: null, title: null, reference: full.label };
    }
    // Followed by a label that isn't defined, it links by its own text only written `[text][]`.
    return text.charAt(after + 1) === ']' && isOwnDefined()
      ? { end: after + 2, destination: null, title: null, reference: label }
      : null;
  }
  return isOwnDefined() ? { end: after, destination: null, title: null, reference: label } : null;
}

/** A run of text as {@link readRun} reads it. */
export interface ReadRun {
  /** Its links and images, by where each starts. */
  links: ReadonlyMap<number, BracketLink>;
  /**
   * The parts of it CommonMark reads before its formatting, in which a mark
   * of formatting is none: links, images, escapes, code and addresses. Each
   * from where it starts to the place after it, by where they end.
   */
  hidden: readonly (readonly [from: number, to: number])[];
}

/**
 * Reads a run of text as CommonMark does before its formatting (micromark's
 * text constructs): the links and images it writes with square brackets
 * (`labelEnd`), and what hides the marks of formatting in it. A `]` closes
 * the nearest `[` still open, a backslash, code and an autolink between angle
 * brackets hide the brackets in them, a link ends at the `)` that balances
 * its address, and a link made inside another's text leaves that one text (an
 * image's description may hold a link). Where no `[` is open, an address or
 * an email address written out that micromark reads hides the brackets and
 * backticks in it too (`https://adiutor.dev/a[b][x]` holds no `[b]`). Any `[`
 * or `![` not found here is text. It reads the run once, however many
 * brackets it holds.
 *
 * @param text - The run of text.
 * @param isDefined - Whether a label is defined below the text.
 * @param inLabel - Whether the run is a link's text or an image's description, where micromark
 *   reads no address written out.
 * @param openBefore - How many `[` are open before the run (it's the text of emphasis that
 *   starts inside them): micromark reads no address written out while one is, and a `]` that
 *   closes none of the run's closes one of them.
 * @returns Its links and images, and the parts in which a mark is none.
 */
export function readRun(
  text: string,
  isDefined: (label: string) => boolean,
  inLabel = false,
  openBefore = 0,
): ReadRun {
  const links = new Map<number, BracketLink>();
  const hidden: [number, number][] = [];
  const open: OpenBracket[] = [];
  let openOutside = openBefore;
  // The brackets below this height opened before a link that was made: those of links are text.
  let inactiveBelow = 0;
  let runs: Map<number, number[]> | null = null;
  let at = 0;
  while (at < text.length) {
    const from = at;
    const character = text.charAt(at);
    let hides = false;
    if (character === '\\') {
      hides = ASCII_PUNCTUATION.test(text.charAt(at + 1));
      at += hides ? 2 : 1;
    } else if (character === '`') {
      let after = at;
      while (text.charAt(after) === '`') {
        after += 1;
      }
      runs ??= backtickRuns(text);
      const end = codeEnd(runs, after - at, after);
      hides = end !== null;
      at = end ?? after;
    } else if (character === '<') {
      AUTOLINK.lastIndex = at;
      hides = AUTOLINK.test(text);
      at = hides ? AUTOLINK.lastIndex : at + 1;
    } else if (open.length === 0 && openOutside === 0 && !inLabel && EMAIL_NAME.test(character)) {
      const end = literalEnd(text, at);
      hides = end > at;
      at = hides ? end : at + 1;
    } else if (character === '[' || (character === '!' && text.charAt(at + 1) === '[')) {
      const image = character === '!';
      const textStart = at + (image ? 2 : 1);
      open.push({ at, image, textStart });
      at = textStart;
    } else if (character === ']') {
      const opening = open.pop();
      if (opening === undefined) {
        openOutside = Math.max(0, openOutside - 1);
      }
      const inactive = opening !== undefined && !opening.image && open.length < inactiveBelow;
      inactiveBelow = Math.min(inactiveBelow, open.length);
      const label = opening === undefined ? '' : text.slice(opening.textStart, at);
      const link =
        opening === undefined || inactive ? null : linkEnd(text, at + 1, label, isDefined);
      if (opening !== undefined && link !== null) {
        links.set(opening.at, { image: opening.image, label, ...link });
        hidden.push([opening.at, link.end]);
        if (!opening.image) {
          inactiveBelow = open.length;
        }
        at = link.end;
      } else {
        at += 1;
      }
    } else {
      at += 1;
    }
    if (hides) {
      hidden.push([from, at]);
    }
  }
  return { links, hidden };
}

/**
 * Every link and image a run of text writes with square brackets
 * ({@link readRun}).
 *
 * @param run - The run of text, and what {@link readRun} is told of it.
 * @returns The links and images, by where each starts.
 */
export const bracketLinks = (...run: Parameters<typeof readRun>) => readRun(...run).links;

/** The marks of formatting. */
const MARKS = /[*_~]/g;

/**
 * A run of text with every mark of formatting that is none hidden, as a
 * letter, so it keeps its length.
 *
 * @param text - The run of text.
 * @param hidden - The parts in which a mark is none, by where they end ({@link readRun}).
 * @returns The text with the marks in them hidden.
 */
export function withMarksHidden(text: string, hidden: ReadRun['hidden']): string {
  const parts: string[] = [];
  let end = text.length;
  // From the last on: one that holds others ends after them, so each place is read once.
  for (let index = hidden.length - 1; index >= 0; index -= 1) {
    const [from, to] = hidden[index] ?? [0, 0];
    if (from < end) {
      parts.push(text.slice(to, end), text.slice(from, to).replace(MARKS, 'a'));
      end = from;
    }
  }
  return text.slice(0, end) + parts.reverse().join('');
}

/**
 * Whether only spaces and tabs follow a place up to the end of its line, as a
 * definition's address or title must end it.
 *
 * @param text - The text.
 * @param from - The place.
 * @returns Whether they do.
 */
function endsLine(text: string, from: number): boolean {
  let at = from;
  while (text.charAt(at) === ' ' || text.charAt(at) === '\t') {
    at += 1;
  }
  return at === text.length || text.charAt(at) === '\n' || text.charAt(at) === '\r';
}

/**
 * The address and title of a link defined below the text (`[label]: address
 * "title"`), as written, each with what encloses it (angle brackets,
 * quotes), so a link or an image that refers to it can be written with them
 * itself (`![a](address "title")`).
 *
 * @param raw - The definition's Markdown.
 * @returns The address and the title (or `null`) as written, or `null` when CommonMark reads no
 *   definition there.
 */
export function definitionResource(
  raw: string,
): { destination: string; title: string | null } | null {
  const label = /^ {0,3}\[(?:\\[\s\S]|[^[\]\\])+\]:/.exec(raw);
  if (label === null) {
    return null;
  }
  let at = afterSpace(raw, label[0].length);
  const destination = destinationAt(raw, at);
  if (destination === null) {
    return null;
  }
  const written = raw.slice(at, destination.end);
  at = afterSpace(raw, destination.end);
  const found = at > destination.end && /["'(]/.test(raw.charAt(at)) ? titleAt(raw, at) : null;
  if (found !== null && endsLine(raw, found.end)) {
    return { destination: written, title: raw.slice(at, found.end) };
  }
  // Without a title that ends its line, the address must (`[r]: a)b` is none).
  return endsLine(raw, destination.end) ? { destination: written, title: null } : null;
}

/**
 * The address of a link or an image written `[text](address)`, as written:
 * what CommonMark reads between its brackets (without angle brackets, and
 * without the whitespace around it, which a no-break space isn't).
 *
 * @param raw - The link's Markdown.
 * @returns The address as written, or `null` when the Markdown is no such link (a link
 *   defined below the text, say).
 */
export function inlineLinkDestination(raw: string): string | null {
  const link = bracketLinks(raw, () => false).get(0);
  return link?.end === raw.length ? link.destination : null;
}
