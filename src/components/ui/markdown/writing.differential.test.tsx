/**
 * @file A differential test of what the editor writes: generated documents,
 * built in the editor, written as Markdown and rendered by the server, show
 * the same blocks and the same words and line breaks. The documents are
 * generated from a fixed seed, so every run builds the same ones, and they
 * put line breaks where Markdown has trouble with them: two in a row, at a
 * paragraph's start and end, in headings, cells, list items and quotes,
 * and lists of every kind, numbered from different starts and nested.
 */
import { render } from '@testing-library/react';
import { Editor, type JSONContent } from '@tiptap/react';
import { describe, expect, it, vi } from 'vitest';

import { editorExtensions, writeMarkdown } from './editor-extensions';
import MarkdownText from './markdown-text';

vi.mock('@/lib/env', () => ({ appUrl: 'https://adiutor.dev' }));

/**
 * The words of the documents: plain ones, so only the blocks and line breaks
 * are tested, and a hash tag, which marked took for a heading at a list
 * item's line start.
 */
const WORDS = ['One', 'two', 'three', 'four', 'five', 'six', '#tag'];

/** The numbers a numbered list starts at: their widths move where an item's content starts. */
const STARTS = [1, 1, 9, 10, 99, 100];

/** Blocks whose start and end the comparison keeps. */
const MARKED_BLOCKS = new Set([
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'UL',
  'OL',
  'LI',
  'TH',
  'TD',
  'BLOCKQUOTE',
]);

/** Blocks whose paragraphs are part of them: a tight list's item holds its words without one. */
const PARAGRAPH_HOLDERS = new Set(['LI', 'TH', 'TD']);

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
 * What a page shows of a text: its blocks, words and line breaks, without
 * the elements that only look (a table's wrapper, a paragraph in a cell or
 * list item, a heading's level), and a thing to do's box as ☑ or ☐. A line break at the end of a block or a
 * paragraph is left out: the server shows none there, and the editor's last
 * one only makes an empty line.
 *
 * @param node - The page, or a part of it.
 * @returns What it shows, as a line of text.
 */
function shape(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? '';
  }
  if (!(node instanceof Element)) {
    return '';
  }
  if (node.tagName === 'BR') {
    return node.classList.contains('ProseMirror-trailingBreak') ? '' : '⏎';
  }
  // A thing to do's box: the editor's checkbox, the server's mark with its words for screen readers.
  if (node instanceof HTMLInputElement && node.type === 'checkbox') {
    return node.checked ? '☑' : '☐';
  }
  if (node.tagName === 'LABEL') {
    return [...node.querySelectorAll('input')].map(shape).join('');
  }
  if (node.classList.contains('sr-only') && node.parentElement?.querySelector('[aria-hidden]')) {
    return node.textContent?.startsWith('Done') === true ? '☑' : '☐';
  }
  const inner = [...node.childNodes].map(shape).join('');
  if (MARKED_BLOCKS.has(node.tagName)) {
    // A heading's level, which the server shifts to fit the page's own headings, aside.
    const block = node.tagName.replace(/^H\d$/, 'H');
    return `<${block}>${inner}</${block}>`;
  }
  if (node.tagName === 'P') {
    const parent = node.parentElement;
    // A thing to do holds its paragraphs in a box of their own in the editor.
    const holder = parent?.tagName === 'DIV' ? parent.parentElement : parent;
    return PARAGRAPH_HOLDERS.has(holder?.tagName ?? '') ? `${inner}¶` : `<P>${inner}</P>`;
  }
  return inner;
}

/**
 * {@link shape}'s line made comparable: spaces as Markdown keeps them, and
 * no empty paragraph (the editor keeps one after a table).
 *
 * @param shown - What a page shows.
 * @returns The same, tidied.
 */
function tidied(shown: string): string {
  return shown
    .replace(/\s+/g, ' ')
    .replace(/ ?(⏎|¶|<\/?[A-Z0-9]+>) ?/g, '$1')
    .replace(/[⏎¶]+(<\/[A-Z0-9]+>)/g, '$1')
    .replace(/⏎+¶/g, '¶')
    .replace(/¶(<[A-Z]+>)/g, '$1')
    .replace(/([☐☑]) /g, '$1')
    .replace(/<P><\/P>/g, '');
}

/**
 * Whether two blocks are a bullet list and a list of things to do, either way round.
 *
 * @param previous - The block before.
 * @param current - The block after it.
 * @returns Whether they are.
 */
function isBulletNextToTasks(previous: JSONContent | undefined, current: JSONContent): boolean {
  const kinds = new Set([previous?.type, current.type]);
  return kinds.has('bulletList') && kinds.has('taskList');
}

