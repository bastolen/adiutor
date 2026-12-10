/**
 * @file Tests for finding links and images written with square brackets as
 * the server's Markdown reader finds them.
 */
import { describe, expect, it } from 'vitest';

import cpuTimeOf from '../../../../tests/cpu-time';
import {
  bracketLinks,
  definitionResource,
  inlineLinkDestination,
  readRun,
  withMarksHidden,
} from './editor-bracket-links';

/**
 * The links and images found in a text, as `start–end` and how each links.
 *
 * @param text - The text.
 * @param defined - The labels defined below the text, as written.
 * @param inLabel - Whether the text is a link's text.
 * @returns What's found, in order.
 */
function found(text: string, defined: readonly string[] = [], inLabel = false): string[] {
  return [...bracketLinks(text, (label) => defined.includes(label), inLabel).entries()]
    .sort(([a], [b]) => a - b)
    .map(([start, link]) => {
      const kind = link.image ? 'image' : 'link';
      const target =
        link.reference === null ? `(${link.destination ?? ''})` : `[${link.reference}]`;
      return `${kind} ${start}–${link.end} ${link.label} ${target}`;
    });
}

describe('bracketLinks', () => {
  it('finds a link with its text, address and title', () => {
    const [link] = [
      ...bracketLinks('See [the docs](https://adiutor.dev "The docs") now', () => false).values(),
    ];

    expect(link).toEqual({
      image: false,
      end: 46,
      label: 'the docs',
      destination: 'https://adiutor.dev',
      title: 'The docs',
      reference: null,
    });
  });

  it.each([
    ['an unbalanced bracket', '[a](b(c)', []],
    ['a space inside brackets', '[a](b(c d))', []],
    ['a control character', '[a](b\u0001c)', []],
    ['a line break between angle brackets', '[a](<b\nc>)', []],
    ['an unescaped < between angle brackets', '[a](<b<c>)', []],
    ['a title that doesn’t end', '[a](b "c)', []],
    ['a title right after the address', '[a](<b>"c")', []],
    ['something after the title', '[a](b "c" d)', []],
    ['a space before the address', '[a] (b)', []],
  ])('finds no link where an address has %s', (_what, text, links) => {
    expect(found(text)).toEqual(links);
  });

  it.each([
    ['balanced brackets', '[a](b(c)d)', 'link 0–10 a (b(c)d)'],
    ['an escaped bracket', '[a](b\\(c)', 'link 0–9 a (b\\(c)'],
    ['angle brackets', '[a](<b (c>)', 'link 0–11 a (b (c)'],
    ['no address', '[a]()', 'link 0–5 a ()'],
    ['quotes right after it, which are part of it', '[a](b"c")', 'link 0–9 a (b"c")'],
    ['spaces, tabs and line breaks around it', '[a]( \t\nb \n)', 'link 0–11 a (b)'],
    ['no-break spaces around it, which are part of it', '[a]( b )', 'link 0–8 a ( b )'],
    ['a title in brackets on the next line', '[a](b\n(c))', 'link 0–10 a (b)'],
  ])('finds a link whose address has %s', (_what, text, link) => {
    expect(found(text)).toEqual([link]);
  });

  it('lets brackets nest 32 deep in an address, and no deeper', () => {
    /**
     * A link whose address has brackets nested so deep.
     *
     * @param depth - How deep.
     * @returns Its Markdown.
     */
    const deep = (depth: number) => `[a](b${'('.repeat(depth)}${')'.repeat(depth)})`;

    expect(found(deep(32))).toHaveLength(1);
    expect(found(deep(33))).toEqual([]);
  });

  it('finds the link inside a link’s text, which leaves the outer brackets text', () => {
    expect(found('[a [b](c) d](e)')).toEqual(['link 3–9 b (c)']);
    expect(found('[[a](b) [c](d)](e)')).toEqual(['link 1–7 a (b)', 'link 8–14 c (d)']);
  });

  it('lets a link inside an image’s description, and an image inside a link’s text', () => {
    expect(found('![a [b](c) d](e)')).toEqual(['image 0–16 a [b](c) d (e)', 'link 4–10 b (c)']);
    expect(found('[a ![b](c) d](e)')).toEqual(['link 0–16 a ![b](c) d (e)', 'image 3–10 b (c)']);
  });

  it('leaves a link text when a link inside an image inside it was made', () => {
    expect(found('[a ![b [c](d)](e) f](g)')).toEqual([
      'image 3–17 b [c](d) (e)',
      'link 7–13 c (d)',
    ]);
  });

  it('matches square brackets at any depth in a link’s text', () => {
    expect(found('[a [b [c] d] e](f)')).toEqual(['link 0–18 a [b [c] d] e (f)']);
    expect(found('[a] b](c)')).toEqual([]);
  });

  it('reads no bracket that a backslash, code or an autolink hides', () => {
    expect(found('[a \\] b](c)')).toEqual(['link 0–11 a \\] b (c)']);
    expect(found('[a `]` b](c)')).toEqual(['link 0–12 a `]` b (c)']);
    expect(found('[a <https://adiutor.dev/]> b](c)')).toEqual([
      'link 0–32 a <https://adiutor.dev/]> b (c)',
    ]);
    expect(found('[a `b](c)` d')).toEqual([]);
    // Backticks that close nothing are text, so the bracket after them counts.
    expect(found('[a ``b](c)')).toEqual(['link 0–10 a ``b (c)']);
    expect(found('[a \\`b](c)`')).toEqual(['link 0–10 a \\`b (c)']);
  });

  it('finds links defined below the text, by their own text or another label', () => {
    expect(found('[a][b] [c][] [d] [e][f]', ['b', 'c', 'd'])).toEqual([
      'link 0–6 a [b]',
      'link 7–12 c [c]',
      'link 13–16 d [d]',
    ]);
  });

  it('links by its own text after an address that isn’t one, but not after an undefined label', () => {
    expect(found('[a](b(c) [d][e]', ['a', 'd'])).toEqual(['link 0–3 a [a]']);
  });

  it('takes no footnote’s label for a link’s, as the server doesn’t', () => {
    expect(found('[^1] and [a][^1]', ['^1', 'a'])).toEqual([]);
    expect(found('[^a\\]b]', ['^a\\]b'])).toEqual([]);
  });

  it('takes a label that starts with ^ but holds a space or a bracket for a link’s', () => {
    expect(found('[^a b] [x][^a\tb] [^]', ['^a b', '^a\tb', '^'])).toEqual([
      'link 0–6 ^a b [^a b]',
      'link 7–16 x [^a\tb]',
      'link 17–20 ^ [^]',
    ]);
  });

  it('reads no bracket or backtick inside an address written out where no [ is open', () => {
    expect(found('https://adiutor.dev/a[b][x]', ['x'])).toEqual(['link 24–27 x [x]']);
    expect(found('see www.adiutor.dev/a`b](c) [x]', ['x'])).toEqual(['link 28–31 x [x]']);
    // Inside an open `[`, or in a link's own text, micromark reads no address written out.
    expect(found('[a https://adiutor.dev/[b] c](d)')).toEqual([
      'link 0–32 a https://adiutor.dev/[b] c (d)',
    ]);
    expect(found('https://adiutor.dev/a[b][x]', ['x'], true)).toEqual(['link 21–27 b [x]']);
    // Not where micromark lets no address start.
    expect(found('xhttps://adiutor.dev/a[b](c)')).toEqual(['link 22–28 b (c)']);
  });

  it('reads no address written out while a [ opened before the run is open', () => {
    /**
     * Where the links of a run inside one open `[` start.
     *
     * @param text - The run.
     * @returns Where each starts, in order.
     */
    const inEmphasis = (text: string) =>
      [...bracketLinks(text, () => false, false, 1).keys()].sort((a, b) => a - b);
    // The run is emphasis inside an open `[`: the address takes in no bracket.
    expect(inEmphasis('http://intranet[]()')).toEqual([15]);
    // A `]` that closes none of the run's closes the one outside, and addresses count again.
    expect(inEmphasis('a] http://intranet[]()')).toEqual([]);
  });

  it('takes no label longer than 999 characters or of only whitespace', () => {
    const long = 'x'.repeat(1000);

    expect(found(`[a][${long}]`, [long])).toEqual([]);
    expect(found(`[${long}]`, [long])).toEqual([]);
    expect(found(`[a][${'x'.repeat(999)}]`, ['x'.repeat(999)])).toHaveLength(1);
    expect(found('[a][ ]', ['a'])).toEqual([]);
  });

  it('reads long runs of brackets in about the time of their length', () => {
    const { ms } = cpuTimeOf(() => {
      bracketLinks('['.repeat(100_000), () => false);
      bracketLinks(`${'['.repeat(50_000)}${'[a](b)'.repeat(10_000)}`, () => false);
      bracketLinks(`${'!['.repeat(30_000)}a${'](b)'.repeat(30_000)}`, () => false);
      bracketLinks('`'.repeat(1000).split('').join('a').repeat(20), () => false);
      bracketLinks('[a][b] '.repeat(20_000), () => true);
    });

    // A reading that grew with the square of the text's length would take many seconds.
    expect(ms).toBeLessThan(2500);
  });
});

