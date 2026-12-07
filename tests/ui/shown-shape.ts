/**
 * @file What a page shows of a text, as one line that the editor's page and
 * the server's (`MarkdownText`) can be compared by: its blocks (rules too),
 * words, line breaks, blank lines, the spaces a reader sees and boxes of
 * things to do, without what only looks. Spaces are counted as a browser
 * shows them: the editor and code keep every space (and a tab reaches the
 * next multiple of four), the server's page shows a run of spaces as one
 * and none at a line's start, except no-break spaces.
 */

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
  'TR',
  'TH',
  'TD',
  'BLOCKQUOTE',
  'HR',
]);

/** Blocks whose paragraphs are part of them: a tight list's item holds its words without one. */
const PARAGRAPH_HOLDERS = new Set(['LI', 'TH', 'TD']);

/** A space a page shows as written: in the editor or in code, and a no-break space. */
const KEPT_SPACE = '\u00a0';

/** A tab a page shows as written, in the editor or in code: up to the next tab stop. */
const KEPT_TAB = '\uE000';

/** How many columns a tab reaches to, as the editor shows it (`tab-size: 4`). */
const TAB_STOP = 4;

/** What a paragraph that shows nothing holds: spaces (no-break ones too), tabs and line breaks. */
const BLANK = /^[\s⏎\uE000]*$/;

/**
 * What starts a line in a shape, for a tab's columns: a line break, a
 * paragraph's end in a list item or a cell, a box, a line's end in code.
 */
const LINE_STARTS = new Set(['⏎', '¶', '☐', '☑', '\n']);

/**
 * How a part of a page shows the spaces in it: `kept` as written (the editor,
 * `white-space: break-spaces`, and code everywhere), or `collapsed` as the
 * server's page shows them (a run as one, none at a line's start, no-break
 * spaces as written).
 */
type SpaceMode = 'kept' | 'collapsed';

/**
 * How a part of a page shows the spaces in it ({@link SpaceMode}).
 *
 * @param element - The part.
 * @param around - How the part it's in shows them.
 * @returns How it shows them.
 */
function spaceModeOf(element: Element, around: SpaceMode): SpaceMode {
  const kept =
    element.tagName === 'PRE' ||
    element.tagName === 'CODE' ||
    element.classList.contains('ProseMirror');
  return kept ? 'kept' : around;
}

/**
 * A text's spaces marked as the part it's in shows them ({@link SpaceMode}):
 * kept ones as {@link KEPT_SPACE} and {@link KEPT_TAB}.
 *
 * @param text - The text.
 * @param mode - How its part shows its spaces.
 * @returns The text, its spaces marked.
 */
function markedSpaces(text: string, mode: SpaceMode): string {
  return mode === 'kept' ? text.replace(/ /g, KEPT_SPACE).replace(/\t/g, KEPT_TAB) : text;
}

/**
 * What a page shows of a text: its blocks, words and line breaks, a
 * paragraph that shows nothing as a `␣` for each of its lines (in a cell or
 * list item one `␣`, and none for its first paragraph, which is the item's
 * own line), without the elements that only look (a table's
 * wrapper, a paragraph in a cell or list item, a heading's level), and a
 * thing to do's box as ☑ or ☐. Spaces are marked as the part they're in
 * shows them ({@link markedSpaces}).
 *
 * @param node - The page, or a part of it.
 * @param mode - How the part it's in shows its spaces.
 * @returns What it shows, as a line of text.
 */
function shape(node: Node, mode: SpaceMode = 'collapsed'): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return markedSpaces(node.textContent ?? '', mode);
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
    return [...node.querySelectorAll('input')].map((box) => shape(box)).join('');
  }
  if (node.classList.contains('sr-only') && node.parentElement?.querySelector('[aria-hidden]')) {
    return node.textContent?.startsWith('Done') === true ? '☑' : '☐';
  }
  const inside = spaceModeOf(node, mode);
  const inner = [...node.childNodes].map((child) => shape(child, inside)).join('');
  if (MARKED_BLOCKS.has(node.tagName)) {
    // A heading's level, which the server shifts to fit the page's own headings, aside.
    const block = node.tagName.replace(/^H\d$/, 'H');
    return `<${block}>${inner}</${block}>`;
  }
  if (node.tagName === 'P') {
    const parent = node.parentElement;
    // A thing to do holds its paragraphs in a box of their own in the editor.
    const holder = parent?.tagName === 'DIV' ? parent.parentElement : parent;
    // A paragraph that shows nothing (the server's holds a no-break space a line) is its blank lines.
    const blank = BLANK.test(inner);
    if (PARAGRAPH_HOLDERS.has(holder?.tagName ?? '')) {
      // A blank line; an item's first paragraph is its own line, which a marker alone shows too in
      // the editor, where the server's holds a no-break space (a line above the block after it).
      const firstLine = node.parentElement?.firstElementChild === node;
      if (!blank || (firstLine && mode === 'collapsed')) {
        return `${inner}¶`;
      }
      return firstLine ? '¶' : '␣¶';
    }
    return blank ? `<P>${'␣'.repeat(inner.split('⏎').length)}</P>` : `<P>${inner}</P>`;
  }
  return inner;
}

