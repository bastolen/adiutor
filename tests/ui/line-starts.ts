/**
 * @file Lines that start the way Markdown starts a block but are text,
 * shared by the tests of the server's renderer and of the editor: the editor
 * writes each back so the server still shows it as text, never as a heading,
 * a list, a rule or code.
 */

/**
 * One text: what it starts like, the Markdown, what the editor writes back and
 * the words a reader sees.
 */
export type LineStartCase = readonly [
  what: string,
  markdown: string,
  written: string,
  shown: string,
];

/** Texts whose lines start like a block, with how the editor writes them and what's shown. */
const LINE_START_CASES: readonly LineStartCase[] = [
  ['an escaped heading', '\\# Heading', '\\# Heading', '# Heading'],
  ['a heading written as a reference', '&num; Heading', '\\# Heading', '# Heading'],
  ['an ordered list written as a reference', '1&period; First', '1\\. First', '1. First'],
  ['an escaped list', '\\- First', '\\- First', '- First'],
  ['an escaped list with a plus', '\\+ First', '\\+ First', '+ First'],
  ['an underline after a line', 'Note  \n\\===', 'Note  \n\\===', '==='],
  ['a rule', '\\---', '\\---', '---'],
  [
    'four spaces, after another paragraph',
    'Intro\n\n&#x20;&#x20;&#x20;&#x20;code',
    'Intro\n\n&#x20;   code',
    '    code',
  ],
  ['a heading in a list item', '- \\# Heading', '- \\# Heading', '# Heading'],
  ['a rule with spaces in it', '\\-- -', '\\-- -', '-- -'],
  ['a heading after a space', 'Intro\n\n&#x20;# Heading', 'Intro\n\n&#x20;# Heading', '# Heading'],
  ['a table row after a line', 'a | b  \n\\--- | ---', 'a | b  \n\\--- | ---', '--- | ---'],
  ['a heading after a no-break space', '&nbsp;# Heading', '\u00a0\\# Heading', '# Heading'],
];

export default LINE_START_CASES;