describe('inlineLinkDestination', () => {
  it('gives the address of a link or an image as written, without angle brackets', () => {
    expect(inlineLinkDestination('[x](https://adiutor.dev/a\\(b "Title")')).toBe(
      'https://adiutor.dev/a\\(b',
    );
    expect(inlineLinkDestination('![x](<https://adiutor.dev/a b>)')).toBe(
      'https://adiutor.dev/a b',
    );
  });

  it('keeps a no-break space at either end', () => {
    expect(inlineLinkDestination('[x]( https://adiutor.dev )')).toBe(' https://adiutor.dev ');
  });

  it('gives nothing for a link written another way, or Markdown that is more than a link', () => {
    expect(inlineLinkDestination('[x][docs]')).toBeNull();
    expect(inlineLinkDestination('<https://adiutor.dev>')).toBeNull();
    expect(inlineLinkDestination('[x](https://adiutor.dev/a(b)')).toBeNull();
    expect(inlineLinkDestination('[x](https://adiutor.dev) and more')).toBeNull();
  });
});

describe('definitionResource', () => {
  it('gives a definition’s address and title as written, with what encloses them', () => {
    expect(definitionResource('[r]: https://adiutor.dev/plan.png "Plan"')).toEqual({
      destination: 'https://adiutor.dev/plan.png',
      title: '"Plan"',
    });
    expect(definitionResource('[the map]:\n  <https://adiutor.dev/a map.png>')).toEqual({
      destination: '<https://adiutor.dev/a map.png>',
      title: null,
    });
    expect(definitionResource("[r]: https://adiutor.dev/a (it's)")).toEqual({
      destination: 'https://adiutor.dev/a',
      title: "(it's)",
    });
  });

  it('gives nothing for what is no definition', () => {
    expect(definitionResource('[r] https://adiutor.dev')).toBeNull();
  });

  it('gives nothing for a definition CommonMark refuses, which marked takes', () => {
    expect(definitionResource('[r]: (')).toBeNull();
    expect(definitionResource('[r]: https://adiutor.dev).evil.dev')).toBeNull();
    expect(definitionResource('[r]: <https://adiutor.dev>a')).toBeNull();
    expect(definitionResource('[r]: https://adiutor.dev "t" x')).toBeNull();
  });

  it('gives a definition without the title that doesn’t end its line, on the next line', () => {
    expect(definitionResource('[r]: https://adiutor.dev\n"t" x')).toEqual({
      destination: 'https://adiutor.dev',
      title: null,
    });
    expect(definitionResource('[r]: https://adiutor.dev "t"  \n')).toEqual({
      destination: 'https://adiutor.dev',
      title: '"t"',
    });
  });
});

