/**
 * @file What a page shows of a text, as one line that the editor's page and
 * the server's (`MarkdownText`) can be compared by: its blocks (rules too),
 * words, line breaks and boxes of things to do, without what only looks.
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

/**
 * What a page shows of a text: its blocks, words and line breaks, without
 * the elements that only look (a table's wrapper, a paragraph in a cell or
 * list item, a heading's level), and a thing to do's box as ☑ or ☐.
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
 * What a page shows of a text ({@link shape}), made comparable: spaces as
 * Markdown keeps them (a no-break space counts as one), no line break at the
 * end of a block or a paragraph (the server shows none there, and the
 * editor's last one only makes an empty line), and no empty paragraph (the
 * editor keeps one after a table).
 *
 * @param node - The page, or a part of it.
 * @returns What it shows, as a line of text.
 */
export default function shownShape(node: Node): string {
  return shape(node)
    .replace(/\s+/g, ' ')
    .replace(/ ?(⏎|¶|<\/?[A-Z0-9]+>) ?/g, '$1')
    .replace(/[⏎¶]+(<\/[A-Z0-9]+>)/g, '$1')
    .replace(/⏎+¶/g, '¶')
    .replace(/¶(<[A-Z]+>)/g, '$1')
    .replace(/([☐☑]) /g, '$1')
    .replace(/<P><\/P>/g, '');
}
