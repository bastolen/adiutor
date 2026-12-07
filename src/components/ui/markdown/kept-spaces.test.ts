/**
 * @file Tests for showing a text's spaces as they were written: the
 * renderer's step that turns the spaces a browser would collapse into
 * no-break spaces, at a line's start and in a run, across formatting, and
 * that leaves code and table cells as they are, after a line break too.
 */
import type { Element, Root } from 'hast';
import { describe, expect, it } from 'vitest';

import markdownTree, { textOf } from './tree';

/** A no-break space, written short so the expected texts stay readable. */
const N = '\u00a0';

/** What a page gives with a text. */
const OPTIONS = {
  id: 'text',
  footnoteLabel: 'Footnotes',
  /**
   * Names the link back from a footnote.
   *
   * @param number - The footnote's number.
   * @returns The name.
   */
  footnoteBackLabel: (number: number) => `Back to reference ${number}`,
};

/**
 * The first element of a tree with a tag name, depth first.
 *
 * @param tree - The tree.
 * @param tagName - The tag name.
 * @returns The element.
 */
function first(tree: Root | null, tagName: string): Element {
  const waiting = [...(tree?.children ?? [])];
  for (let node = waiting.shift(); node; node = waiting.shift()) {
    if (node.type === 'element') {
      if (node.tagName === tagName) {
        return node;
      }
      waiting.unshift(...node.children);
    }
  }
  throw new Error(`No ${tagName} in the tree`);
}

/**
 * The texts of a tree's first two header cells.
 *
 * @param tree - The tree.
 * @returns Their texts.
 */
function first2(tree: Root | null): string[] {
  const row = first(tree, 'tr');
  return row.children
    .filter((cell): cell is Element => cell.type === 'element')
    .slice(0, 2)
    .map((cell) => textOf(cell));
}

/**
 * The text of a text's first element with a tag name, as rendered.
 *
 * @param markdown - The text.
 * @param tagName - The tag name.
 * @returns Its text.
 */
const shown = (markdown: string, tagName = 'p') =>
  textOf(first(markdownTree(markdown, OPTIONS), tagName));

describe('keptSpaces', () => {
  it.each([
    ['one space between words', 'One two three', 'One two three'],
    ['a run of spaces', 'One   two', `One ${N}${N}two`],
    ['spaces at a paragraph’s start', '&#x20;  One', `${N}${N}${N}One`],
    ['spaces after a line break', 'One  \n&#x20; two', `One\n${N}${N}two`],
    ['spaces after a line break of a backslash', 'One\\\n&#x20;two', `One\n${N}two`],
    ['a no-break space and a space after it', `One${N} two`, `One${N} two`],
  ])('shows %s as written', (_what, markdown, text) => {
    expect(shown(markdown)).toBe(text);
  });

  it.each([
    ['at a line’s start', '&#x9;One', `${N}${N}${N}${N}One`],
    ['after a word', 'a\tb', `a ${N}${N}b`],
    ['at a tab stop', 'abcd\te', `abcd ${N}${N}${N}e`],
    ['after a line break', 'One  \nab&#x9;c', `One\nab ${N}c`],
  ])('shows a tab %s as the spaces up to the next multiple of four', (_what, markdown, text) => {
    expect(shown(markdown)).toBe(text);
  });

  it('reads a run that goes on in bold, italics or a link as one', () => {
    expect(shown('One  **two**  *three*')).toBe(`One ${N}two ${N}three`);
    expect(shown('One *&#x20;two*')).toBe(`One ${N}two`);
    expect(
      textOf(first(markdownTree('One  [two  three](https://adiutor.dev)', OPTIONS), 'a')),
    ).toContain(`two ${N}three`);
  });

  it.each([
    ['a list item', '- &#x20; One  two', 'li', `${N}${N}One ${N}two`],
    ['a quote', '> &#x20; One  two', 'blockquote', `${N}${N}One ${N}two`],
    ['a heading', '## One  two', 'h2', `One ${N}two`],
    ['a task', '- [x] &#x20;One', 'li', `${N}One`],
  ])('keeps the spaces in %s', (_what, markdown, tagName, text) => {
    expect(shown(markdown, tagName)).toContain(text);
  });

  it('leaves the spaces in code inside a sentence, which keeps them itself, and counts it as a word', () => {
    const tree = markdownTree('One `two  three`  four', OPTIONS);

    expect(textOf(first(tree, 'code'))).toBe('two  three');
    expect(textOf(first(tree, 'p'))).toBe(`One two  three ${N}four`);
  });

  it.each([
    ['of only spaces', 'One  \n`  ` two', '  '],
    ['that starts with spaces', 'One\n`\t two` three', '\t two'],
    ['inside bold', '**One  \n`  two`**', '  two'],
  ])(
    'keeps the spaces of code %s after a line break, which the next step would trim',
    (_what, markdown, code) => {
      expect(shown(markdown, 'code')).toBe(code);
    },
  );

  it('leaves a block of code as it was written', () => {
    expect(shown('```\n  One  two\n\tthree\n```', 'code')).toBe('  One  two\n\tthree\n');
  });

  it('keeps the spaces in a table’s cell, a reference at its start too', () => {
    const tree = markdownTree('| One  two | &#x20;three |\n| --- | --- |', OPTIONS);
    const [one, two] = first2(tree);

    expect(one).toBe(`One ${N}two`);
    expect(two).toBe(`${N}three`);
  });

  it.each([
    ['two spaces', '- [x]  two', 'two'],
    ['a tab and a space', '- [x]\t two', 'two'],
    ['a space and a reference', '- [x] &#x20;two', `${N}two`],
    ['two spaces and a reference', '- [x]  &#x20;two', `${N}two`],
    ['spaces before bold', '- [x]  **two**', 'two'],
    ['two spaces, the words going on on the next line', '- [x]  two\n  three', 'two\nthree'],
    ['a tab, the words going on after a line break', '- [x]\t two  \n  three', 'two\nthree'],
  ])(
    'shows no space for %s between a task’s box and its words, but one written as a reference',
    (_what, markdown, text) => {
      // The renderer puts one space of its own after the box, which the page collapses into its gap.
      expect(shown(markdown, 'li')).toBe(` ${text}`);
    },
  );
});
