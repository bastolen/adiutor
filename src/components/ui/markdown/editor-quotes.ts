/**
 * @file Quotations read as the server reads them. A line without `>` goes on
 * in a quotation only as CommonMark lets it ("lazily"): as more words of the
 * paragraph the quotation ends in, also one in a list or a quotation inside
 * it, and never a line that starts something of its own. marked took every
 * line its own paragraph rule let go on (only a bullet or `1.` with a space
 * after it, a heading, a rule, a fence or a tag ended it), after any block,
 * and read those lines again as blocks inside the quotation: `> a⏎2. b` was a
 * list in the quotation where the server shows one after it, `> # Title⏎b`
 * kept `b` in it, and `> a⏎| x |⏎| - |` was a table where the server shows
 * words. The editor's Markdown reader takes a quotation's lines with
 * {@link quotationLines} and reads them once (`setUpReader` in
 * `editor-extensions.ts`). Loaded only with the editor (`MarkdownField`'s
 * `import()`).
 */
import {
  asLazyWords,
  definitionsIn,
  isLazyLine,
  joinedLazyLine,
  withTabsAsSpaces,
  wordsAtTheEnd,
} from './editor-lazy-lines';

/** A quotation's lines: as written, and as its blocks are read from them. */
export interface QuotationLines {
  /** The lines it takes, as written. */
  raw: string;
  /**
   * Its lines without their `>` ({@link withTabsAsSpaces}), its lazy lines
   * joined to the lines above them ({@link joinedLazyLine}), with a line end
   * after a fence on the last one ({@link ENDS_IN_A_FENCE}).
   */
  text: string;
}

/** What a line of the quotation itself starts with, its tabs as spaces: `>` and a space. */
const QUOTE_MARK = /^ {0,3}> ?/;

/**
 * A fence, as a quotation's last line: marked's rule for a paragraph ends
 * words at one only where a line end follows it, so it read a fence right
 * under a quotation's words as more of them at the quotation's end.
 */
const ENDS_IN_A_FENCE = /^ {0,3}(?:`{3}|~{3})/;

/**
 * The lines of a quotation that starts a text, as the server reads them:
 * its own lines (`>`), and after words ({@link wordsAtTheEnd}), the lines
 * that go on in them ({@link isLazyLine}), joined to the line above
 * ({@link joinedLazyLine}), so the quotation's blocks read them as more words
 * wherever those words are (in a list item or a quotation inside), and its
 * own lines after them go on in the same blocks. After a link's definition
 * ({@link definitionsIn}) such a line stays on a line of its own, as words
 * that start no block ({@link asLazyWords}), and so does one that a row of
 * dashes of the quotation's own under it makes a table's header. The
 * quotation ends at the first line it doesn't take. The text is read only up
 * to there, each line once.
 *
 * @param src - The text left to read.
 * @param breaksIn - Whether the quotation breaks into words or something else open above it.
 * @returns The quotation's lines, or nothing where the text doesn't start with one.
 */
export function quotationLines(src: string, breaksIn = false): QuotationLines | undefined {
  const text: string[] = [];
  const content = wordsAtTheEnd(breaksIn);
  const definitions = definitionsIn();
  let end = -1;
  /** The line above, where it's a lazy one joined to what's above it. */
  let joined: string | null = null;
  for (let at = 0; at <= src.length;) {
    const lineEnd = src.indexOf('\n', at);
    const next = lineEnd === -1 ? src.length : lineEnd;
    const line = src.slice(at, next);
    const { spaced, written } = withTabsAsSpaces(line);
    const mark = QUOTE_MARK.exec(spaced);
    if (mark !== null) {
      const from = mark[0].length;
      const read = content.push(spaced, from);
      const own = written(from, content.counted());
      if (read === 'table' && joined !== null) {
        const above = text.pop() ?? '';
        text.push(above.slice(0, above.length - joined.length - 1), asLazyWords(joined));
      }
      definitions.push(own);
      text.push(own);
      joined = null;
    } else if (content.endsInWords() && isLazyLine(line)) {
      joined = definitions.mayHold() ? null : line;
      text.push(
        joined === null ? asLazyWords(line) : `${text.pop() ?? ''}${joinedLazyLine(joined)}`,
      );
      content.goOnLazily(line);
      definitions.push(line, true);
    } else {
      break;
    }
    end = next;
    at = next + 1;
  }
  let read = text.join('\n');
  if (ENDS_IN_A_FENCE.test(text.at(-1) ?? '')) {
    read += '\n';
  }
  return end === -1 ? undefined : { raw: src.slice(0, end), text: read };
}