/**
 * A shape with each kept tab as the kept spaces up to the next tab stop
 * ({@link TAB_STOP}), counting the columns from the line's start
 * ({@link LINE_STARTS}, or a block's tag).
 *
 * @param shaped - The shape.
 * @returns The same, its kept tabs as spaces.
 */
function withTabsAsSpaces(shaped: string): string {
  let column = 0;
  let inTag = false;
  return [...shaped]
    .map((character) => {
      if (inTag || character === '<') {
        inTag = character !== '>';
        column = 0;
        return character;
      }
      if (LINE_STARTS.has(character)) {
        column = 0;
        return character;
      }
      if (character === KEPT_TAB) {
        const width = TAB_STOP - (column % TAB_STOP);
        column += width;
        return KEPT_SPACE.repeat(width);
      }
      column += 1;
      return character;
    })
    .join('');
}

/**
 * A list item that starts with only a no-break space (a paragraph of one, or
 * one as its words) before a block: a line of its own, which a reader sees
 * as an empty line above the block. The editor's empty first paragraph in
 * an item that starts with a block isn't one: it's what the editor holds of
 * an item without words, as it holds one before a list.
 */
const LINE_OF_A_NO_BREAK_SPACE = /<LI>[^\S\u00a0]*\u00a0\s*¶?(?=<[A-Z])/g;

/**
 * What a page shows of a text ({@link shape}), made comparable: spaces as a
 * reader sees them (a run of collapsible spaces as one, none at a line's
 * start or end, kept ones as they are), a space a reader sees where a page
 * would otherwise show none as `·` (at a line's start, or a run of more than
 * one), no spaces at a heading's start (the editor writes a heading without
 * them), no line break at the end of a block or a paragraph with words (the
 * server shows none there, and the editor's last one only makes an empty
 * line), no paragraph end before a block (a tight item's words have none on
 * the server), a blank paragraph as its blank lines (`<P>␣␣</P>`, one `␣` in a
 * list item or a cell), a line of only a no-break space at an item's start
 * before a block as `⍽` ({@link LINE_OF_A_NO_BREAK_SPACE}), and no blank
 * paragraph at the text's start or end (the editor keeps one after a table).
 *
 * @param node - The page, or a part of it.
 * @returns What it shows, as a line of text.
 */
export default function shownShape(node: Node): string {
  return (
    withTabsAsSpaces(shape(node))
      .replace(LINE_OF_A_NO_BREAK_SPACE, '<LI>⍽')
      // A run of spaces the page collapses is one.
      .replace(/[ \t\n\r]+/g, ' ')
      // Spaces at a line's end show nothing, kept ones neither; nor collapsed ones at its start.
      .replace(/[\u00a0 ]+(?=⏎|¶|<\/?[A-Z0-9]+>|$)/g, '')
      .replace(/(⏎|¶|<\/?[A-Z0-9]+>) /g, '$1')
      .replace(/<H>\u00a0+/g, '<H>')
      .replace(/([☐☑]) /g, '$1')
      .replace(/[⏎¶]+(<\/[A-Z0-9]+>)/g, '$1')
      .replace(/⏎+¶/g, '¶')
      .replace(/¶(<[A-Z]+>)/g, '$1')
      // Every space a reader sees counts alike; where a page would show none, it's a `·`.
      .replace(/\u00a0/g, ' ')
      .replace(/ {2,}/g, (run) => '·'.repeat(run.length))
      .replace(/(⏎|¶|<[A-Z0-9]+>|[☐☑]) /g, '$1·')
      .replace(/^(?:<P>␣+<\/P>)+|(?:<P>␣+<\/P>)+$/g, '')
  );
}
