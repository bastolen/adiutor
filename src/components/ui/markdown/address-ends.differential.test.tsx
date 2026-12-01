/**
 * @file A differential test of addresses written out: generated sentences,
 * read by the editor and rendered by the server, link the same addresses.
 * The sentences are generated from a fixed seed, so every run reads the same
 * ones, and they mix the characters the two readers end an address at
 * (brackets, punctuation, references, emphasis, a second address).
 */
import { render } from '@testing-library/react';
import { Editor } from '@tiptap/react';
import { describe, expect, it, vi } from 'vitest';

import { editorExtensions, readMarkdown, writeMarkdown } from './editor-extensions';
import { renderedAddress } from './editor-link-addresses';
import MarkdownText from './markdown-text';

vi.mock('@/lib/env', () => ({ appUrl: 'https://adiutor.dev' }));

/** What comes before an address. */
const BEFORE = [
  '',
  'See ',
  '(',
  '[',
  '.',
  '/',
  '"',
  '*',
  '_',
  '~',
  '-',
  ':',
  '1',
  'a',
  '&#97;',
  '&amp;',
  '\u00a0',
  '`c` ',
];

/** How an address starts. */
const STARTS = ['www.', 'WWW.', 'https://', 'http://'];

/** Its domain, ordinary and odd. */
const DOMAINS = [
  'adiutor.dev',
  'docs.adiutor.dev',
  'a_b.adiutor.dev',
  'adiutor_x.dev',
  'x',
  '!www.adiutor.dev',
  'adiutor.dev.',
  'adiutor-alpha.dev',
];

/** Its path. */
const PATHS = [
  '',
  '/a',
  '/a(b)',
  '/a(b',
  '/a)',
  '/a_(b)_',
  '?q=1&amp;x=2',
  '/a&amp;',
  '/a&b;',
  '/a?b!',
  '/a.b',
  '/a,b',
  "/a'b",
  '/a*b*',
  '/a~b',
  '/a]b',
];

/** What comes right after it. */
const AFTER = [
  '',
  '.',
  '!',
  ')',
  ']',
  '?!',
  '&amp;',
  ',',
  '*',
  '_',
  '~',
  '"',
  "'",
  ';',
  ':',
  '].',
  ')]',
  '`x`',
];

/** The rest of the sentence. */
const TAIL = ['', ' now', 'x', ' and www.adiutor.dev/b'];

/** Where the sentence stands: on its own, or in a link's text, a list, a heading, a table, emphasis or code's company. */
const WRAPS = [
  '%',
  '%',
  '%',
  '[see %](https://adiutor.dev/x)',
  '`[` %',
  '- %',
  '# %',
  '| a |\n| - |\n| % |',
  '*% x*',
  '_% x_',
  '**%**',
  'x\\\n%',
];

/**
 * The differences left, each with its reason, matched by a piece of the
 * sentence: none is about where an address ends.
 */
const KNOWN = [
  // Marked reads `*b*` before `**` as emphasis, micromark doesn't (CommonMark's rule of three).
  '*b**',
];

/**
 * A generator of numbers from 0 to 1 that gives the same ones for the same
 * seed (Park and Miller's minimal standard generator).
 *
 * @param seed - The seed, from 1 to 2,147,483,646.
 * @returns The generator.
 */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

/**
 * The addresses a page's links go to, as the server renders them and a browser reads them.
 *
 * @param container - The page, or the editor's content.
 * @returns Each link's address, in order.
 */
const addressesIn = (container: Element) =>
  [...container.querySelectorAll('a[href]')].map((link) => {
    // As the server renders an address (the editor keeps it as written).
    const href = renderedAddress(link.getAttribute('href') ?? '');
    return URL.canParse(href) ? new URL(href).href : href;
  });

describe('addresses written out, the editor against the server', () => {
  it('link the same addresses in a few thousand generated sentences', () => {
    const random = seeded(20261201);
    /**
     * One of a list's entries, at random.
     *
     * @param list - The list.
     * @returns The entry.
     */
    const pick = (list: readonly string[]) => list[Math.floor(random() * list.length)] ?? '';
    const editor = new Editor({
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
    });
    const differences: string[] = [];
    for (let count = 0; count < 2000; count += 1) {
      const sentence = `${pick(BEFORE)}${pick(STARTS)}${pick(DOMAINS)}${pick(PATHS)}${pick(AFTER)}${pick(TAIL)}`;
      const wrap = pick(WRAPS);
      // A link's text with a square bracket of its own is a link written oddly, where marked and
      // micromark end the link itself differently: not where an address ends.
      const text = (wrap.startsWith('[') && /[[\]]/.test(sentence) ? '%' : wrap).replace(
        '%',
        () => sentence,
      );
      readMarkdown(editor, text);
      const { container, unmount } = render(
        <MarkdownText text={text} id="text" fallback={<p>plain</p>} />,
      );
      const read = addressesIn(editor.view.dom);
      const shown = addressesIn(container);
      unmount();
      if (read.join(' ') !== shown.join(' ')) {
        differences.push(
          `${JSON.stringify(text)}: editor ${read.join(' ') || '-'}, server ${shown.join(' ') || '-'}`,
        );
      }
    }
    editor.destroy();

    expect(
      differences.filter((difference) => !KNOWN.some((known) => difference.includes(known))),
    ).toEqual([]);
  }, 120_000);
});

/** What's typed before an address: the sentences' own, and the characters the editor writes as references. */
const TYPED_BEFORE = [...BEFORE.filter((before) => !before.includes('&')), '<', '&', '>'];

/** What's typed right after an address, with the same characters. */
const TYPED_AFTER = [...AFTER.filter((after) => !after.includes('&')), '>', '&', '<b', '&x', '>.'];

describe('addresses typed, the editor against the server once saved', () => {
  it('link the same addresses after a few hundred generated sentences are typed and saved', () => {
    const random = seeded(20261202);
    /**
     * One of a list's entries, at random.
     *
     * @param list - The list.
     * @returns The entry.
     */
    const pick = (list: readonly string[]) => list[Math.floor(random() * list.length)] ?? '';
    const differences: string[] = [];
    let linked = 0;
    for (let count = 0; count < 300; count += 1) {
      const sentence = `${pick(TYPED_BEFORE)}${pick(STARTS)}${pick(DOMAINS)}${pick(PATHS)}${pick(TYPED_AFTER)}${pick(TAIL)} `;
      const editor = new Editor({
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
      });
      // One character at a time, as typing puts them in.
      [...sentence].forEach((character) => {
        editor.view.dispatch(editor.state.tr.insertText(character));
      });
      const written = writeMarkdown(editor);
      const { container, unmount } = render(
        <MarkdownText text={written} id="text" fallback={<p>plain</p>} />,
      );
      const typed = addressesIn(editor.view.dom);
      const shown = addressesIn(container);
      linked += typed.length > 0 ? 1 : 0;
      unmount();
      editor.destroy();
      if (typed.join(' ') !== shown.join(' ')) {
        differences.push(
          `${JSON.stringify(sentence)}: editor ${typed.join(' ') || '-'}, saved ${JSON.stringify(written)}, server ${shown.join(' ') || '-'}`,
        );
      }
    }

    expect(differences).toEqual([]);
    // Most sentences hold an address that links: the test compares links, not their absence.
    expect(linked).toBeGreaterThan(150);
  }, 120_000);
});
