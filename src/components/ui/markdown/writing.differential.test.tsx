/**
 * @file A differential test of what the editor writes: generated documents,
 * built in the editor, written as Markdown and rendered by the server, show
 * the same blocks, the same words and line breaks, the same blank lines and
 * the same spaces at a paragraph's start; and read back and written again,
 * they're written the same. The documents are generated from a fixed seed,
 * so every run builds the same ones, and they put line breaks where Markdown
 * has trouble with them: two in a row, at a paragraph's start and end, in
 * headings, cells, list items and quotes, and lists of every kind, numbered
 * from different starts (up to where the numbers reach ten digits) and
 * nested, with items and tasks without words, headings that end in a `#`,
 * rules in list items, table cells that span columns or rows or are of the
 * other kind than their row's, empty paragraphs and paragraphs of only line
 * breaks or spaces (in lists, quotes and cells too, and between lists), and
 * paragraphs that start with spaces or a tab (after nested lists too).
 */
import { render } from '@testing-library/react';
import { Editor, type JSONContent } from '@tiptap/react';
import { describe, expect, it, vi } from 'vitest';

import shownShape from '../../../../tests/ui/shown-shape';
import { editorExtensions, readMarkdown, writeMarkdown } from './editor-extensions';
import MarkdownText from './markdown-text';

vi.mock('@/lib/env', () => ({ appUrl: 'https://adiutor.dev' }));

/**
 * The words of the documents: plain ones, so only the blocks and line breaks
 * are tested, a hash tag, which marked took for a heading at a list item's
 * line start, and a `#` alone, which the server takes for a heading's
 * closing mark at its end.
 */
const WORDS = ['One', 'two', 'three', 'four', 'five', 'six', '#tag', '#'];

/**
 * The numbers a numbered list starts at: their widths move where an item's
 * content starts, and the last two reach ten digits within a few items.
 */
const STARTS = [1, 1, 9, 10, 99, 100, 999_999_998, 999_999_999];

