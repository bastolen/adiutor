/**
 * @file The text of an emailed reply: the part above the email's marker line
 * (`./marker.ts`), without the line a mail app writes above what it quotes
 * ("On … wrote:" in several languages, or Outlook's block of headers) or a
 * signature, and then as Markdown in which every character of
 * the mail stays what it was. Pure, so it's tested without a mailbox.
 */
import { splitLinks } from '../requests';
import { REPLY_MARKER_CLOSE, REPLY_MARKER_OPEN } from './marker';

/** A quoted line: one that starts with `>`, after any spaces. */
const QUOTED_LINE = /^\s*>/;

/**
 * The end of the line a mail app writes above what it quotes, in the
 * languages Adiutor speaks and its neighbours': "On … wrote:", "Op … schreef
 * …:" (or "… het volgende geschreven:"), "El … escribió:", "Am … schrieb …:",
 * "Le … a écrit :". Gmail can break it over two or three lines, so it's found
 * by its end. A line in another language is found by its shape instead
 * (`looksLikeQuoteHeader`).
 */
const QUOTE_HEADER_END =
  /(?:\bwrote|\bschreef(?: [^:]{0,200})?|\bgeschreven|\bescribió|\bschrieb(?: [^:]{0,200})?|\sa écrit)\s*:\s*$/i;

/** How the line a mail app writes above what it quotes starts, by its end above. */
const QUOTE_HEADER_START = /^\s*(?:On|Op|El|Am|Le)\s/i;

/** How many lines the line a mail app writes above what it quotes may be broken over. */
const QUOTE_HEADER_LINES = 3;

/** The first line of Outlook's block of headers above what it quotes: "From:", "Van:", "De:". */
const OUTLOOK_FROM = /^\s*(?:From|Van|De)\s*:/i;

/** The line Outlook draws above its block of headers: "-----Original Message-----", or underscores. */
const OUTLOOK_RULE =
  /^\s*(?:-{2,}\s*(?:Original Message|Oorspronkelijk bericht|Mensaje original)\s*-{2,}|_{8,})\s*$/i;

/** A line of Outlook's block of headers: a field's name and a colon. */
const HEADER_FIELD = /^\s*[\p{L}][\p{L} -]{0,30}:/u;

/** A field Outlook writes in its block, after From, in each language. */
const OUTLOOK_FIELD =
  /^\s*(?:Sent|Date|To|Cc|Subject|Verzonden|Datum|Aan|Onderwerp|Enviado(?: el)?|Fecha|Para|Asunto)\s*:/i;

/** How many of Outlook's own fields its block holds at least (it writes From, Sent, To and Subject). */
const OUTLOOK_FIELDS_AT_LEAST = 2;

/** A signature's separator line, as RFC 3676 writes it: two dashes and a space. */
const SIGNATURE_SEPARATOR = /^-- $/;

/** The line a phone's mail app adds at the end ("Sent from my iPhone"), in each language. */
const SENT_FROM = /^\s*(?:Sent from my|Verzonden (?:vanaf|met) mijn|Enviado desde mi)\s\S/i;

/** How many lines above the marker Outlook's block of headers may start: its fields and a gap. */
const OUTLOOK_BLOCK_LINES = 10;

/**
 * How many lines at the end of the text above a quote are looked at for the
 * line written above it: Outlook's block and the line it draws.
 */
const QUOTE_HEADER_TAIL = OUTLOOK_BLOCK_LINES + 2;

/**
 * The longest line that may be part of the line a mail app writes above what
 * it quotes, in characters. A longer one is someone's text, and isn't matched
 * against the patterns above at all, so a mail of long lines can't make
 * cutting it slow.
 */
const HEADER_LINE_MAX = 1000;

/** What a longer line counts as while looking for that line: text that matches no pattern. */
const LONG_LINE = '\u0000';