describe('what the editor writes, against what the server shows', () => {
  it('shows the same blocks and line breaks in a few hundred generated documents', () => {
    const random = seeded(20261203);
    /**
     * One of a list's entries, at random.
     *
     * @param list - The list.
     * @returns The entry.
     */
    const pick = <T,>(list: readonly T[]): T => {
      const entry = list[Math.floor(random() * list.length)];
      if (entry === undefined) {
        throw new Error('An empty list');
      }
      return entry;
    };
    /**
     * A number of things, at random.
     *
     * @param most - The most there may be.
     * @returns From 1 to that.
     */
    const some = (most: number) => 1 + Math.floor(random() * most);
    /**
     * A line's words with line breaks among them: two in a row, at its start
     * and its end, some in bold, at least one word.
     *
     * @returns The words, mentions and line breaks, as the editor's JSON.
     */
    const words = (): JSONContent[] => {
      const pieces: JSONContent[] = [];
      const count = some(6);
      for (let index = 0; index < count; index += 1) {
        const roll = random();
        const bold = random() < 0.2 ? { marks: [{ type: 'bold' }] } : {};
        if (roll < 0.3) {
          pieces.push({ type: 'hardBreak', ...bold });
        } else if (roll < 0.35) {
          pieces.push({ type: 'text', text: ' ' });
        } else {
          pieces.push({ type: 'text', text: `${pick(WORDS)} `, ...bold });
        }
      }
      return pieces.some((piece) => piece.type === 'text' && piece.text?.trim())
        ? pieces
        : [...pieces, { type: 'text', text: pick(WORDS) }];
    };
    /**
     * A paragraph.
     *
     * @returns It, as the editor's JSON.
     */
    const paragraph = (): JSONContent => ({ type: 'paragraph', content: words() });
    /**
     * A list of one to three items: bullets, numbers from one of
     * {@link STARTS} or things to do, some items with a second paragraph or
     * a list inside them.
     *
     * @param depth - How deep the list is nested.
     * @returns It, as the editor's JSON.
     */
    const list = (depth = 0): JSONContent => {
      const roll = random();
      /**
       * An item's blocks: a paragraph, then maybe another or a list.
       *
       * @returns The blocks.
       */
      const blocks = (): JSONContent[] => {
        const more = random();
        if (more < 0.15) {
          return [paragraph(), paragraph()];
        }
        return more < 0.3 && depth < 2 ? [paragraph(), list(depth + 1)] : [paragraph()];
      };
      const count = some(3);
      if (roll < 0.25) {
        return {
          type: 'taskList',
          content: Array.from({ length: count }, () => ({
            type: 'taskItem',
            attrs: { checked: random() < 0.5 },
            content: blocks(),
          })),
        };
      }
      const items = Array.from({ length: count }, () => ({ type: 'listItem', content: blocks() }));
      if (roll < 0.6) {
        const start = pick(STARTS);
        return start === 1
          ? { type: 'orderedList', content: items }
          : { type: 'orderedList', attrs: { start }, content: items };
      }
      return { type: 'bulletList', content: items };
    };
    /**
     * A cell, holding one or two paragraphs or a list, as a paste may leave it.
     *
     * @param type - A header cell or a cell.
     * @returns It, as the editor's JSON.
     */
    const cell = (type: string): JSONContent => {
      const roll = random();
      let content: JSONContent[] = [paragraph()];
      if (roll < 0.2) {
        content = [paragraph(), paragraph()];
      } else if (roll < 0.3) {
        content = [list(2)];
      }
      return { type, content };
    };
    /**
     * A block of a document: a paragraph, a heading, a quote, a list or a table.
     *
     * @returns It, as the editor's JSON.
     */
    const block = (): JSONContent => {
      const roll = random();
      if (roll < 0.35) {
        return paragraph();
      }
      if (roll < 0.5) {
        return { type: 'heading', attrs: { level: some(3) }, content: words() };
      }
      if (roll < 0.65) {
        return { type: 'blockquote', content: Array.from({ length: some(2) }, paragraph) };
      }
      if (roll < 0.85) {
        return list();
      }
      const columns = some(3);
      return {
        type: 'table',
        content: [
          { type: 'tableRow', content: Array.from({ length: columns }, () => cell('tableHeader')) },
          ...Array.from({ length: some(2) }, () => ({
            type: 'tableRow',
            content: Array.from({ length: columns }, () => cell('tableCell')),
          })),
        ],
      };
    };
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
    for (let count = 0; count < 300; count += 1) {
      const blocks = Array.from({ length: some(4) }, block).flatMap((current, index, all) =>
        // A bullet list right before a list of things to do (or after one) is one list on the
        // server, two in the editor, which can't mix them: kept one, as the text was written.
        index > 0 && isBulletNextToTasks(all[index - 1], current)
          ? [{ type: 'paragraph', content: [{ type: 'text', text: 'Between' }] }, current]
          : [current],
      );
      editor.commands.setContent({ type: 'doc', content: blocks });
      const written = writeMarkdown(editor);
      const { container, unmount } = render(
        <MarkdownText text={written} id="text" fallback={<p>plain</p>} />,
      );
      const edited = tidied(shape(editor.view.dom));
      const shown = tidied(shape(container));
      unmount();
      if (edited !== shown) {
        differences.push(`${JSON.stringify(written)}:\n  editor ${edited}\n  server ${shown}`);
      }
    }
    editor.destroy();

    expect(differences).toEqual([]);
  });
});
