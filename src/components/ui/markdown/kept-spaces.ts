/**
 * @file Spaces in a text shown as they were written. A page and an email
 * show a text's words with `white-space: normal`, so a browser drops the
 * spaces a line starts with and shows a run of spaces as one, where the
 * editor shows every space. This step of the server's renderer turns the
 * spaces a browser would collapse into no-break spaces, which it shows:
 * every space at a line's start (a block's first words, or after a line
 * break), and every space after the first of a run, so a long run can still
 * wrap at its first space. A tab is as many spaces as reach the next
 * multiple of four columns, as the editor shows it. Each paragraph, heading
 * and table cell is read as one stream of words, across bold, italics,
 * links and the rest, so a run that goes on in bold counts as one. Code
 * keeps its own spaces (through CSS, so copied code stays exact), also
 * after a line break, where the next step would trim them. The spaces
 * between a task's box and its words are part of the box, not of the words,
 * so they don't show. Only text changes: no element is added, and the
 * stored text stays as written.
 */
import type { ListItem, Nodes, Paragraph, PhrasingContent, Root } from 'mdast';

/** How many columns a tab reaches to: the next multiple of four, as the editor shows it. */
export const TAB_STOP = 4;

/** What a space a browser would collapse becomes: a no-break space, which it shows. */
const NO_BREAK_SPACE = '\u00a0';

/** Where a paragraph's or a heading's stream of words has got to. */
class WordStream {
  /** Whether nothing but spaces stands before this place on its line. */
  private atLineStart = true;

  /** Whether the character before this place is a space the browser shows as its run's one. */
  private afterSpace = false;

  /** How many columns into its line this place is, for a tab. */
  private column = 0;

  /**
   * One space of a run as shown: a no-break space at a line's start or
   * after another space, else a space, where a long run may wrap.
   *
   * @returns The space.
   */
  space(): string {
    const kept = this.atLineStart || this.afterSpace;
    this.afterSpace = true;
    this.column += 1;
    return kept ? NO_BREAK_SPACE : ' ';
  }

  /**
   * A tab as shown: the spaces up to the next tab stop ({@link TAB_STOP}).
   *
   * @returns The spaces.
   */
  tab(): string {
    const width = TAB_STOP - (this.column % TAB_STOP);
    return Array.from({ length: width }, () => this.space()).join('');
  }

  /**
   * Moves past something that isn't a space: a character, or code.
   *
   * @param width - How many columns it takes.
   */
  word(width: number) {
    this.atLineStart = false;
    this.afterSpace = false;
    this.column += width;
  }

  /** Moves to the start of the next line. */
  newLine() {
    this.atLineStart = true;
    this.afterSpace = false;
    this.column = 0;
  }

  /**
   * A text's words as shown: its spaces kept ({@link WordStream.space}),
   * each tab as the spaces up to the next tab stop.
   *
   * @param value - The words.
   * @returns The words as shown.
   */
  shown(value: string): string {
    return [...value]
      .map((character) => {
        if (character === ' ') {
          return this.space();
        }
        if (character === '\t') {
          return this.tab();
        }
        if (character === '\n') {
          this.newLine();
        } else {
          this.word(1);
        }
        return character;
      })
      .join('');
  }
}

/**
 * Nodes of a paragraph's or a heading's words with their spaces kept, as one
 * stream: their texts and those inside bold, italics, links and the rest, a
 * line break starting a new line. Code and anything else is a word of its
 * own, whose spaces stay as they are. Code after a line break is kept whole:
 * the step that makes HTML trims the spaces and tabs at the start of what
 * follows a line break, also the first text inside code, whose spaces CSS
 * keeps, so `a⏎`  `` showed an empty box. An empty text stands between them,
 * which is trimmed instead.
 *
 * @param nodes - The nodes, in order.
 * @param stream - Where the block's words have got to.
 * @returns The nodes as shown.
 */
function wordsIn(nodes: readonly PhrasingContent[], stream: WordStream): PhrasingContent[] {
  /**
   * One node of the stream, as shown.
   *
   * @param node - The node.
   * @returns The node as shown.
   */
  const inWords = (node: PhrasingContent): PhrasingContent => {
    if (node.type === 'text') {
      return { ...node, value: stream.shown(node.value) };
    }
    if (node.type === 'break') {
      stream.newLine();
      return node;
    }
    if ('children' in node) {
      return { ...node, children: wordsIn(node.children, stream) };
    }
    stream.word('value' in node ? [...node.value].length : 1);
    return node;
  };
  return nodes.flatMap((node, index): PhrasingContent[] => {
    const shown = inWords(node);
    return node.type === 'inlineCode' && nodes[index - 1]?.type === 'break'
      ? [{ type: 'text', value: '' }, shown]
      : [shown];
  });
}

/**
 * A task's first words without the spaces and tabs between its box and them,
 * which the parser leaves at their start (`- [x]  two` reads " two"): those
 * that are spaces or tabs in the text as written, not a reference
 * (`- [x] &#x20;two`, as the editor writes words that start with a space).
 *
 * @param paragraph - The task's first paragraph.
 * @param source - The text as written.
 * @returns The paragraph, without them.
 */
function withoutBoxSpaces(paragraph: Paragraph, source: string): Paragraph {
  const [first, ...rest] = paragraph.children;
  // The paragraph's own start, which is its first text's: splitting the text at a line break drops the text's.
  const start = paragraph.position?.start.offset;
  if (first?.type !== 'text' || start === undefined) {
    return paragraph;
  }
  let syntax = 0;
  while (
    (first.value[syntax] === ' ' || first.value[syntax] === '\t') &&
    source[start + syntax] === first.value[syntax]
  ) {
    syntax += 1;
  }
  const words: PhrasingContent = { ...first, value: first.value.slice(syntax) };
  return syntax === 0 ? paragraph : { ...paragraph, children: [words, ...rest] };
}

/**
 * A task's or a list item's blocks, a task's first words without the spaces
 * between its box and them ({@link withoutBoxSpaces}).
 *
 * @param item - The item.
 * @param source - The text as written.
 * @returns Its blocks.
 */
function itemBlocks(item: ListItem, source: string): ListItem['children'] {
  const [first, ...rest] = item.children;
  if (typeof item.checked !== 'boolean' || first?.type !== 'paragraph') {
    return item.children;
  }
  return [withoutBoxSpaces(first, source), ...rest];
}

/**
 * A node of a text's tree with the spaces of every paragraph, heading and
 * table cell in it kept ({@link wordsIn}), each its own stream, also inside
 * lists, quotes and footnotes. Code is left as it is.
 *
 * @param node - The node.
 * @param source - The text as written, for the spaces after a task's box.
 * @returns The node as shown.
 */
function inBlocks<T extends Nodes>(node: T, source: string): T {
  if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'tableCell') {
    return { ...node, children: wordsIn(node.children, new WordStream()) };
  }
  if (node.type === 'listItem') {
    return {
      ...node,
      children: itemBlocks(node, source).map((child) => inBlocks(child, source)),
    };
  }
  if (!('children' in node)) {
    return node;
  }
  return { ...node, children: node.children.map((child) => inBlocks(child, source)) };
}

/**
 * The renderer's step that keeps a text's spaces as written: it runs on
 * the parsed tree, after the line breaks are made and before the tree
 * becomes HTML, where only spaces and tabs around a line's end are trimmed,
 * so the no-break spaces stay.
 *
 * @param source - The text as written, which tells the spaces after a task's
 *   box from a reference.
 * @returns The step, which gives the tree with its spaces kept.
 */
export default function keptSpaces(source = '') {
  return (tree: Root): Root => inBlocks(tree, source);
}
