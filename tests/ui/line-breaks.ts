/**
 * @file Line breaks the editor writes so a paragraph stays one, shared by
 * the tests of the server's renderer and of the editor: two in a row, or one
 * at a paragraph's start, would leave an empty line, which ends a paragraph,
 * so that line is a backslash, Markdown's other line break.
 */

/**
 * One text: where its line breaks are, the Markdown, what the editor writes
 * back and how many line breaks a reader sees, all in one paragraph.
 */
export type LineBreakCase = readonly [
  what: string,
  markdown: string,
  written: string,
  breaks: number,
];

/** Texts with line breaks that leave a line empty, with how the editor writes them. */
const LINE_BREAK_CASES: readonly LineBreakCase[] = [
  ['two in a row', 'One  \n\\\nTwo', 'One  \n\\\nTwo', 2],
  ['three in a row', 'One  \n\\\n\\\nTwo', 'One  \n\\\n\\\nTwo', 3],
  ['one at the start', '\\\nOne', '\\\nOne', 1],
  ['two in a row between bold words', '**One**  \n\\\n**Two**', '**One**  \n\\\n**Two**', 2],
  ['two in a row in a quote', '> One  \n> \\\n> Two', '> One  \n> \\\n> Two', 2],
  ['two in a row in a list item', '- One  \n\\\nTwo', '- One  \n  \\\n  Two', 2],
];

export default LINE_BREAK_CASES;
