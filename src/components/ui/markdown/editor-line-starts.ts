/**
 * @file The start of each line of a paragraph as the editor writes it, so
 * that text stays text: a line that starts the way Markdown starts a block
 * (`# Heading`, `- item`, `1. item`, `-- -`, `===` or a table's `--- | ---`
 * under a line) gets a backslash before it, and nothing else in the text
 * changes. Tiptap escapes only ``\ ` * _ [ ] ~``, so `\# Heading` read from
 * a text, or a `# ` left after undoing a heading, became a heading once it
 * was saved. A line that starts with spaces or a tab keeps them: Markdown
 * drops them (or reads four as code), so the first is written as a
 * reference. A line left empty by a line break (two in a row, or one at the
 * paragraph's start) is written as a backslash, Markdown's other line break,
 * since an empty line would end the paragraph. A heading's end is kept as
 * text too: a `#` at its end after a space would be read as its closing
 * mark, and dropped. And in a list nested deep, a paragraph's later lines go
 * without the item's indentation where they may ({@link withLaterLinesLazy}),
 * so the text doesn't grow by the indentation of every line once it's saved.
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import type { JSONContent } from '@tiptap/react';

import { endsInAddress } from './editor-address-ends';

/** An ATX heading's start: one to six `#`, then a space, a tab or the end of the line. */
const HEADING_START = /^#{1,6}(?=[ \t]|$)/;

/** A bullet list's start (`*` Tiptap escapes already): `-` or `+`, then a space, a tab or the end. */
const BULLET_START = /^[-+](?=[ \t]|$)/;

/** An ordered list's start: one to nine digits, `.` or `)`, then a space, a tab or the end. */
const ORDERED_START = /^(\d{1,9})([.)])(?=[ \t]|$)/;

/**
 * A line of only `=`, or of only `-` with or without spaces between them: a
 * heading's underline, or a rule.
 */
const UNDERLINE_OR_RULE = /^(?:=+[ \t]*|(?:-[ \t]*)+)$/;

/** A table's delimiter row: only `|`, `:`, `-` and spaces, with a `|` and a `-` among them. */
const TABLE_DELIMITER = /^(?=[^|]*\|)(?=[^-]*-)[|:-][|:\- \t]*$/;

/** A line of nothing but spaces and tabs: to Markdown, a blank line, which ends a paragraph. */
const BLANK_LINE = /^[ \t]*$/;

/**
 * A no-break space a line starts with, and the spaces and tabs after it:
 * Tiptap's own reader of an ordered list took a no-break space for
 * indentation, so a block's start after it is kept as text too.
 */
const INDENT = /^(?:\u00a0[ \t\u00a0]*)?/;

/**
 * One line with its start kept from being read as a block. A line that
 * starts with a space or a tab gets a reference for it: Markdown drops the
 * spaces and tabs at a line's start (four at a paragraph's start are code),
 * where a reference is a character of the line's words, so the spaces after
 * it stay too, and nothing after it can start a block. In a table's cell a
 * no-break space does too: the editor's reader trims a cell as JavaScript
 * trims. Otherwise a start counts after any no-break spaces, so the
 * backslash goes after them.
 *
 * @param line - The line as Tiptap wrote it.
 * @param inCell - Whether it's a table's cell.
 * @returns The line, with a backslash or a reference before a start Markdown would read.
 */
function lineAsText(line: string, inCell: boolean): string {
  const first = line.charAt(0);
  if (first === ' ' || first === '\t' || (inCell && first === '\u00a0')) {
    // A reference keeps the space, where a backslash before it would show.
    return `&#x${first.charCodeAt(0).toString(16)};${line.slice(1)}`;
  }
  const indent = INDENT.exec(line)?.[0] ?? '';
  const rest = line.slice(indent.length);
  if (
    HEADING_START.test(rest) ||
    BULLET_START.test(rest) ||
    UNDERLINE_OR_RULE.test(rest) ||
    TABLE_DELIMITER.test(rest)
  ) {
    return `${indent}\\${rest}`;
  }
  return indent + rest.replace(ORDERED_START, '$1\\$2');
}