/** What a line may start with: spaces or a tab, which Markdown drops unless they're kept. */
const INDENTS = [' ', '  ', '   ', '    ', '\t'];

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
 * Whether two blocks are lists the server reads as one, where the editor
 * holds two: a bullet list and a list of things to do, either way round,
 * or two lists of things to do (which aren't written apart yet).
 *
 * @param previous - The block before.
 * @param current - The block after it.
 * @returns Whether they are.
 */
function isOneListOnTheServer(previous: JSONContent | undefined, current: JSONContent): boolean {
  const kinds = new Set([previous?.type, current.type]);
  return kinds.has('taskList') && (kinds.has('bulletList') || kinds.size === 1);
}

/**
 * Whether a document holds a task nested in a list with a paragraph after
 * its first block: Tiptap's own reader of task lists reads that paragraph as
 * raw text, so it's escaped once more each time it's written (a follow-up),
 * and it isn't compared written again.
 *
 * @param node - The document, or a node in it.
 * @param nested - Whether the node is inside a list's item.
 * @returns Whether it does.
 */
function holdsNestedTaskParagraphs(node: JSONContent, nested = false): boolean {
  if (
    node.type === 'taskItem' &&
    nested &&
    (node.content ?? []).slice(1).some((block) => block.type === 'paragraph')
  ) {
    return true;
  }
  const inItem = nested || node.type === 'listItem' || node.type === 'taskItem';
  return (node.content ?? []).some((child) => holdsNestedTaskParagraphs(child, inItem));
}

describe('what the editor writes, against what the server shows', () => {
  it('shows the same blocks, line breaks and blank lines in a few hundred generated documents, written the same again', () => {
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
     * and its end, some in bold, at least one word, some starting with
     * spaces or a tab.
     *
     * @returns The words, mentions and line breaks, as the editor's JSON.
     */
    const words = (): JSONContent[] => {
      const pieces: JSONContent[] = random() < 0.15 ? [{ type: 'text', text: pick(INDENTS) }] : [];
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
     * A paragraph that shows nothing: empty, or of only line breaks, spaces
     * or no-break spaces.
     *
     * @returns It, as the editor's JSON.
     */
    const blank = (): JSONContent => {
      const roll = random();
      if (roll < 0.4) {
        return { type: 'paragraph' };
      }
      if (roll < 0.7) {
        return {
          type: 'paragraph',
          content: Array.from({ length: some(3) }, () => ({ type: 'hardBreak' })),
        };
      }
      return roll < 0.85
        ? { type: 'paragraph', content: [{ type: 'text', text: pick([' ', '\t', '\u00a0']) }] }
        : {
            type: 'paragraph',
            content: [
              { type: 'text', text: ' ' },
              { type: 'hardBreak' },
              { type: 'text', text: '\u00a0' },
            ],
          };
    };
    /**
     * A list of one to three items: bullets, numbers from one of
     * {@link STARTS} or things to do, some items without words, some with a
     * second paragraph, a heading, a quote, a rule or a list inside them.
     *
     * @param depth - How deep the list is nested.
     * @returns It, as the editor's JSON.
     */
    const list = (depth = 0): JSONContent => {
      const roll = random();
      /**
       * An item's blocks: a paragraph, maybe empty, then maybe another, a
       * heading, a quote, a rule or a list.
       *
       * @returns The blocks.
       */
      const blocks = (): JSONContent[] => {
        const more = random();
        const first = random() < 0.15 ? { type: 'paragraph' } : paragraph();
        if (more < 0.1) {
          return [first, paragraph()];
        }
        if (more < 0.15) {
          return [first, blank(), paragraph()];
        }
        if (more < 0.2) {
          return [first, { type: 'heading', attrs: { level: 2 }, content: words() }];
        }
        if (more < 0.25) {
          return [first, { type: 'blockquote', content: [paragraph()] }];
        }
        if (more < 0.3) {
          return [first, { type: 'horizontalRule' }];
        }
        return more < 0.45 && depth < 2 ? [first, list(depth + 1)] : [first];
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
     * A cell, holding one or two paragraphs or a list, some over two columns
     * or two rows, and some of the other kind than its row's, as a paste may
     * leave it.
     *
     * @param kind - A header cell or a cell, as its row holds.
     * @returns It, as the editor's JSON.
     */
    const cell = (kind: string): JSONContent => {
      let type = kind;
      if (random() < 0.1) {
        type = kind === 'tableHeader' ? 'tableCell' : 'tableHeader';
      }
      const roll = random();
      let content: JSONContent[] = [paragraph()];
      if (roll < 0.2) {
        content = [paragraph(), paragraph()];
      } else if (roll < 0.3) {
        content = [list(2)];
      } else if (roll < 0.35) {
        content = [blank(), paragraph()];
      }
      const span = random();
      if (span < 0.1) {
        return { type, attrs: { colspan: 2 }, content };
      }
      return span < 0.15 ? { type, attrs: { rowspan: 2 }, content } : { type, content };
    };
    /**
     * A block of a document: a paragraph (some showing nothing), a heading, a
     * quote, a list or a table.
     *
     * @returns It, as the editor's JSON.
     */
    const block = (): JSONContent => {
      const roll = random();
      if (roll < 0.28) {
        return paragraph();
      }
      if (roll < 0.35) {
        return blank();
      }
      if (roll < 0.5) {
        return { type: 'heading', attrs: { level: some(3) }, content: words() };
      }
      if (roll < 0.65) {
        return {
          type: 'blockquote',
          content: Array.from({ length: some(3) }, () => (random() < 0.2 ? blank() : paragraph())),
        };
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
    /**
     * Makes an editor.
     *
     * @returns The editor.
     */
    const makeEditor = () =>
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
    const editor = makeEditor();
    // What's written is read into another editor and written again.
    const reader = makeEditor();
    const differences: string[] = [];
    for (let count = 0; count < 300; count += 1) {
      const blocks = Array.from({ length: some(4) }, block).flatMap((current, index, all) =>
        // A bullet list right before a list of things to do (or after one) is one list on the
        // server, two in the editor, which can't mix them: kept one, as the text was written. Two
        // lists of things to do are one on the server too, as long as they're written alike.
        index > 0 && isOneListOnTheServer(all[index - 1], current)
          ? [{ type: 'paragraph', content: [{ type: 'text', text: 'Between' }] }, current]
          : [current],
      );
      editor.commands.setContent({ type: 'doc', content: blocks });
      const written = writeMarkdown(editor);
      const { container, unmount } = render(
        <MarkdownText text={written} id="text" fallback={<p>plain</p>} />,
      );
      const edited = shownShape(editor.view.dom);
      const shown = shownShape(container);
      unmount();
      // Blocks without words are no text, which the editor writes as nothing.
      if (!editor.isEmpty && edited !== shown) {
        differences.push(`${JSON.stringify(written)}:\n  editor ${edited}\n  server ${shown}`);
      }
      readMarkdown(reader, written);
      const again = writeMarkdown(reader);
      if (again !== written && !holdsNestedTaskParagraphs({ type: 'doc', content: blocks })) {
        differences.push(`${JSON.stringify(written)}:\n  written again ${JSON.stringify(again)}`);
      }
    }
    editor.destroy();
    reader.destroy();

    expect(differences).toEqual([]);
  });
});
