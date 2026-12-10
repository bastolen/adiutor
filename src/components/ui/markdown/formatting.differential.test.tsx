/**
 * @file A differential test of the formatting the editor writes: texts built
 * in the editor with formatting that overlaps, touches or stands inside a
 * word, written as Markdown and rendered by the server, show the same
 * formatting on every character; and read back and written again, they're
 * written the same. Every combination of bold, italics and strikethrough
 * over a few texts in a row is tried, and generated texts (from a fixed
 * seed, so every run builds the same ones) add links, code, line breaks and
 * mentions.
 */
import { Editor, type JSONContent } from '@tiptap/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import inBatches from '../../../../tests/ui/batches';
import seeded from '../../../../tests/ui/seeded';
import shownByServer from '../../../../tests/ui/shown-by-server';
import shownFormatting from '../../../../tests/ui/shown-formatting';
import { editorExtensions, readMarkdown, writeMarkdown } from './editor-extensions';

vi.mock('@/lib/env', () => ({ appUrl: 'https://adiutor.dev' }));

/** The formatting a text may have, by the letters its cases are written with. */
const MARKS: Readonly<Record<string, { type: string; attrs?: Record<string, string> }>> = {
  b: { type: 'bold' },
  i: { type: 'italic' },
  s: { type: 'strike' },
  c: { type: 'code' },
  l: { type: 'link', attrs: { href: 'https://adiutor.dev/a' } },
};

/** Every combination of bold, italics and strikethrough. */
const COMBINATIONS = ['', 'b', 'i', 's', 'bi', 'bs', 'is', 'bis'];

/** A mention's key, of the right shape. */
const SAM = 'sam'.padEnd(22, '0');

/**
 * A text with formatting, as the editor's JSON.
 *
 * @param text - The text; `⏎` for a line break and `@` for a mention.
 * @param marks - Its formatting, by the letters of {@link MARKS}.
 * @returns The text, the line break or the mention.
 */
function piece(text: string, marks = ''): JSONContent {
  const formatting = { marks: [...marks].flatMap((letter) => MARKS[letter] ?? []) };
  if (text === '⏎') {
    return { type: 'hardBreak', ...formatting };
  }
  return text === '@'
    ? { type: 'writtenMention', attrs: { key: SAM, name: 'Sam' }, ...formatting }
    : { type: 'text', text, ...formatting };
}

/** The kinds of block words stand in. */
const BLOCKS = ['paragraph', 'heading', 'listItem', 'tableCell'] as const;

/**
 * A block with words in it.
 *
 * @param kind - Its kind: a list item comes in a list, a cell in a table of two rows.
 * @param words - The words.
 * @returns The block, as the editor's JSON.
 */
function blockWith(kind: (typeof BLOCKS)[number], words: JSONContent[]): JSONContent {
  const paragraph = { type: 'paragraph', content: words };
  switch (kind) {
    case 'heading':
      return { type: 'heading', attrs: { level: 2 }, content: words };
    case 'listItem':
      return { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph] }] };
    case 'tableCell':
      return {
        type: 'table',
        content: ['tableHeader', 'tableCell'].map((type) => ({
          type: 'tableRow',
          content: [{ type, content: [paragraph] }],
        })),
      };
    default:
      return paragraph;
  }
}

/**
 * The texts formatting is combined over, by what stands at their edges: each
 * test tries every combination over three of them, starting with one
 * formatting.
 */
const EDGES: readonly (readonly [edges: string, texts: readonly string[]])[] = [
  ['spaces', ['one ', 'two ', 'three']],
  ['letters', ['one', 'two', 'three']],
  ['single letters', ['a', 'b', 'c']],
  ['punctuation at the end', ['one.', 'two.', 'three']],
  ['punctuation at the start', ['one', '(two', '(three']],
  ['punctuation and spaces', ['one, ', '(two) ', 'three!']],
];

/** A generated text: its words, and the kind of block they stand in. */
interface GeneratedText {
  /** The words, as the editor's JSON. */
  words: JSONContent[];
  /** The kind of block. */
  kind: (typeof BLOCKS)[number] | undefined;
}

/**
 * The texts to build, generated from a seed, so every run builds the same
 * ones: a few pieces each, with links, code, line breaks and mentions, in
 * each kind of block in turn.
 *
 * @param seed - The seed.
 * @param count - How many.
 * @returns The texts.
 */
