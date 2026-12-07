/**
 * @file Blank lines and the spaces a paragraph starts with, shared by the
 * tests of the server's renderer and of the editor: an empty paragraph, or
 * one of only line breaks, is written as lines of a no-break space so
 * readers see the blank space the editor shows; blank lines that readers
 * never see make no paragraph; and the spaces a paragraph starts with are
 * kept, which also keeps it out of a list right above it. What a reader
 * sees is given as `shownShape` (`tests/ui/shown-shape.ts`) has it.
 */

/**
 * One text: what it holds, the Markdown, what the editor writes back (and
 * again once that's read), and what the editor and a reader see, of the
 * Markdown and of what's written.
 */
export type BlankLineCase = readonly [
  what: string,
  markdown: string,
  written: string,
  shown: string,
];

/** Texts with blank space, with how the editor writes them and what's shown. */
const BLANK_LINE_CASES: readonly BlankLineCase[] = [
  [
    'an empty paragraph',
    'One\n\n&nbsp;\n\nTwo',
    'One\n\n&nbsp;\n\nTwo',
    '<P>One</P><P>␣</P><P>Two</P>',
  ],
  [
    'two empty paragraphs',
    'One\n\n&nbsp;\n\n&nbsp;\n\nTwo',
    'One\n\n&nbsp;\n\n&nbsp;\n\nTwo',
    '<P>One</P><P>␣</P><P>␣</P><P>Two</P>',
  ],
  [
    'a paragraph of two line breaks',
    'One\n\n&nbsp;  \n&nbsp;  \n&nbsp;\n\nTwo',
    'One\n\n&nbsp;  \n&nbsp;  \n&nbsp;\n\nTwo',
    '<P>One</P><P>␣␣␣</P><P>Two</P>',
  ],
  [
    'an empty paragraph in a quote',
    '> One\n>\n> &nbsp;\n>\n> Two',
    '> One\n>\n> &nbsp;\n>\n> Two',
    '<BLOCKQUOTE><P>One</P><P>␣</P><P>Two</P></BLOCKQUOTE>',
  ],
  [
    'an empty paragraph in a list item',
    '- One\n\n  &nbsp;\n\n  Two',
    '- One\n\n  &nbsp;\n\n  Two',
    '<UL><LI>One¶␣¶Two</LI></UL>',
  ],
  [
    'an empty paragraph between two lists',
    '- One\n\n&nbsp;\n\n- Two',
    '- One\n\n&nbsp;\n\n- Two',
    '<UL><LI>One</LI></UL><P>␣</P><UL><LI>Two</LI></UL>',
  ],
  [
    'blank lines between paragraphs, which readers never see',
    'One\n\n\n\n\nTwo',
    'One\n\nTwo',
    '<P>One</P><P>Two</P>',
  ],
  [
    'empty paragraphs at the start and the end, which are left out',
    '&nbsp;\n\nOne\n\n&nbsp;',
    'One',
    '<P>One</P>',
  ],
  [
    'a no-break space at the end of a list’s last item',
    '- One\u00a0\n\nTwo',
    '- One&#xa0;\n\nTwo',
    '<UL><LI>One</LI></UL><P>Two</P>',
  ],
  [
    'spaces at a paragraph’s start',
    'One\n\n&#x20;  Two',
    'One\n\n&#x20;  Two',
    '<P>One</P><P>···Two</P>',
  ],
  ['a tab at a paragraph’s start', '&#x9;One', '&#x9;One', '<P>····One</P>'],
  [
    'spaces at the start of a paragraph after a nested list',
    '- One\n  - Two\n\n&#x20; Three',
    '- One\n  - Two\n\n&#x20; Three',
    '<UL><LI>One<UL><LI>Two</LI></UL></LI></UL><P>··Three</P>',
  ],
  [
    'spaces between a task’s box and its words, which are the box’s',
    '- [x]  Two',
    '- [x] Two',
    '<UL><LI>☑Two</LI></UL>',
  ],
  [
    'spaces at the start of a quote’s paragraph',
    '> &#x20; One',
    '> &#x20; One',
    '<BLOCKQUOTE><P>··One</P></BLOCKQUOTE>',
  ],
];

export default BLANK_LINE_CASES;