/** An address in angle brackets, as every mail app writes who wrote what it quotes. */
const QUOTED_AUTHOR = /<[^<>\s@]+@[^<>\s]+>/;

/**
 * Whether a line holds the marker, quoted or not.
 *
 * @param line - The line.
 * @returns Whether it's the marker line.
 */
function isMarkerLine(line: string): boolean {
  const open = line.indexOf(REPLY_MARKER_OPEN);
  return open !== -1 && line.indexOf(REPLY_MARKER_CLOSE, open + REPLY_MARKER_OPEN.length) !== -1;
}

/**
 * A line as the patterns for the line above a quote see it: itself, or, when
 * it's too long to be part of one, text that matches none.
 *
 * @param line - The line.
 * @returns The line to look at.
 */
function probe(line: string): string {
  return line.length > HEADER_LINE_MAX ? LONG_LINE : line;
}

/**
 * Whether a line is blank. A line too long to look through counts as text.
 *
 * @param line - The line.
 * @returns Whether it holds nothing but spaces.
 */
function isBlank(line: string): boolean {
  return line.length <= HEADER_LINE_MAX && line.trim() === '';
}

/**
 * The lines without the blank ones at their end.
 *
 * @param lines - The lines.
 * @returns The lines up to the last one with text.
 */
function withoutTrailingBlankLines(lines: readonly string[]): string[] {
  let end = lines.length;
  while (end > 0 && isBlank(lines[end - 1] ?? '')) {
    end -= 1;
  }
  return lines.slice(0, end);
}

/**
 * The lines above the marker without the end of the quote they run into:
 * the blank lines, and the quoted ones (Apple Mail on a phone quotes its
 * "On … wrote:" too), since the marker is the email's first line.
 *
 * @param lines - The lines above the marker.
 * @returns The lines up to the last one with text outside the quote.
 */
function withoutTrailingQuote(lines: readonly string[]): string[] {
  let end = lines.length;
  while (end > 0 && (isBlank(lines[end - 1] ?? '') || QUOTED_LINE.test(lines[end - 1] ?? ''))) {
    end -= 1;
  }
  return lines.slice(0, end);
}

/**
 * Where the last paragraph of the lines starts, when it has the shape of the
 * line a mail app writes above what it quotes in a language Adiutor doesn't
 * know: at most three lines on their own, ending in a colon, naming the
 * author's address in angle brackets and a date or time (every mail app writes
 * both), so someone's own "@Pat, about this:" stays theirs.
 *
 * @param view - The last lines, as `probe` gives them, without blank lines at their end.
 * @returns Where that paragraph starts, or `-1` when it isn't one.
 */
function looksLikeQuoteHeader(view: readonly string[]): number {
  let start = view.length;
  while (start > 0 && !isBlank(view[start - 1] ?? '')) {
    start -= 1;
  }
  const paragraph = view.slice(start);
  return paragraph.length > 0 &&
    paragraph.length <= QUOTE_HEADER_LINES &&
    /:\s*$/.test(paragraph.at(-1) ?? '') &&
    paragraph.some((line) => QUOTED_AUTHOR.test(line)) &&
    paragraph.some((line) => /\d/.test(line))
    ? start
    : -1;
}

/**
 * Where the line a mail app writes above what it quotes starts, when the last
 * lines end in it: "On … wrote:" (over up to three lines), Outlook's block of
 * headers with the line it draws above it, or, right above a quote, a
 * paragraph with its shape (`looksLikeQuoteHeader`).
 *
 * @param view - The last lines, at most `QUOTE_HEADER_TAIL`, as `probe` gives them, without blank
 *   lines at their end.
 * @param beforeQuote - Whether a quote follows them (lines that start with `>`), so a paragraph
 *   with the shape of the line above a quote is one.
 * @returns Where it starts in them, or their length when they don't end in one.
 */