/**
 * A paragraph as Markdown with every line's start kept as text: its first
 * line and each line after a hard break (`  \n`). A start is escaped only
 * where Markdown would read it as a block (a heading, a list, a heading's
 * underline, a rule, a table's delimiter row), so `#tag`, `5-3` or `C#` stay
 * as they are, and the spaces or tabs a line starts with are kept, as the
 * editor shows them (`&#x20; indented`). A line that a hard break leaves
 * empty is written as a backslash, which is a hard break of its own
 * (`a  \n\\\nb`), so the paragraph doesn't end there. One pass over the
 * lines, so a long paragraph costs no more than its length.
 *
 * A no-break space that ends the paragraph is written as a reference: the
 * editor's reader trims the end of a list as JavaScript trims, so a list's
 * last item lost it, and read it again as a paragraph of its own. Not right
 * after an address written out ({@link endsInAddress}), which a reference
 * would join.
 *
 * @param markdown - The paragraph as Tiptap wrote it, without hard breaks at its end.
 * @param inCell - Whether it's a table's cell, whose start keeps a no-break space too.
 * @returns The paragraph, its line starts kept as text.
 */
export function withLineStartsEscaped(markdown: string, inCell = false): string {
  const lines = markdown.split('\n');
  const written = lines
    .map((line, index) =>
      index < lines.length - 1 && BLANK_LINE.test(line) ? '\\' : lineAsText(line, inCell),
    )
    .join('\n');
  return written.endsWith('\u00a0') && !endsInAddress(written, written.length - 1)
    ? `${written.slice(0, -1)}&#xa0;`
    : written;
}

/**
 * A text without the spaces and tabs at its end, which the server never
 * shows before a line break. Read from the end, so a long run of spaces
 * inside the text costs no more than its length (a regular expression
 * anchored at the end tries again from every space in the run).
 *
 * @param text - The text.
 * @returns The text without them.
 */
export function withoutSpaceAtTheEnd(text: string): string {
  let end = text.length;
  while (end > 0 && (text[end - 1] === ' ' || text[end - 1] === '\t')) {
    end -= 1;
  }
  return text.slice(0, end);
}

/**
 * What the writer puts between a paragraph's lines in a list item nested
 * deep, in place of the line end before a line that may go without the
 * item's indentation ({@link withLaterLinesLazy}): a control character, which
 * no saved text holds (`cleanMultilineText` takes them out). The item's
 * writer sees one line, which it indents once, and the text's writer puts
 * the line end back ({@link withLazyLineEnds}).
 */
export const LAZY_LINE_END = '\u0000';

/**
 * A line that needs the indentation of the items it's in to stay in its
 * paragraph, as the server and the editor's reader read it: one that starts
 * with a space or a tab (whose width would decide where it goes), a
 * quotation's or a tag's mark or a `#`, or that holds a table's `|`. Every
 * other start that would begin a block is escaped already
 * ({@link withLineStartsEscaped}).
 */
