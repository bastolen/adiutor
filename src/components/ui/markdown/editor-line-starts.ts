/**
 * @file The start of each line of a paragraph as the editor writes it, so
 * that text stays text: a line that starts the way Markdown starts a block
 * (`# Heading`, `- item`, `1. item`, `-- -`, `===` or a table's `--- | ---`
 * under a line, four spaces) gets a backslash or a reference before it, and
 * nothing else in the text changes. Tiptap escapes only ``\ ` * _ [ ] ~``,
 * so `\# Heading` read from a text, or a `# ` left after undoing a heading,
 * became a heading once it was saved. A line left empty by a line break
 * (two in a row, or one at the paragraph's start) is written as a backslash,
 * Markdown's other line break, since an empty line would end the paragraph.
 * A heading's end is kept as text too: a `#` at its end after a space would
 * be read as its closing mark, and dropped.
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import type { JSONContent } from '@tiptap/react';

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

/** Spaces and tabs at the end of a text, which the server never shows before a line break. */
const TRAILING_SPACE = /[ \t]+$/;

/** Four spaces or a tab at the start of a paragraph: code, to Markdown. */
const CODE_INDENT = /^(?: {4}|[ ]{0,3}\t)/;

/**
 * The spaces and tabs a line starts with, which Markdown allows before a
 * block's start, and no-break spaces, which Tiptap's own reader of an ordered
 * list takes for indentation too.
 */
const INDENT = /^[ \t\u00a0]*/;

/**
 * One line with its start kept from being read as a block. A start counts
 * after any spaces and tabs (a list item's later lines carry their own), so
 * the backslash goes after them.
 *
 * @param line - The line as Tiptap wrote it.
 * @param first - Whether it's the paragraph's first line (only there can it be code).
 * @returns The line, with a backslash or a reference before a start Markdown would read.
 */
function lineAsText(line: string, first: boolean): string {
  if (first && CODE_INDENT.test(line)) {
    // A reference keeps the space, where a backslash before it would show.
    return `&#x${line.charCodeAt(0).toString(16)};${line.slice(1)}`;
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
 * underline, a rule, a table's delimiter row, code), so `#tag`, `5-3` or
 * `C#` stay as they are. A line that a hard break leaves empty is written as
 * a backslash, which is a hard break of its own (`a  \n\\\nb`), so the
 * paragraph doesn't end there. One pass over the lines, so a long paragraph
 * costs no more than its length.
 *
 * @param markdown - The paragraph as Tiptap wrote it, without hard breaks at its end.
 * @returns The paragraph, its line starts kept as text.
 */
export function withLineStartsEscaped(markdown: string): string {
  const lines = markdown.split('\n');
  return lines
    .map((line, index) =>
      index < lines.length - 1 && BLANK_LINE.test(line) ? '\\' : lineAsText(line, index === 0),
    )
    .join('\n');
}

/** A heading's opening as Tiptap writes it: one to six `#` and a space. */
const HEADING_OPENING = /^#{1,6} /;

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
 * as a backslash).
 *
 * @param content - The paragraph's words, mentions, images and hard breaks, as the editor's JSON.
 * @returns The same, without spaces at a line's end or a hard break at the end.
 */
export function withLineEndsTrimmed(content: readonly JSONContent[]): JSONContent[] {
  const written: JSONContent[] = [];
  /** Takes the spaces off the end of the line written so far, from as many texts as hold them. */
  const trimLineEnd = () => {
    let last = written.at(-1);
    while (last?.type === 'text') {
      const text = (last.text ?? '').replace(TRAILING_SPACE, '');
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
