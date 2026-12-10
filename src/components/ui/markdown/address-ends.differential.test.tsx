/**
 * @file A differential test of addresses written out: generated sentences,
 * read by the editor and rendered by the server, link the same addresses.
 * The sentences are generated from a fixed seed, so every run reads the same
 * ones, and they mix the characters the two readers end an address at
 * (brackets, punctuation, references, emphasis, a second address).
 */
import { render } from '@testing-library/react';
import { EditorState } from '@tiptap/pm/state';
import { Editor } from '@tiptap/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import seeded from '../../../../tests/ui/seeded';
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

/**
 * Where the sentence stands: on its own, or in a link's text (also one inside
 * another's, or beside an image), after a link that isn't one (its address
 * has an unbalanced bracket), in an image's description, a list, a heading, a
 * table, emphasis or code's company.
 */
const WRAPS = [
  '%',
  '%',
  '%',
  '[see %](https://adiutor.dev/x)',
  '[see [%](https://adiutor.dev/y) now](https://adiutor.dev/x)',
  '[see ![plan](https://adiutor.dev/plan.png) %](https://adiutor.dev/x)',
  '[x](https://adiutor.dev/a(b) %',
  '![% x](https://adiutor.dev/plan.png)',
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
  // Marked trims a no-break space off the edge of a table's cell, which the server keeps.
  '| \u00a0',
];

/** The address of the images some sentences stand beside or in. */
const IMAGE_ADDRESS = 'https://adiutor.dev/plan.png';

/**
 * The addresses a page's links go to, as the server renders them and a browser reads them,
 * without those of images.
 *
 * @param container - The page, or the editor's content.
 * @returns Each link's address, in order.
 */
const addressesIn = (container: Element) =>
  [...container.querySelectorAll('a[href]')]
    .map((link) => {
      // As the server renders an address (the editor's own link shows it so too, and keeps it as written).
      const href = renderedAddress(link.getAttribute('href') ?? '');
      return URL.canParse(href) ? new URL(href).href : href;
    })
    // The server shows an image as a link to it, the editor by its description.
    .filter((href) => href !== IMAGE_ADDRESS);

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
      const text = wrap.replace('%', () => sentence);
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

/**
 * Formatting typed around an address, with no space between: none, a word
 * in it right before the address (`**b**www.intranet`, also code or a link),
 * or the address in it right after a word (`b**www.intranet**`).
 */
const TYPED_MARKS: readonly (readonly [mark: string, where: 'before' | 'on'])[] = [
  ['', 'before'],
  ['', 'before'],
  ['bold', 'before'],
  ['italic', 'before'],
  ['strike', 'before'],
  ['code', 'before'],
  ['link', 'before'],
  ['bold', 'on'],
  ['strike', 'on'],
];

/**
 * Types text into an editor one character at a time, as typing puts it in,
 * with a mark of formatting on it or none.
 *
 * @param editor - The editor.
 * @param text - The text.
 * @param mark - The mark's name, or nothing.
 */
function typeIn(editor: Editor, text: string, mark = '') {
  [...text].forEach((character) => {
    const type = editor.schema.marks[mark];
    // A link needs an address of its own.
    const attributes = mark === 'link' ? { href: 'https://adiutor.dev/x' } : null;
    editor.view.dispatch(
      editor.state.tr.setStoredMarks(type ? [type.create(attributes)] : []).insertText(character),
    );
  });
}

/** What's typed right after an address, with the same characters. */
const TYPED_AFTER = [...AFTER.filter((after) => !after.includes('&')), '>', '&', '<b', '&x', '>.'];

/** A sentence to type: its parts, and the formatting in it. */
interface TypedSentence {
  /** What comes before the address. */
  before: string;
  /** The address. */
  address: string;
  /** What comes after it. */
  after: string;
  /** The formatting's name, or nothing. */
  mark: string;
  /** Whether it's on a word right before the address, or on the address. */
  where: 'before' | 'on';
}

/**
 * The sentences to type, generated from a seed.
 *
 * @param seed - The seed.
 * @param count - How many.
 * @returns The sentences.
 */
function typedSentences(seed: number, count: number): TypedSentence[] {
  const random = seeded(seed);
  /**
   * One of a list's entries, at random.
   *
   * @param list - The list.
   * @returns The entry.
   */
  const pick = (list: readonly string[]) => list[Math.floor(random() * list.length)] ?? '';
  return Array.from({ length: count }, () => {
    const before = pick(TYPED_BEFORE);
    const address = `${pick(STARTS)}${pick(DOMAINS)}${pick(PATHS)}`;
    const after = `${pick(TYPED_AFTER)}${pick(TAIL)}`;
    const [mark, where] = TYPED_MARKS[Math.floor(random() * TYPED_MARKS.length)] ?? ['', 'before'];
    return { before, address, after, mark, where };
  });
}

/**
 * The characters that make words written plainly something else than the
 * same words typed: an address that's typed ends where it will once they're
 * saved as references, and a `[` that stays open takes links away.
 */