function quoteHeaderStart(view: readonly string[], beforeQuote: boolean): number {
  const last = view.length - 1;
  if (last >= 0 && QUOTE_HEADER_END.test(view[last] ?? '')) {
    for (let start = last; start >= Math.max(0, last - QUOTE_HEADER_LINES + 1); start -= 1) {
      if (QUOTE_HEADER_START.test(view[start] ?? '')) {
        return start;
      }
    }
  }
  // Outlook: a block of "Field: value" lines that starts with From, maybe under a line it draws.
  for (let start = last; start >= Math.max(0, last - OUTLOOK_BLOCK_LINES); start -= 1) {
    const line = view[start] ?? '';
    const fields = view.slice(start + 1).filter((field) => !isBlank(field));
    // Outlook's own fields, not lines that only look like them ("Details:", "Error: …").
    if (
      (OUTLOOK_FROM.test(line) || OUTLOOK_RULE.test(line)) &&
      fields.every((field) => HEADER_FIELD.test(field)) &&
      fields.filter((field) => OUTLOOK_FIELD.test(field)).length >= OUTLOOK_FIELDS_AT_LEAST
    ) {
      let above = start;
      while (above > 0 && isBlank(view[above - 1] ?? '')) {
        above -= 1;
      }
      // The line Outlook draws above its block belongs to it too.
      if (above > 0 && OUTLOOK_RULE.test(view[above - 1] ?? '')) {
        above -= 1;
        while (above > 0 && isBlank(view[above - 1] ?? '')) {
          above -= 1;
        }
      }
      return above;
    }
  }
  const unknown = beforeQuote ? looksLikeQuoteHeader(view) : -1;
  if (unknown === -1) {
    return view.length;
  }
  let above = unknown;
  while (above > 0 && isBlank(view[above - 1] ?? '')) {
    above -= 1;
  }
  return above;
}

/**
 * The lines without the line a mail app writes above what it quotes, when
 * they end in it (`quoteHeaderStart`). Only their last lines are looked at.
 *
 * @param lines - The lines above what was quoted, without blank lines at their end.
 * @param beforeQuote - Whether a quote follows them.
 * @returns The lines without it.
 */
function withoutQuoteHeader(lines: readonly string[], beforeQuote: boolean): string[] {
  const from = Math.max(0, lines.length - QUOTE_HEADER_TAIL);
  return lines.slice(0, from + quoteHeaderStart(lines.slice(from).map(probe), beforeQuote));
}

/**
 * Takes the line a mail app writes above a quote off the end of the lines
 * kept so far, in place: their blank lines at the end, then the line, found
 * in their last lines only, and only when a line with text was kept since the
 * last look (or the last look cut one, so what stood above it is looked at
 * once more). Every look costs at most `QUOTE_HEADER_TAIL` lines of at most
 * `HEADER_LINE_MAX` characters, and each needs a line kept or dropped since
 * the last, so taking every quote out of a mail stays linear in its length.
 *
 * @param kept - The lines kept so far, changed in place.
 * @param looked - How many lines were kept at the last look that cut nothing, or `-1`.
 * @returns The same for the next look.
 */
function dropQuoteHeader(kept: string[], looked: number): number {
  while (kept.length > 0 && isBlank(kept.at(-1) ?? '')) {
    kept.pop();
  }
  if (kept.length === looked) {
    return looked;
  }
  const from = Math.max(0, kept.length - QUOTE_HEADER_TAIL);
  const start = from + quoteHeaderStart(kept.slice(from).map(probe), true);
  if (start === kept.length) {
    return kept.length;
  }
  kept.splice(start);
  return -1;
}

/**
 * The lines without a signature: from its separator line on, and a phone's
 * "Sent from my …" when it's the last line.
 *
 * @param lines - The lines of the reply.
 * @returns The lines without it.
 */
