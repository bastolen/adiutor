/**
 * @file Tests which parts of a text the editor's reader takes for italics,
 * bold and strikethrough: the ones the server makes of it, in texts full of
 * marks generated from a fixed seed.
 */
import { describe, expect, it } from 'vitest';

import { type Formatting, formattingIn } from './editor-emphasis';
import { markdownReader } from './tree';

/** A node of the server's tree, as {@link formattingByTheServer} looks at it. */
interface TreeNode {
  /** What it is. */
  type: string;
  /** What's in it. */
  children?: TreeNode[];
  /** Where it is in the text. */
  position?: { start: { offset?: number }; end: { offset?: number } };
}

/** The server's names for formatting, and the reader's. */
const TYPES: Readonly<Record<string, Formatting['type']>> = {
  emphasis: 'em',
  strong: 'strong',
  delete: 'del',
};

/**
 * Writes formatting down to compare it: what it is and the part of the text it's on.
 *
 * @param text - The text.
 * @param type - What it is.
 * @param start - Where it starts.
 * @param end - Where it ends.
 * @returns It, written down.
 */
const written = (text: string, type: string, start: number, end: number) =>
  `${start} ${type} ${text.slice(start, end)}`;

/**
 * The formatting the server makes in part of a text.
 *
 * @param before - What comes before the part.
 * @param text - The part.
 * @param after - What comes after it.
 * @returns The formatting, written down, in order.
 */
function formattingByTheServer(before: string, text: string, after: string): string[] {
  const found: [start: number, as: string][] = [];
  /**
   * Notes the formatting in a node and the ones inside it.
   *
   * @param node - The node.
   */
  const note = (node: TreeNode) => {
    const type = TYPES[node.type];
    if (type !== undefined) {
      const start = (node.position?.start.offset ?? 0) - before.length;
      const end = (node.position?.end.offset ?? 0) - before.length;
      found.push([start, written(text, type, start, end)]);
    }
    node.children?.forEach(note);
  };
  note(markdownReader().parse(before + text + after));
  return found.sort(([a], [b]) => a - b).map(([, as]) => as);
}

/**
 * The formatting the reader takes a text for.
 *
 * @param text - The text.
 * @param inLink - Whether it's a link's text.
 * @returns The formatting, written down, in order.
 */
const formattingByTheReader = (text: string, inLink = false) =>
  [...(formattingIn(text, text, inLink) ?? new Map<number, Formatting>()).values()]
    .sort((a, b) => a.start - b.start)
    .map(({ type, start, end }) => written(text, type, start, end));

/** What the generated texts are made of: marks, and the characters that tell whether they open or close. */
const PIECES = ['*', '*', '**', '***', '****', '_', '__', '___', '~', '~~', '~~', '~~~']
  .concat(['a', 'b', 'é', 'c d', ' ', ' ', ' '])
  .concat(['.', ')', '(', '-', '€']);

/**
 * Generates texts from a seed (Park and Miller's minimal standard generator).
 *
 * @param seed - The seed, from 1 to 2,147,483,646.
 * @param count - How many.
 * @returns The texts.
 */
function generated(seed: number, count: number): string[] {
  let state = seed;
  /**
   * The next number from 0 to 1.
   *
   * @returns It.
   */
  const random = () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
  return Array.from({ length: count }, () =>
    Array.from(
      { length: 3 + Math.floor(random() * 14) },
      () => PIECES[Math.floor(random() * PIECES.length)] ?? '',
    ).join(''),
  );
}

describe('the formatting in a text', () => {
  it.each([
    [
      'pairs a mark with the nearest one it closes',
      '*a* **b** ~~c~~',
      ['em *a*', 'strong **b**', 'del ~~c~~'],
    ],
    ['leaves runs the rule of three keeps apart', 'a*b** c', []],
    ['passes over a run the rule of three keeps it from closing', '*a **b*c', ['em *a **b*']],
    ['opens with the marks the emphasis before left', '*a****d**', ['em *a*', 'strong **d**']],
    [
      'counts what’s left of a run, not the whole',
      'x)**(*c d****',
      ['strong **(*c d***', 'em *c d*'],
    ],
    ['nests bold in italics of one run', '***a***', ['em ***a***', 'strong **a**']],
    ['keeps marks inside a pair text', '*a _b* c_', ['em *a _b*']],
    ['lets the marks met first win: emphasis', '*a ~~b* c~~', ['em *a ~~b*']],
    ['lets the marks met first win: strikethrough', '~~a *b~~ c*', ['del ~~a *b~~']],
    ['takes no more than two ~ for strikethrough', 'x ~~~a~~~ ~b~', ['del ~b~']],
    ['leaves an _ inside a word', 'a_b_c __d__e', []],
  ])('%s', (_, text, expected) => {
    expect(formattingByTheReader(text).map((part) => part.replace(/^\d+ /, ''))).toEqual(expected);
    expect(formattingByTheReader(text)).toEqual(formattingByTheServer('', text, ''));
  });

  it('is the server’s in a few thousand generated texts', () => {
    const differences = generated(20261207, 3000).filter((text) => {
      // After a word, so no list, rule or block of code starts with the marks.
      const read = formattingByTheReader(`x ${text}`).join('\n');
      return read !== formattingByTheServer('', `x ${text}`, '').join('\n');
    });

    expect(differences).toEqual([]);
  }, 60_000);

  it('is the server’s in the text of a link too, where strikethrough comes first', () => {
    const texts = ['*a ~~b* c~~', '*)a**', ...generated(20261208, 1000)];
    const differences = texts.filter((text) => {
      const read = formattingByTheReader(text, true).join('\n');
      return read !== formattingByTheServer('x [', text, '](https://adiutor.dev)').join('\n');
    });

    expect(differences).toEqual([]);
    expect(formattingByTheReader('*a ~~b* c~~', true)).toEqual(['3 del ~~b* c~~']);
  }, 60_000);

  it('only looks at marks that aren’t hidden, by the characters around them as written', () => {
    const text = '*a\\* b* `*`c*';

    expect([...(formattingIn(text, '*a++ b* [a]c*') ?? [])]).toEqual([
      [0, { type: 'em', start: 0, end: 7, marks: 1 }],
    ]);
  });

  it('is left to marked in a text with more marks than it pairs', () => {
    expect(formattingIn('*a '.repeat(2500), '*a '.repeat(2500))?.size).toBe(0);
    expect(formattingIn('*a '.repeat(2501), '*a '.repeat(2501))).toBeNull();
  });
});
