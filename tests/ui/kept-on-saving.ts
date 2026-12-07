/**
 * @file Texts the editor writes so that readers get what it shows, shared
 * by the tests of the server's renderer and of the editor: a heading that
 * ends in a `#`, a task or an item without words, a box with nothing after
 * it (text to the server, and an item of the list it stands in), a box at
 * the end of its line with its words on the next, a rule in a list item, a numbered list that
 * reaches ten digits, and a table pasted with cells that span or header
 * cells out of place. What a reader sees is given as `shownShape`
 * (`tests/ui/shown-shape.ts`) has it.
 */

/**
 * One text: what it holds, the Markdown, what the editor writes back (and
 * again once that's read), and what the editor and a reader of what's
 * written see.
 */
export type SavingCase = readonly [what: string, markdown: string, written: string, shown: string];

/** Texts, with how the editor writes them and what's shown. */
const SAVING_CASES: readonly SavingCase[] = [
  ['a heading that ends in a #', '## Step \\#', '## Step \\#', '<H>Step #</H>'],
  ['a heading that ends in two #', '## Step #\\#', '## Step #\\#', '<H>Step ##</H>'],
  ['a heading of only a #', '## \\#', '## \\#', '<H>#</H>'],
  ['a heading that ends in a # after a tab', '## Step\t\\#', '## Step\t\\#', '<H>Step····#</H>'],
  ['a heading that ends in C#', '## Written in C#', '## Written in C#', '<H>Written in C#</H>'],
  [
    'a task without words',
    '- [x] &nbsp;\n- [ ] Call back',
    '- [x] &nbsp;\n- [ ] Call back',
    '<UL><LI>☑</LI><LI>☐Call back</LI></UL>',
  ],
  [
    'boxes with nothing after them, which are text',
    '- [x] \n- [ ] ',
    '- \\[x\\]\n- \\[ \\]',
    '<UL><LI>[x]</LI><LI>[ ]</LI></UL>',
  ],
  [
    'a box with no words before a bullet item',
    '- [x] \n- Call back',
    '- \\[x\\]\n- Call back',
    '<UL><LI>[x]</LI><LI>Call back</LI></UL>',
  ],
  [
    'a box with no words between bullet items',
    '- Call\n- [x] \n- back',
    '- Call\n- \\[x\\]\n- back',
    '<UL><LI>Call</LI><LI>[x]</LI><LI>back</LI></UL>',
  ],
  [
    'a box with no words and a task in it after a bullet item',
    '- Call\n- [ ]  \n  - [x] back',
    '- Call\n- \\[ \\]\n  - [x] back',
    '<UL><LI>Call</LI><LI>[ ]<UL><LI>☑back</LI></UL></LI></UL>',
  ],
  [
    'a box with no words in a nested list after a bullet item',
    '1. Steps\n   - Call\n   - [ ] ',
    '1. Steps\n   - Call\n   - \\[ \\]',
    '<OL><LI>Steps<UL><LI>Call</LI><LI>[ ]</LI></UL></LI></OL>',
  ],
  [
    'a box at the end of its line, its words on the next',
    '- [x]\n  Call back',
    '- [x] Call back',
    '<UL><LI>☑Call back</LI></UL>',
  ],
  [
    'a rule under an item’s words',
    '- Call back\n  ***',
    '- Call back\n  ***',
    '<UL><LI>Call back<HR></HR></LI></UL>',
  ],
  [
    'a rule under a task’s words',
    '- [ ] Call back\n  ***',
    '- [ ] Call back\n  ***',
    '<UL><LI>☐Call back<HR></HR></LI></UL>',
  ],
  [
    'a rule under a task without words',
    '- [ ] &nbsp;\n  ***',
    '- [ ] &nbsp;\n  ***',
    '<UL><LI>☐<HR></HR></LI></UL>',
  ],
  ['a rule in an item without words', '-\n  ***', '-\n  ***', '<UL><LI><HR></HR></LI></UL>'],
  [
    'a task without words with a task in it',
    '- [ ] &nbsp;\n  - [x] Call back',
    '- [ ] &nbsp;\n  - [x] Call back',
    '<UL><LI>☐<UL><LI>☑Call back</LI></UL></LI></UL>',
  ],
  [
    'an item without words before a paragraph',
    '- &nbsp;\n\n  Call back',
    '- &nbsp;\n\n  Call back',
    '<UL><LI>¶Call back</LI></UL>',
  ],
  [
    'a numbered item without words before a paragraph',
    '1. &nbsp;\n\n   Call back\n2. Close',
    '1. &nbsp;\n\n   Call back\n2. Close',
    '<OL><LI>¶Call back</LI><LI>Close</LI></OL>',
  ],
  [
    'an item without words before a heading',
    '- &nbsp;\n  ## Steps',
    '- &nbsp;\n  ## Steps',
    '<UL><LI><H>Steps</H></LI></UL>',
  ],
  [
    'an item without words before a list from 99',
    '- &nbsp;\n  \n  99. Call back',
    '- &nbsp;\n  \n  99. Call back',
    '<UL><LI><OL><LI>Call back</LI></OL></LI></UL>',
  ],
  [
    'an item without words before a list',
    '-\n  - Call back',
    '-\n  - Call back',
    '<UL><LI><UL><LI>Call back</LI></UL></LI></UL>',
  ],
  [
    'an item without words before a quote',
    '1.\n   > Call back',
    '1.\n   > Call back',
    '<OL><LI><BLOCKQUOTE><P>Call back</P></BLOCKQUOTE></LI></OL>',
  ],
  [
    'a numbered list that reaches ten digits',
    '999999998. One\n999999999. Two\n999999999. Three',
    '999999998. One\n999999999. Two\n999999999. Three',
    '<OL><LI>One</LI><LI>Two</LI><LI>Three</LI></OL>',
  ],
  [
    'a numbered list that reaches ten digits, with a paragraph in an item',
    '999999999. One\n999999999. Two\n\n           Three',
    '999999999. One\n999999999. Two\n\n           Three',
    '<OL><LI>One</LI><LI>Two¶Three</LI></OL>',
  ],
];