function withoutSignature(lines: readonly string[]): string[] {
  const separator = lines.findIndex((line) => SIGNATURE_SEPARATOR.test(line));
  const kept = withoutTrailingBlankLines(separator === -1 ? lines : lines.slice(0, separator));
  return kept.length > 0 && SENT_FROM.test(kept.at(-1) ?? '')
    ? withoutTrailingBlankLines(kept.slice(0, -1))
    : kept;
}

/**
 * The lines that aren't quoted, each quote taken out with the line written
 * above it ("On … wrote:"), for a reply written under or between what it
 * quotes, or a mail without a marker.
 *
 * @param lines - The lines of the mail.
 * @returns The lines outside the quotes.
 */
function unquotedLines(lines: readonly string[]): string[] {
  const kept: string[] = [];
  let inQuote = false;
  let looked = -1;
  for (const line of lines) {
    if (QUOTED_LINE.test(line) || isMarkerLine(line)) {
      if (!inQuote) {
        looked = dropQuoteHeader(kept, looked);
      }
      inQuote = true;
    } else {
      inQuote = false;
      kept.push(line);
    }
  }
  return kept;
}

/**
 * The reply someone wrote, cut out of the text of their mail: what stands
 * above the marker line, without the line their mail app wrote above what
 * it quotes. When nothing stands above a quoted marker (a reply written under
 * the quote), or the mail has no marker, the lines that aren't quoted. A mail
 * app that doesn't quote with `>` (Outlook) writes above the email only, so
 * nothing above its marker is an empty reply. A signature is left out either way.
 *
 * @param text - The text of the mail, its lines ending in `\n`.
 * @returns The reply, without blank lines around it; empty when it holds nothing.
 */
export function cutReply(text: string): string {
  const lines = text.split('\n');
  const marker = lines.findIndex(isMarkerLine);
  if (marker !== -1) {
    const quoted = QUOTED_LINE.test(lines[marker] ?? '');
    const above = withoutQuoteHeader(withoutTrailingQuote(lines.slice(0, marker)), quoted);
    if (above.some((line) => !isBlank(line)) || !quoted) {
      return withoutSignature(above).join('\n').trim();
    }
  }
  return withoutSignature(unquotedLines(lines)).join('\n').trim();
}

/** Every ASCII punctuation character, which CommonMark lets a backslash make literal. */
const PUNCTUATION = /[!-/:-@[-`{-~]/g;

/**
 * Characters that keep a web address from being written as it is: they'd
 * let its text start a mention's marker, or show a backslash in its link.
 */
const UNSAFE_IN_ADDRESS = /[[\]\\]/;

/**
 * Writes one line of plain text as Markdown in which every character stays
 * what it is: a backslash before every ASCII punctuation character, but for
 * the whole `http` and `https` addresses in it, which link as they would in
 * a reply written on the request's page. They're written in angle brackets
 * (`<https://…>`, Markdown's own link to an address), so the backslash of
 * the punctuation after one (`<https://adiutor.dev>\.`) can't become part of
 * its link, as it would in an address written out.
 *
 * @param line - The line, without the spaces it starts with.
 * @returns The line as Markdown.
 */
function literalLine(line: string): string {
  return splitLinks(line)
    .map(({ text, href }) =>
      href !== null && !UNSAFE_IN_ADDRESS.test(text)
        ? `<${text}>`
        : text.replace(PUNCTUATION, '\\$&'),
    )
    .join('');
}

/**
 * Writes a plain text as Markdown that shows it as it is: no character
 * becomes formatting, HTML, a mention or a link that a reply written on the
 * request's page wouldn't make. Its line breaks stay as they are: a request's
 * text shows every line break (`remark-breaks`). The spaces a line starts
 * with are left out, since Markdown would read four of them as code.
 *
 * @param text - The text, cleaned (`cleanMultilineText`).
 * @returns The text as Markdown.
 */
export function literalMarkdown(text: string): string {
  return text
    .split('\n')
    .map((line) => literalLine(line.trim()))
    .join('\n');
}
