/**
 * @file The start of each line of a paragraph as the editor writes it, so
 * that text stays text: a line that starts the way Markdown starts a block
 * (`# Heading`, `- item`, `1. item`, `-- -`, `===` or a table's `--- | ---`
 * under a line, four spaces) gets a backslash or a reference before it, and
 * nothing else in the text changes. Tiptap escapes only ``\ ` * _ [ ] ~``,
 * so `\# Heading` read from a text, or a `# ` left after undoing a heading,
 * became a heading once it was saved. Loaded only with the editor
 * (`MarkdownField`'s `import()`).
 */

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
 * `C#` stay as they are. One pass over the lines, so a long paragraph costs
 * no more than its length.
 *
 * @param markdown - The paragraph as Tiptap wrote it.
 * @returns The paragraph, its line starts kept as text.
 */
export function withLineStartsEscaped(markdown: string): string {
  return markdown
    .split('\n')
    .map((line, index) => lineAsText(line, index === 0))
    .join('\n');
}