describe('withMarksHidden', () => {
  it.each([
    ['an address', '*www.adiutor.dev/a*b*" and _x_', '*www.adiutor.dev/aab*" and _x_'],
    [
      'an address after one with a square bracket in it, which opens nothing',
      'https://adiutor.dev/a[b *https://adiutor.dev/c*d* e',
      'https://adiutor.dev/a[b *https://adiutor.dev/cad* e',
    ],
    ['an email address', 'a _b@adiutor.dev *', 'a ab@adiutor.dev *'],
    ['an escape', '\\*a\\~ *b*', '\\aa\\a *b*'],
    ['code', '`*` ``a`*`` *', '`a` ``a`a`` *'],
    [
      'an address with a backtick in it',
      'http://intranet/` *a `*` b*',
      'http://intranet/` *a `a` b*',
    ],
    ['an address between angle brackets', '<https://adiutor.dev/*>', '<https://adiutor.dev/a>'],
    ['a link and an image around one', '![a *b* [c*](d)](e_) *f*', '![a aba [ca](d)](ea) *f*'],
  ])('hides the marks of formatting in %s, keeping the length', (_what, text, hidden) => {
    expect(withMarksHidden(text, readRun(text, () => false).hidden)).toBe(hidden);
  });

  it.each([
    ['an address only remark reads', '/www.x/a*b*x'],
    ['a tag, which is text', '<b *c*>'],
    ['square brackets that are no link', '[a *b*](c d) [*]'],
    ['an address inside a square bracket that stays open', '[ https://adiutor.dev/a*b*'],
  ])('leaves them in %s', (_what, text) => {
    expect(withMarksHidden(text, readRun(text, () => false).hidden)).toBe(text);
  });

  it('leaves them in an address in a link’s text, where none is read', () => {
    const text = 'https://adiutor.dev/a*b*';

    expect(withMarksHidden(text, readRun(text, () => false, true).hidden)).toBe(text);
  });
});