const READ_OTHERWISE = /[&<>[]/;

/**
 * A sentence's words as they're typed.
 *
 * @param sentence - The sentence.
 * @returns The words.
 */
const wordsOf = (sentence: TypedSentence) =>
  `${sentence.before}${sentence.mark ? 'b' : ''}${sentence.address}${sentence.after}`;

/**
 * An editor to type in.
 *
 * @returns The editor.
 */
const typingEditor = () =>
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
  });

/**
 * Empties an editor as a new one starts: an empty document with the cursor
 * at its start, and every plugin's state (input rules, links, history) from
 * its start. A new editor for each sentence cost more than typing it.
 *
 * @param editor - The editor.
 * @returns The same editor, empty.
 */
function emptied(editor: Editor): Editor {
  editor.view.updateState(
    EditorState.create({ schema: editor.schema, plugins: editor.state.plugins }),
  );
  return editor;
}

/**
 * Types a sentence into an editor, one character at a time.
 *
 * @param editor - The editor.
 * @param sentence - The sentence.
 * @param end - What's typed after it.
 */
function typeSentence(editor: Editor, sentence: TypedSentence, end = '') {
  const { before, address, after, mark, where } = sentence;
  typeIn(editor, before);
  if (mark) {
    typeIn(editor, 'b', where === 'before' ? mark : '');
  }
  typeIn(editor, address, where === 'on' ? mark : '');
  typeIn(editor, `${after}${end}`);
}

/** What readers get of a text. */
interface ReadersView {
  /**
   * The addresses its links go to, one after itself left out: a link that
   * runs on past the end of bold is written as two links to the same address.
   */
  links: string[];
  /** The text it shows, without what its links say to screen readers. */
  text: string;
}

/**
 * What readers get of a text.
 *
 * @param markdown - The text.
 * @returns Its links and the text it shows.
 */
function readersView(markdown: string): ReadersView {
  const { container, unmount } = render(
    <MarkdownText text={markdown} id="text" fallback={<p>plain</p>} />,
  );
  const links = addressesIn(container).filter((href, at, all) => href !== all[at - 1]);
  const text = (container.textContent ?? '').replaceAll(' (opens in a new tab)', '');
  unmount();
  return { links, text };
}

describe('addresses typed, the editor against the server once saved', () => {
  let editor: Editor;

  beforeAll(() => {
    editor = typingEditor();
  });

  afterAll(() => {
    editor.destroy();
  });

  it('link the same addresses after a few hundred generated sentences are typed and saved, also after formatting', () => {
    const differences: string[] = [];
    let linked = 0;
    typedSentences(20261202, 300).forEach((sentence) => {
      typeSentence(emptied(editor), sentence, ' ');
      const written = writeMarkdown(editor);
      const typed = addressesIn(editor.view.dom);
      const shown = readersView(written).links;
      linked += typed.length > 0 ? 1 : 0;
      if (typed.join(' ') !== shown.join(' ')) {
        differences.push(
          `${JSON.stringify(wordsOf(sentence))} (${sentence.mark || 'no'} formatting ${sentence.where}): editor ${typed.join(' ') || '-'}, saved ${JSON.stringify(written)}, server ${shown.join(' ') || '-'}`,
        );
      }
    });

    expect(differences).toEqual([]);
    // Most sentences hold an address that links: the test compares links, not their absence.
    expect(linked).toBeGreaterThan(150);
  }, 120_000);

  it('give readers the links of the same words written plainly, when nothing is typed after the address or the sentence is put in at once', () => {
    const differences: string[] = [];
    let linked = 0;
    let compared = 0;
    typedSentences(20261203, 300).forEach((sentence) => {
      const words = wordsOf(sentence);
      // With a space after it, every address in it is linked as it's typed (the test above).
      typeSentence(emptied(editor), sentence, ' ');
      const expected = readersView(writeMarkdown(editor)).links.join(' ');
      linked += expected === '' ? 0 : 1;
      const plain = readersView(words);
      if (!sentence.mark && !READ_OTHERWISE.test(words) && plain.text === words) {
        compared += 1;
        if (plain.links.join(' ') !== expected) {
          differences.push(
            `${JSON.stringify(words)} written plainly: readers ${plain.links.join(' ') || '-'}, expected ${expected || '-'}`,
          );
        }
      }
      const ways: [how: string, put: (into: Editor) => void][] = [
        ['typed up to its end', (into) => typeSentence(into, sentence)],
      ];
      if (!sentence.mark) {
        ways.push([
          'put in at once',
          (into) => into.view.dispatch(into.state.tr.insertText(words)),
        ]);
      }
      ways.forEach(([how, put]) => {
        put(emptied(editor));
        const written = writeMarkdown(editor);
        // Saved, read again (as after a refused submit) and saved once more.
        readMarkdown(editor, written);
        const again = writeMarkdown(editor);
        [written, again].forEach((saved) => {
          const links = readersView(saved).links.join(' ');
          if (links !== expected) {
            differences.push(
              `${JSON.stringify(words)} (${sentence.mark || 'no'} formatting ${sentence.where}) ${how}: saved ${JSON.stringify(saved)}, readers ${links || '-'}, expected ${expected || '-'}`,
            );
          }
        });
      });
    });

    expect(differences).toEqual([]);
    expect(linked).toBeGreaterThan(150);
    expect(compared).toBeGreaterThan(30);
  }, 120_000);
});
