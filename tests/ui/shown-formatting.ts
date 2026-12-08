/**
 * @file What formatting and links a page shows on each character of a text,
 * so the editor's page and the server's (`MarkdownText`) can be compared by it.
 */

/** The letter that stands for each element of formatting, as the editor and the server show it. */
const FORMATTING_ELEMENTS: Readonly<Record<string, string>> = {
  STRONG: 'b',
  EM: 'i',
  DEL: 's',
  S: 's',
  CODE: 'c',
};

/**
 * The characters a part of a page shows, each with its formatting, and its
 * line breaks. Text for screen readers only (a link's "opens in a new tab")
 * isn't part of it.
 *
 * @param node - The page, or a part of it.
 * @param formatting - The formatting around it, as {@link FORMATTING_ELEMENTS} has it.
 * @param link - Where the link around it goes, if there's one.
 * @returns The characters, without the spaces.
 */
function characters(node: Node, formatting: string, link = ''): string[] {
  if (node.nodeType === Node.TEXT_NODE) {
    return [...(node.textContent ?? '')]
      .filter((character) => character.trim() !== '')
      .map((character) => `${character}${formatting}${link === '' ? '' : `→${link}`}`);
  }
  if (!(node instanceof Element) || node.classList.contains('sr-only')) {
    return [];
  }
  if (node.tagName === 'BR') {
    return node.classList.contains('ProseMirror-trailingBreak') ? [] : ['⏎'];
  }
  const own = FORMATTING_ELEMENTS[node.tagName] ?? '';
  const inside = [...new Set([...formatting, ...own])].sort().join('');
  const target = node instanceof HTMLAnchorElement ? node.href : link;
  return [...node.childNodes].flatMap((child) => characters(child, inside, target));
}

/**
 * What a page shows of a text's formatting: each character that isn't a
 * space with the letters of its formatting (`b` for bold, `i` for italics,
 * `s` for strikethrough, `c` for code) and, in a link, an arrow with where
 * it goes (`a→https://adiutor.dev`), and a `⏎` for each line break but
 * those at the start and the end (`ab b ⏎ ci` for a bold "a", a "b" and an
 * italic "c" on the next line). Spaces show no bold or italics, and the
 * editor writes those at the edge of formatting outside it.
 *
 * @param page - The page, or a part of it.
 * @returns The characters, as a line of text.
 */
export default function shownFormatting(page: Node): string {
  return characters(page, '')
    .join(' ')
    .replace(/^(?:⏎ ?)+|(?: ?⏎)+$/g, '');
}