function generatedTexts(seed: number, count: number): GeneratedText[] {
  const random = seeded(seed);
  const TEXTS = ['one', 'two ', ' three', 'four.', '(five', 'six: ', '"seven"', 'é', '😀', '5']
    .concat(['*', 'a_b', '&', 'x', ' ', '~', '`'])
    .concat(['⏎', '@', 'https://adiutor.dev/a']);
  /**
   * A text with formatting at random: code, a link (an address always is)
   * or neither, in bold, italics and strikethrough or not.
   *
   * @returns The text, as the editor's JSON.
   */
  const generated = () => {
    const text = TEXTS[Math.floor(random() * TEXTS.length)] ?? '';
    const marks = ['b', 'i', 's'].filter(() => random() < 0.4).join('');
    if (text.startsWith('https:')) {
      return piece(text, `${marks}l`);
    }
    const roll = random();
    if (text === '⏎' || text === '@' || roll > 0.3) {
      return piece(text, marks);
    }
    return piece(text, `${marks}${roll < 0.15 ? 'l' : 'c'}`);
  };
  return Array.from({ length: count }, (_, index) => ({
    words: Array.from({ length: 2 + Math.floor(random() * 5) }, generated),
    kind: BLOCKS[index % BLOCKS.length],
  }));
}

/** The generated texts, made once: each batch of them is a test of its own. */
const GENERATED_TEXTS = generatedTexts(20261208, 1000);

/** What became of a text: as written, as written again once read, and the formatting shown. */
interface Outcome {
  /** The Markdown the editor wrote. */
  written: string;
  /** What it wrote once it read that. */
  again: string;
  /** The formatting the editor shows. */
  edited: string;
  /** The formatting readers see. */
  shown: string;
  /** The formatting the editor shows once it read what it wrote. */
  reread: string;
}

