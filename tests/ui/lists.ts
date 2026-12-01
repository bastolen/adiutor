/**
 * @file Lists the editor writes and reads as the server does, shared by the
 * tests of the server's renderer and of the editor: an item's later lines
 * stay in it, and only numbers of one to nine digits start a numbered list.
 */

/**
 * One text: what it holds, the Markdown, what the editor writes back, and
 * what a reader sees: how many items, and how many line breaks in them.
 */
export type ListCase = readonly [
  what: string,
  markdown: string,
  written: string,
  items: number,
  breaks: number,
];

/** Lists, with how the editor writes them and what's shown. */
const LIST_CASES: readonly ListCase[] = [
  ['a hash tag on an item’s later line', '- One  \n  #tag', '- One  \n  #tag', 1, 1],
  [
    'a hash tag on an item’s later line, written without indentation',
    '- One  \n#tag',
    '- One  \n  #tag',
    1,
    1,
  ],
  ['a numbered item’s later line', '1. One  \n   #tag', '1. One  \n   #tag', 1, 1],
  ['a later line in an item numbered 10', '10. One  \n    #tag', '10. One  \n    #tag', 1, 1],
  ['a later line in an item numbered 100', '100. One  \n     Two', '100. One  \n     Two', 1, 1],
  ['a to-do’s later line', '- [ ] One  \n  #tag', '- [ ] One  \n  #tag', 1, 1],
  [
    'a numbered list with a list inside it',
    '10. One\n\n    - Two  \n      #tag',
    '10. One\n    - Two  \n      #tag',
    2,
    1,
  ],
  [
    'a numbered list from 99 inside an item',
    '- One\n\n  99. Two  \n      #tag',
    '- One\n  \n  99. Two  \n      #tag',
    2,
    1,
  ],
  ['bullet lists one after the other', '- One\n\n* Two', '- One\n\n* Two', 2, 0],
  ['an item that starts with a list', '1. \n   - Two', '1.\n   - Two', 2, 0],
  ['a later number under an item’s words', '- One\n  2. Two', '- One  \n  2\\. Two', 1, 1],
  ['a numbered list from 0', '0. One\n1. Two', '0. One\n1. Two', 2, 0],
];

/** Lines that look like a numbered list to Tiptap, but not to the server, which shows them as text. */
export const NOT_LIST_CASES: readonly (readonly [what: string, markdown: string])[] = [
  ['a letter', 'a. Introduction'],
  ['a capital letter', 'B) Scope'],
  ['a Roman numeral', 'iv. Results'],
  ['a number of ten digits', '1234567890. A long number'],
];

export default LIST_CASES;