/**
 * One table pasted with its formatting: what it holds, its HTML, what the
 * editor writes, and what the editor and a reader of what's written see.
 */
export type PastedTableCase = readonly [what: string, html: string, written: string, shown: string];

/**
 * Tables with cells that span columns or rows, or with header cells out of
 * place, which the editor makes the grid Markdown has.
 */
export const PASTED_TABLE_CASES: readonly PastedTableCase[] = [
  [
    'a header cell over two columns',
    '<table><tr><th colspan="2">Steps</th></tr><tr><td>Open</td><td>Close</td></tr></table>',
    '| Steps |       |\n| ----- | ----- |\n| Open  | Close |',
    '<TR><TH>Steps</TH><TH></TH></TR><TR><TD>Open</TD><TD>Close</TD></TR>',
  ],
  [
    'a cell over two rows',
    '<table><tr><th>Step</th><th>Who</th></tr><tr><td rowspan="2">Open</td><td>Sam</td></tr><tr><td>Kim</td></tr></table>',
    '| Step | Who |\n| ---- | --- |\n| Open | Sam |\n|      | Kim |',
    '<TR><TH>Step</TH><TH>Who</TH></TR><TR><TD>Open</TD><TD>Sam</TD></TR><TR><TD></TD><TD>Kim</TD></TR>',
  ],
  [
    'a cell over two columns and two rows',
    '<table><tr><th>A</th><th>B</th><th>C</th></tr><tr><td colspan="2" rowspan="2">Open</td><td>Sam</td></tr><tr><td>Kim</td></tr></table>',
    '| A    | B   | C   |\n| ---- | --- | --- |\n| Open |     | Sam |\n|      |     | Kim |',
    '<TR><TH>A</TH><TH>B</TH><TH>C</TH></TR><TR><TD>Open</TD><TD></TD><TD>Sam</TD></TR><TR><TD></TD><TD></TD><TD>Kim</TD></TR>',
  ],
  [
    'a header cell over no columns',
    '<table><tr><th colspan="0">Step</th><th>Who</th></tr><tr><td>Open</td><td>Sam</td><td>Kim</td></tr></table>',
    '| Step | Who |     |\n| ---- | --- | --- |\n| Open | Sam | Kim |',
    '<TR><TH>Step</TH><TH>Who</TH><TH></TH></TR><TR><TD>Open</TD><TD>Sam</TD><TD>Kim</TD></TR>',
  ],
  [
    'header cells at the start of each row',
    '<table><tr><th>Step</th><th>Who</th></tr><tr><th>Open</th><td>Sam</td></tr></table>',
    '| Step | Who |\n| ---- | --- |\n| Open | Sam |',
    '<TR><TH>Step</TH><TH>Who</TH></TR><TR><TD>Open</TD><TD>Sam</TD></TR>',
  ],
  [
    'no header cells',
    '<table><tr><td>Step</td><td>Who</td></tr><tr><td>Open</td><td>Sam</td></tr></table>',
    '| Step | Who |\n| ---- | --- |\n| Open | Sam |',
    '<TR><TH>Step</TH><TH>Who</TH></TR><TR><TD>Open</TD><TD>Sam</TD></TR>',
  ],
];

export default SAVING_CASES;