const NEEDS_ITS_INDENTATION = /^[\s>#<]|\|/;

/**
 * A paragraph of a list item nested deep, its later lines going without the
 * item's indentation where they may: a line that goes on in a paragraph is
 * more of its words at any indentation (a lazy line, to CommonMark), unless it
 * starts a block of its own ({@link NEEDS_ITS_INDENTATION}). Such a line is
 * joined to the line above with {@link LAZY_LINE_END}, so the writers of the
 * items around it see one line and indent it once: a paragraph in a list
 * nested forty deep is written with its own lines only, not forty
 * indentations before each, and costs no more to write.
 *
 * @param paragraph - The paragraph as written, its line starts kept as text.
 * @returns The paragraph, its later lines that may go without indentation joined to the line above.
 */
export function withLaterLinesLazy(paragraph: string): string {
  const [first = '', ...later] = paragraph.split('\n');
  return later.reduce(
    (written, line) =>
      `${written}${NEEDS_ITS_INDENTATION.test(line) ? '\n' : LAZY_LINE_END}${line}`,
    first,
  );
}

/**
 * A text as written with the line ends of its lazy lines back
 * ({@link LAZY_LINE_END}), once every list item has been written.
 *
 * @param markdown - The text as written.
 * @returns The same, each lazy line on a line of its own.
 */
export function withLazyLineEnds(markdown: string): string {
  return markdown.replaceAll(LAZY_LINE_END, '\n');
}

/** A heading's opening as it's written: one to six `#`, and a space unless it has no words. */
const HEADING_OPENING = /^#{1,6}(?: |$)/;

/**
 * Whether a character is a space the editor's reader trims off a heading's
 * words: a space, a tab or a no-break space (marked trims as JavaScript does).
 *
 * @param character - The character.
 * @returns Whether it is.
 */
const isHeadingSpace = (character: string | undefined) =>
  character === ' ' || character === '\t' || character === '\u00a0';

/**
 * A heading as Markdown without the spaces around its words: spaces and
 * tabs, which the server never shows, and no-break spaces, which the
 * editor's reader trims. Written, they were dropped once the text was read
 * again, so the next save wrote the heading otherwise. One left without
 * words is its marks alone, as the editor writes one without any. Read from
 * each end, so a long run of spaces costs no more than its length.
 *
 * @param heading - The heading as Tiptap wrote it, its opening and its words.
 * @returns The heading, its words trimmed.
 */
export function withHeadingWordsTrimmed(heading: string): string {
  const opening = HEADING_OPENING.exec(heading)?.[0] ?? '';
  let start = opening.length;
  let end = heading.length;
  while (start < end && isHeadingSpace(heading[start])) {
    start += 1;
  }
  while (end > start && isHeadingSpace(heading[end - 1])) {
    end -= 1;
  }
  return start === end ? opening.trimEnd() : opening + heading.slice(start, end);
}

/**
 * Where a heading's words start and end without the spaces around them,
 * which aren't written ({@link withHeadingWordsTrimmed}), whatever their
 * formatting but not in code: what an address at either end is weighed by.
 * The server reads some addresses otherwise with a no-break space right
 * beside them, so one that stayed text became a link once the space was gone.
 *
 * @param words - The heading's words, as the editor's JSON.
 * @returns Where they start and end, counted as the editor does: a mention or an image is one.
 */
export function headingWordsSpan(words: readonly JSONContent[]): [start: number, end: number] {
  const text = words
    .map((node) => {
      const own = node.type === 'text' ? (node.text ?? '') : '-';
      return (node.marks ?? []).some((mark) => mark.type === 'code') ? '-'.repeat(own.length) : own;
    })
    .join('');
  let start = 0;
  let end = text.length;
  while (start < end && isHeadingSpace(text[start])) {
    start += 1;
  }
  while (end > start && isHeadingSpace(text[end - 1])) {
    end -= 1;
  }
  return [start, end];
}

/**
 * A heading's closing mark, as CommonMark reads it: a run of `#` at the end
 * of its words, after a space or a tab or as all of them, and only spaces or
 * tabs after it.
 */
const CLOSING_MARK = /(^|[ \t])(#*)#([ \t]*)$/;

/**
 * A heading as Markdown with its end kept as text: a run of `#` at the end
 * of its words, after a space or a tab (`Step #`) or as all of them (`#`),
 * gets a backslash before its last `#` (`## Step \#`, `## \#`), or the
 * server would take it for the heading's closing mark and drop it (and so
 * would the editor, once the text was read again). `C#` stays as it is.
 *
 * @param heading - The heading as Tiptap wrote it, its opening and its words.
 * @returns The heading, its end kept as text.
 */
export function withHeadingEndAsText(heading: string): string {
  const opening = HEADING_OPENING.exec(heading)?.[0] ?? '';
  return opening + heading.slice(opening.length).replace(CLOSING_MARK, '$1$2\\#$3');
}

/**
 * A paragraph's words as they're written, without what the server never
 * shows at the end of a line: the spaces and tabs before a hard break, also
 * across texts with formatting of their own (in bold, Tiptap would write
 * `**three **`, which the server shows as text), and hard breaks and spaces
 * at the paragraph's end (the backslash of an empty line there would show
 * as a backslash). Spaces in code show in its box, so they stay.
 *
 * @param content - The paragraph's words, mentions, images and hard breaks, as the editor's JSON.
 * @returns The same, without spaces at a line's end or a hard break at the end.
 */
export function withLineEndsTrimmed(content: readonly JSONContent[]): JSONContent[] {
  const written: JSONContent[] = [];
  /** Takes the spaces off the end of the line written so far, from as many texts as hold them. */
  const trimLineEnd = () => {
    let last = written.at(-1);
    // Code shows its spaces in its box, so they stay.
    while (last?.type === 'text' && !(last.marks ?? []).some((mark) => mark.type === 'code')) {
      const text = withoutSpaceAtTheEnd(last.text ?? '');
      if (text !== '') {
        written[written.length - 1] = { ...last, text };
        return;
      }
      written.pop();
      last = written.at(-1);
    }
  };
  content.forEach((node) => {
    if (node.type === 'hardBreak') {
      trimLineEnd();
    }
    written.push(node);
  });
  trimLineEnd();
  while (written.at(-1)?.type === 'hardBreak') {
    written.pop();
    trimLineEnd();
  }
  return written;
}
