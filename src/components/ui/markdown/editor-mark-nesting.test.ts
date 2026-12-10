/**
 * @file Tests for handing formatting to Tiptap's Markdown writer: marks
 * nested in the order they open, and the letters next to them that are
 * written as character references. What's written of it and shown to readers
 * is in `formatting.differential.test.tsx`.
 */
import type { JSONContent } from '@tiptap/react';
import { describe, expect, it } from 'vitest';

import cpuTimeOf from '../../../../tests/cpu-time';
import withMarksNested, {
  codePiece,
  holdsReferenceMark,
  withReferencesWritten,
} from './editor-mark-nesting';

/**
 * A text with formatting.
 *
 * @param text - The text.
 * @param marks - The types of its marks.
 * @returns It, as the editor's JSON.
 */
const words = (text: string, ...marks: string[]): JSONContent => ({
  type: 'text',
  text,
  marks: marks.map((type) => ({ type })),
});

/** A line break. */
const LINE_BREAK: JSONContent = { type: 'hardBreak' };

/**
 * Nests the marks of a paragraph.
 *
 * @param content - Its words.
 * @param refers - Whether letters may be written as references.
 * @returns Its words, nested.
 */
const nestedWords = (content: JSONContent[], refers = true): JSONContent[] =>
  withMarksNested({ type: 'doc', content: [{ type: 'paragraph', content }] }, refers).content?.[0]
    ?.content ?? [];

/**
 * The marks of a paragraph's words once they're nested, the outermost first
 * and each with the number of its opening (`bold1 italic2`).
 *
 * @param content - The words.
 * @returns The marks of each node.
 */
const openings = (...content: JSONContent[]): string[] =>
  nestedWords(content).map((node) =>
    (node.marks ?? []).map(({ type, attrs }) => `${type}${String(attrs?.opening)}`).join(' '),
  );

/**
 * A paragraph's words once they're ready, with the references in them
 * written out.
 *
 * @param content - The words.
 * @returns The text of each node.
 */
const texts = (...content: JSONContent[]): string[] =>
  nestedWords(content).map(({ text }) => withReferencesWritten(text ?? ''));