describe('the formatting the editor writes, against what the server shows', () => {
  let editor: Editor;
  let reader: Editor;

  beforeAll(() => {
    [editor, reader] = [0, 1].map(
      () =>
        new Editor({
          element: document.createElement('div'),
          extensions: editorExtensions({
            /**
             * Labels an image.
             *
             * @returns The label.
             */
            image: () => 'Image',
            /**
             * Names a task's checkbox.
             *
             * @returns The name.
             */
            task: () => 'Task',
            code: 'Code',
          }),
        }),
    ) as [Editor, Editor];
  });

  afterAll(() => {
    editor.destroy();
    reader.destroy();
  });

  /**
   * Builds a block in the editor, writes it, shows it and reads it back.
   *
   * @param words - The block's words.
   * @param kind - The kind of block.
   * @returns What became of it.
   */
  function outcome(words: JSONContent[], kind: (typeof BLOCKS)[number] = 'paragraph'): Outcome {
    editor.commands.setContent({ type: 'doc', content: [blockWith(kind, words)] });
    const written = writeMarkdown(editor);
    const shown = shownFormatting(shownByServer(written));
    readMarkdown(reader, written);
    return {
      written,
      again: writeMarkdown(reader),
      edited: shownFormatting(editor.view.dom),
      shown,
      reread: shownFormatting(reader.view.dom),
    };
  }

  /**
   * What's wrong with what became of a text.
   *
   * @param words - The text, as a block's words.
   * @param kind - The kind of block.
   * @returns What's wrong, in words; nothing for a text that's right.
   */
  function differences(words: JSONContent[], kind?: (typeof BLOCKS)[number]): string[] {
    const { written, again, edited, shown, reread } = outcome(words, kind);
    return [
      ...(shown === edited ? [] : [`${written}\n  editor ${edited}\n  server ${shown}`]),
      ...(reread === edited ? [] : [`${written}\n  editor ${edited}\n  reread ${reread}`]),
      ...(again === written ? [] : [`${written}\n  again ${again}`]),
    ];
  }

  it.each<[what: string, words: JSONContent[], written: string]>([
    [
      'bold words that overlap italic ones',
      [piece('one ', 'b'), piece('two', 'bi'), piece(' three', 'i')],
      '**one *two*** *three*',
    ],
    [
      'italic words that overlap bold ones',
      [piece('one ', 'i'), piece('two', 'bi'), piece(' three', 'b')],
      '*one **two*** **three**',
    ],
    [
      'bold words that overlap struck ones, with more after them',
      [piece('one ', 's'), piece('two ', 'bs'), piece('three ', 'bis'), piece('four', 'b')],
      '~~one **two *three***~~ **four**',
    ],
    [
      'a bold label right before a number',
      [piece('Price:', 'b'), piece('50')],
      '**Price:**&#x35;0',
    ],
    [
      'a bold part in brackets right after a word',
      [piece('user'), piece('(s)', 'b')],
      'use&#x72;**(s)**',
    ],
    [
      'a bold label before a space, as it is',
      [piece('Price:', 'b'), piece(' 50')],
      '**Price:** 50',
    ],
    ['a bold part of a word, as it is', [piece('un', 'b'), piece('do')], '**un**do'],
    [
      'a character between marks that both need it',
      [piece('a.', 'b'), piece('5'), piece('(b)', 'i')],
      '**a.**&#x35;*(b)*',
    ],
    [
      'a single character in italics after bold that ends in punctuation',
      [piece('a.', 'b'), piece('b', 'i'), piece('cd')],
      '**a.***&#x62;*&#x63;d',
    ],
    [
      'an emoji next to a mark, whole',
      [piece('So:', 'b'), piece('😀 yes')],
      '**So:**&#x1f600; yes',
    ],
    [
      'bold and struck words over a line break',
      [piece('one', 'bs'), piece('⏎', 'bs'), piece('two', 'bs')],
      '**~~one~~**  \n**~~two~~**',
    ],
    ['code next to bold code', [piece('one', 'c'), piece('two', 'bc')], '`one`**`two`**'],
    [
      'code with a backtick next to bold code',
      [piece('a`', 'c'), piece('b', 'bc')],
      '`` a` ``**`b`**',
    ],
    [
      'bold words that end in a linked address right before a letter',
      [piece('See ', 'b'), piece('https://adiutor.dev/a', 'bl'), piece('s')],
      '**See [https://adiutor.dev/a](https://adiutor.dev/a)**&#x73;',
    ],
    [
      'bold words that end in a mention',
      [piece('Ask ', 'b'), piece('@', 'b'), piece(' today')],
      `**Ask [@Sam](mention:${SAM})** today`,
    ],
    [
      'bold words around a mention',
      [piece('Ask ', 'b'), piece('@', 'b'), piece(' today', 'b')],
      `**Ask [@Sam](mention:${SAM}) today**`,
    ],
  ])('writes %s as readers are to see it', (_what, words, written) => {
    expect(outcome(words).written).toBe(written);
    expect(differences(words)).toEqual([]);
  });

  it.each<[what: string, words: JSONContent[], written: string]>([
    [
      'right after bold that ends in punctuation',
      [piece('See:', 'b'), piece('www.adiutor.dev')],
      '**See:**[www.adiutor.dev](http://www.adiutor.dev)',
    ],
    [
      'right after a bold mention',
      [piece('@', 'b'), piece('https://adiutor.dev')],
      `**[@Sam](mention:${SAM})**[https://adiutor.dev](https://adiutor.dev)`,
    ],
    [
      'right after bold that ends in a letter, as it is',
      [piece('See', 'b'), piece('https://adiutor.dev')],
      '**See**https://adiutor.dev',
    ],
    [
      'after bold and a space, as it is',
      [piece('See: ', 'b'), piece('https://adiutor.dev')],
      '**See:** https://adiutor.dev',
    ],
  ])('links an address that has no link yet %s', (_what, words, written) => {
    const { edited, shown, ...result } = outcome(words);

    expect(result.written).toBe(written);
    expect(shown.replace(/→\S+/g, '')).toBe(edited);
    expect(shown).toContain('→http');
    expect(result.reread).toBe(shown);
  });

  it('writes a bold address the same before and after it’s linked', () => {
    const { written, again } = outcome([piece('See '), piece('https://adiutor.dev/a_b', 'b')]);

    expect(written).toBe('See [**https://adiutor.dev/a\\_b**](https://adiutor.dev/a_b)');
    expect(again).toBe(written);
  });

  it.each([
    ['a text direction mark', '\u202E'],
    ['a zero-width space', '\u200B'],
    ['a control character', '\u0092'],
  ])('leaves out %s next to a mark, as saving does', (_what, hidden) => {
    const words = [piece('Price:', 'b'), piece(`${hidden}50`)];

    expect(outcome(words).written).toBe('**Price:**&#x35;0');
  });

  it.each(['paragraph', 'heading'] as const)(
    'keeps the characters of a %s that stand for a space in code otherwise',
    (kind) => {
      const { written, again } = outcome([piece('One\uE001two\uE002 '), piece('a', 'c')], kind);

      expect(written).toContain('One\uE001two\uE002 `a`');
      expect(again).toBe(written);
    },
  );

  it('keeps the characters of a text that holds the mark for a reference itself', () => {
    const { written } = outcome([piece('user\uE008s'), piece('(s)', 'b')]);

    expect(written).toBe('user\uE008s**(s)**');
  });

  it.each(
    EDGES.flatMap(([edges, texts]) =>
      COMBINATIONS.map((first) => [edges, first || 'no formatting', texts, first] as const),
    ),
  )(
    'shows every combination of formatting over texts with %s at their edges, starting with %s',
    (_edges, _starting, texts, first) => {
      const wrong = COMBINATIONS.filter((second) => second !== first).flatMap((second) =>
        COMBINATIONS.filter((third) => third !== second).flatMap((third) =>
          differences(
            [first, second, third].map((marks, index) => piece(texts[index] ?? '', marks)),
          ),
        ),
      );

      expect(wrong).toEqual([]);
    },
  );

  it.each(inBatches(GENERATED_TEXTS, 100))(
    'shows the formatting of generated texts %i to %i in every kind of block, with links, code, line breaks and mentions',
    (_first, _last, texts) => {
      const wrong = texts.flatMap(({ words, kind }) => differences(words, kind));

      expect(wrong).toEqual([]);
    },
  );
});
