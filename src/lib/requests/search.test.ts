/**
 * @file Tests for the search's words, plain text and excerpts.
 */
import { describe, expect, it } from 'vitest';

import cpuTimeOf from '../../../tests/cpu-time';
import { storedMentionMarker } from './mentions';
import {
  excerptAround,
  foldForSearch,
  MAX_SEARCH_WORDS,
  plainTextOf,
  SEARCH_TEXT_MAX_LENGTH,
  searchWords,
} from './search';

/**
 * An excerpt written out, with the words found in brackets.
 *
 * @param text - The text.
 * @param words - The words.
 * @param maxLength - The most characters.
 * @returns The excerpt, e.g. `The [drawer] jams.`.
 */
const shown = (text: string, words: string[], maxLength = 140) =>
  excerptAround(text, words, maxLength)
    .map((part) => (part.match ? `[${part.text}]` : part.text))
    .join('');

describe('foldForSearch', () => {
  it('drops accents and lowercases', () => {
    expect(foldForSearch('Información Ça NAÏVE')).toBe('informacion ca naive');
  });
});

describe('searchWords', () => {
  it('takes runs of letters and digits, folded, each once', () => {
    expect(searchWords('Printer-drawer, PRINTER! información 42')).toEqual([
      'printer',
      'drawer',
      'informacion',
      '42',
    ]);
  });

  it('drops words of one character and keeps the first few', () => {
    expect(searchWords('a b c')).toEqual([]);
    const many = Array.from({ length: 12 }, (_, index) => `word${index}`).join(' ');
    expect(searchWords(many)).toHaveLength(MAX_SEARCH_WORDS);
  });

  it('reads only the start of a long search', () => {
    expect(searchWords(`${'x'.repeat(SEARCH_TEXT_MAX_LENGTH)} tail`)).toEqual([
      'x'.repeat(SEARCH_TEXT_MAX_LENGTH),
    ]);
  });
});

describe('plainTextOf', () => {
  it('leaves Markdown’s marks out and a mention as an @', () => {
    const marker = storedMentionMarker('0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b');
    expect(
      plainTextOf(
        `# Title\n\n- **Bold** and \`code\`\n> ${marker} see [the docs](https://adiutor.dev)`,
      ),
    ).toBe('Title Bold and code @ see the docs (https://adiutor.dev)');
  });

  it('reads the longest stored text in a moment, whatever it holds', () => {
    // Patterns that backtrack would take hundreds of milliseconds on each of these.
    const texts = [
      '['.repeat(10_000),
      '\n'.repeat(10_000),
      ' \n'.repeat(5000),
      '[a]('.repeat(2500),
    ];
    const { ms } = cpuTimeOf(() => texts.map((text) => plainTextOf(text)));
    expect(ms).toBeLessThan(100);
  });
});

describe('excerptAround', () => {
  it('marks every word found, from its start only', () => {
    expect(shown('The drawer jams; redrawn drawers too.', ['drawer'])).toBe(
      'The [drawer] jams; redrawn [drawer]s too.',
    );
  });

  it('marks accented text for a search without accents', () => {
    expect(shown('Falta información del pedido.', ['informacion'])).toBe(
      'Falta [información] del pedido.',
    );
  });

  it('marks a word shorter than three characters only whole', () => {
    expect(shown('ok, okay', ['ok'])).toBe('[ok], okay');
  });

  it('marks the longest word where two start at the same place', () => {
    expect(shown('Toner cartridge.', ['ton', 'toner'])).toBe('[Toner] cartridge.');
  });

  it('cuts a long text around the first match, at a word', () => {
    const text = `${'lorem '.repeat(40)}the drawer jams ${'ipsum '.repeat(40)}`.trim();
    const excerpt = shown(text, ['drawer'], 60);
    expect(excerpt.startsWith('…lorem')).toBe(true);
    expect(excerpt).toContain('the [drawer] jams');
    expect(excerpt.endsWith('…')).toBe(true);
    expect(excerpt.length).toBeLessThanOrEqual(60 + 2 + 2);
  });

  it('shows the start of a text the words are not in', () => {
    expect(shown('Nothing here.', ['drawer'], 7)).toBe('Nothing…');
  });

  it('never splits a character made of two code units', () => {
    const parts = excerptAround(`${'😀'.repeat(10)} drawer`, ['drawer'], 5);
    expect(parts.map(({ text }) => text).join('')).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/,
    );
  });

  it('gives nothing for an empty text', () => {
    expect(excerptAround('', ['drawer'], 10)).toEqual([]);
  });
});