describe('withMarksNested', () => {
  it('closes a mark with the one around it and opens it again after it', () => {
    expect(
      openings(words('one ', 'bold'), words('two', 'bold', 'italic'), words('three', 'italic')),
    ).toEqual(['bold1', 'bold1 italic2', 'italic3']);
  });

  it('nests marks that open together by how long they last, the longest outside', () => {
    expect(openings(words('one', 'bold', 'italic'), words('two', 'italic'))).toEqual([
      'italic1 bold2',
      'italic1',
    ]);
  });

  it('measures a mark only up to where the one around it closes', () => {
    expect(
      openings(
        words('a', 'bold'),
        words('b', 'bold', 'italic', 'strike'),
        words('c', 'italic', 'strike'),
        words('d', 'strike'),
      ),
    ).toEqual(['bold1', 'bold1 italic2 strike3', 'strike4 italic5', 'strike4']);
  });

  it('keeps code innermost, and ends it where other formatting opens', () => {
    const content = nestedWords([words('one', 'code'), words('two', 'code', 'bold')]);

    expect(content.map((node) => node.marks?.map(({ type }) => type))).toEqual([
      ['code'],
      ['bold', 'code'],
    ]);
    expect(codePiece(content[0])).not.toBe(codePiece(content[1]));
  });

  it('gives code cut in parts the whole of its text', () => {
    const content = nestedWords([words('one`', 'code'), words('two', 'code')]);

    expect(content.map((node) => node.marks?.[0]?.attrs?.code)).toEqual(['one`two', 'one`two']);
  });

  it('closes every mark at a line break', () => {
    expect(
      openings(words('one', 'bold', 'strike'), LINE_BREAK, words('two', 'bold', 'strike')),
    ).toEqual(['bold1 strike2', '', 'bold3 strike4']);
  });

  it('keeps two links next to each other apart', () => {
    /**
     * A link.
     *
     * @param text - Its text.
     * @param href - Its address.
     * @returns It, as the editor's JSON.
     */
    const link = (text: string, href: string) => ({
      type: 'text',
      text,
      marks: [{ type: 'link', attrs: { href } }],
    });

    expect(
      openings(
        link('one', 'https://adiutor.dev/a'),
        link('two', 'https://adiutor.dev/a'),
        link('three', 'https://adiutor.dev/b'),
      ),
    ).toEqual(['link1', 'link1', 'link2']);
  });

  it('leaves a space at the edge of formatting outside it, and one between its words inside', () => {
    expect(openings(words('one', 'bold'), words(' ', 'bold'), words('two'))).toEqual([
      'bold1',
      '',
      '',
    ]);
    expect(
      openings(words('one', 'bold'), words(' ', 'bold', 'italic'), words('two', 'bold')),
    ).toEqual(['bold1', 'bold1', 'bold1']);
  });

  it('opens no mark again on a space, but on the words after it', () => {
    expect(
      openings(
        words('one', 'bold'),
        words('two', 'bold', 'italic'),
        words(' ', 'italic', 'strike'),
        words('three', 'italic'),
      ),
    ).toEqual(['bold1', 'bold1 italic2', '', 'italic3']);
  });

  it.each<[what: string, content: JSONContent[], written: string[]]>([
    ['after bold that ends in punctuation', [words('a:', 'bold'), words('50')], ['a:', '&#x35;0']],
    [
      'before bold that starts with it',
      [words('user'), words('(s)', 'bold')],
      ['use&#x72;', '(s)'],
    ],
    [
      'between marks, once for both',
      [words('a.', 'bold'), words('b'), words('(c)', 'italic')],
      ['a.', '&#x62;', '(c)'],
    ],
    ['that takes two places', [words('a:', 'bold'), words('😀')], ['a:', '&#x1f600;']],
    [
      'next to an address in code, which is no link',
      [words('Open'), words('https://adiutor.dev/a', 'bold', 'code'), words('s')],
      ['Ope&#x6e;', 'https://adiutor.dev/a', '&#x73;'],
    ],
    [
      'before a bracket with an address in it',
      [words('Docs'), words('(https://adiutor.dev/docs)', 'bold')],
      ['Doc&#x73;', '(https://adiutor.dev/docs)'],
    ],
    [
      'between a mark and an address',
      [words('a.', 'bold'), words('b', 'italic'), words('www.adiutor.dev', 'bold')],
      ['a.', '&#x62;', 'www.adiutor.dev'],
    ],
    [
      'after one that had to be, which is punctuation then',
      [words('a.', 'bold'), words('b', 'italic'), words('cd')],
      ['a.', '&#x62;', '&#x63;d'],
    ],
  ])('writes a letter %s as a reference', (_what, content, written) => {
    expect(texts(...content)).toEqual(written);
  });

  it.each<[what: string, content: JSONContent[]]>([
    ['inside a word', [words('un', 'bold'), words('do')]],
    ['before a space', [words('a:', 'bold'), words(' 50')]],
    ['before punctuation', [words('a:', 'bold'), words(', b')]],
    ['next to code', [words('a:', 'code'), words('50')]],
    ['before a line break', [words('a:', 'bold'), LINE_BREAK, words('50')]],
    ['in an address', [words('a:', 'bold'), words('www.adiutor.dev')]],
    ['right before an address', [words('a:', 'bold'), words('bhttps://adiutor.dev')]],
    ['before a character without a reference', [words('a:', 'bold'), words('\uFDD0')]],
  ])('leaves the letters as they are where a mark ends %s', (_what, content) => {
    expect(texts(...content)).toEqual(content.map(({ text }) => text ?? ''));
  });

  it('writes no references in a text that holds the mark for them', () => {
    const [marked] = nestedWords([words('user'), words('(s)', 'bold')]);

    expect(holdsReferenceMark(marked?.text ?? '')).toBe(true);
    expect(
      nestedWords([words('user'), words('(s)', 'bold')], false).map(({ text }) => text),
    ).toEqual(['user', '(s)']);
  });

  it('nests long paragraphs in time with their length', () => {
    const kinds = [['bold'], ['bold', 'italic'], ['italic', 'strike'], ['strike', 'bold'], []];
    const content = Array.from({ length: 100_000 }, (_, index) =>
      words(index % 2 === 0 ? 'a' : '.', ...(kinds[index % kinds.length] ?? [])),
    );

    const { result: nested, ms } = cpuTimeOf(() => nestedWords(content));

    // About 0.2 seconds; a look at all the words for each of them takes minutes.
    expect(ms).toBeLessThan(3000);
    expect(nested).toHaveLength(100_000);
  });
});
