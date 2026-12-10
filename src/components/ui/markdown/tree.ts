/**
 * @file Turns a Markdown text into the tree a page renders: parsed as
 * CommonMark with GitHub Flavored Markdown's additions, every line break
 * and every space kept (`keptSpaces`), HTML left as text, and only allowed
 * elements let through. A text that would cost too much to render gets no
 * tree, and is shown as the plain text it is. Also the helpers both
 * renderers of the tree read it with, the page's (`elements.tsx`) and the
 * email's (`EmailMarkdown`), so they read a text the same way.
 */
import type { Element, ElementContent, Root, RootContent } from 'hast';
import type { Nodes } from 'mdast';
import type { ComponentProps } from 'react';
import rehypeHighlight from 'rehype-highlight';
import rehypeSanitize from 'rehype-sanitize';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { type Processor, unified } from 'unified';

import { storedMentionId } from '@/lib/requests';

import keptSpaces from './kept-spaces';
import { CODE_LANGUAGES } from './languages';
import SANITIZE_SCHEMA from './sanitize';

/**
 * How deep a text's tree may go. React renders a tree by calling itself for
 * every level, so a text nested thousands of levels deep (a line of `>`
 * marks) would overflow the stack and take the page down with it. Nobody
 * writes a hundred levels by hand.
 */
export const MAX_NESTING = 100;

/**
 * How many runs of `*` or `_` a text may have. The parser pairs each run
 * with the ones before it, so its time grows with their number squared:
 * 10,000 runs take half a second, 2,500 about 30 milliseconds. A long piece
 * of code with names_like_this stays well below.
 */
export const MAX_EMPHASIS_RUNS = 2500;

/** A run of emphasis marks: one or more `*`, or one or more `_`. */
const EMPHASIS_RUN = /\*+|_+/g;

/**
 * Counts the runs of emphasis marks in a text, also those in code, where
 * they cost nothing: counting more than the parser sees errs on the safe
 * side.
 *
 * @param text - The text.
 * @returns How many runs of `*` or `_` it has.
 */
export function emphasisRuns(text: string): number {
  return text.match(EMPHASIS_RUN)?.length ?? 0;
}

/**
 * Measures how deep a tree goes, with a loop: a function that called itself
 * per level would overflow the stack on the very trees this is here to find.
 *
 * @param tree - The parsed text.
 * @returns The number of levels below the root.
 */
export function nestingDepth(tree: Nodes): number {
  let deepest = 0;
  const waiting: [Nodes, number][] = [[tree, 0]];
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    const [node, depth] = next;
    deepest = Math.max(deepest, depth);
    if ('children' in node) {
      node.children.forEach((child) => waiting.push([child, depth + 1]));
    }
  }
  return deepest;
}

/** The ID the parser gives the heading of a text's footnotes; every text's is the same. */
export const FOOTNOTE_LABEL_ID = 'footnote-label';

/**
 * The arrow of the link from a footnote back to the text, followed by the
 * character that asks for it as text: alone, some systems draw it as an emoji.
 */
const FOOTNOTE_BACK_ARROW = '\u21A9\uFE0E';

/** A heading's tag name, with its depth. */
const HEADING_TAG = /^h([1-6])$/;

/**
 * Finds the depth of a text's highest heading: 1 for a text that has a `#`,
 * 2 for one whose headings start at `##`. The footnotes' label, which the
 * parser adds, doesn't count.
 *
 * @param tree - The text's tree.
 * @returns The lowest number of `#` any of its headings was written with; 1 without headings.
 */
export function highestHeading(tree: Root): number {
  let highest: number | null = null;
  const waiting: Root['children'] = [...tree.children];
  for (let node = waiting.pop(); node; node = waiting.pop()) {
    if (node.type === 'element') {
      const depth = HEADING_TAG.exec(node.tagName)?.[1];
      if (depth && node.properties.id !== FOOTNOTE_LABEL_ID) {
        highest = Math.min(highest ?? Number(depth), Number(depth));
      }
      waiting.push(...node.children);
    }
  }
  return highest ?? 1;
}

/** The lowest heading HTML has: a text's headings go no lower, however many `#` they have. */
export const LOWEST_HEADING = 6;

/**
 * The text of a part of a text's tree: its own, or that of everything in it
 * (the highlighter splits a block's code into coloured parts).
 *
 * @param node - The part.
 * @returns Its text.
 */
export function textOf(node: ElementContent): string {
  if (node.type === 'text') {
    return node.value;
  }
  return node.type === 'element' ? node.children.map(textOf).join('') : '';
}

/**
 * A block's code as it was written, without the line break the parser ends
 * it with: pasted in a terminal, a command mustn't run by itself.
 *
 * @param block - The block's node in the text's tree.
 * @returns The code.
 */
export function writtenCode(block: Element | undefined): string {
  const code = block === undefined ? '' : textOf(block);
  return code.endsWith('\n') ? code.slice(0, -1) : code;
}

/** The attributes of a link in a text, with the two that mark a footnote's links. */
export type MarkdownLinkProps = ComponentProps<'a'> & {
  /** Set on the link from a text to its footnote. */
  'data-footnote-ref'?: unknown;
  /** Set on the link from a footnote back to the text. */
  'data-footnote-backref'?: unknown;
};

/**
 * Finds what stands inside a link that's shown as one: the links and images
 * in its text. HTML has no link inside a link: a browser ends the outer link
 * where the inner one starts, so the words after it would lose their link
 * (and React warns). The parser puts a link inside a link for a footnote's
 * reference (`[see [^1]](…)`) and an address between angle brackets
 * (`[see <https://adiutor.dev/y>](…)`), and the renderers make an image a
 * link (`[see ![plan](…)](…)`). Both renderers show what this finds as part
 * of the link around it: an image as its description, a link as its text.
 * Inside a link that isn't shown as one (its text shown as text) nothing
 * nests, so what's in it keeps its own link. It reads the tree with a loop,
 * like {@link nestingDepth}, and changes nothing.
 *
 * @param tree - The text's tree.
 * @param shownAsLink - Whether the renderer shows a link as a link with its text in it.
 * @returns The links and images inside such a link, to be shown as text.
 */
export function insideLinks(
  tree: Root,
  shownAsLink: (link: Element) => boolean,
): ReadonlySet<Element> {
  const inside = new Set<Element>();
  const waiting: [Root | RootContent, boolean][] = [[tree, false]];
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    const [node, inLink] = next;
    if (node.type === 'element' && inLink && (node.tagName === 'a' || node.tagName === 'img')) {
      inside.add(node);
    }
    if (node.type === 'root' || node.type === 'element') {
      const linksHere =
        inLink || (node.type === 'element' && node.tagName === 'a' && shownAsLink(node));
      node.children.forEach((child) => waiting.push([child, linksHere]));
    }
  }
  return inside;
}

/**
 * The person a link in a stored text mentions: a mention's marker is a link
 * whose address names the mention (`storedMentionId`). A marker that names
 * nobody the text mentions isn't a mention, and is shown as its link's text,
 * like any address that's no place.
 *
 * @param href - The link's address.
 * @param mentions - The people the text mentions, by the ID its markers name.
 * @returns The person, as the renderer shows them, or `undefined` when the link mentions nobody.
 */
export function mentionOf<T>(href: unknown, mentions: Readonly<Record<string, T>>): T | undefined {
  const mentionId = typeof href === 'string' ? storedMentionId(href) : null;
  return mentionId !== null && Object.hasOwn(mentions, mentionId) ? mentions[mentionId] : undefined;
}

/**
 * Stops the parser from reading HTML: a tag stays the text it was typed as,
 * so "use the <b> tag" shows as written and nothing someone typed becomes an
 * element. (Left on, the allow-list would drop the tags and their text would
 * lose its meaning.)
 */
function withoutHtml(this: Processor) {
  const data = this.data();
  data.micromarkExtensions = [
    ...(data.micromarkExtensions ?? []),
    { disable: { null: ['htmlFlow', 'htmlText'] } },
  ];
}

/**
 * What reads a text: CommonMark with GitHub Flavored Markdown's additions,
 * HTML left as text. The text's tree is rendered from what it reads
 * ({@link markdownTree}), and a text the company reads is checked with it
 * before it's saved (`withoutStaffPageLinks` in `src/server/requests/`),
 * so both see the same links.
 *
 * @returns The reader, ready to parse or to take the renderer's steps.
 */
export function markdownReader() {
  return unified().use(remarkParse).use(withoutHtml).use(remarkGfm);
}

/**
 * Builds what colours the code of the blocks that name a language we know.
 * It never guesses a language.
 *
 * @returns The highlighter.
 */
function buildHighlighter() {
  return unified().use(rehypeHighlight, { languages: CODE_LANGUAGES }).freeze();
}

/**
 * The highlighter, built once, on first use: building it reads every
 * grammar, which a page that shows up to fifty texts shouldn't do fifty times.
 */
let highlighter: ReturnType<typeof buildHighlighter> | undefined;

/**
 * Colours the code in a tree, in place.
 *
 * @param tree - The tree of a text, after the allow-list.
 */
function highlight(tree: Root) {
  const ready = highlighter ?? buildHighlighter();
  highlighter = ready;
  ready.runSync(tree);
}

/** What rendering a text needs to know about the page it's on. */
export interface MarkdownTreeOptions {
  /** A name no other text on the page has, for the IDs of the text's footnotes. */
  id: string;
  /** The heading of the footnotes, for screen readers. */
  footnoteLabel: string;
  /**
   * The name of the link from a footnote back to where it's referred to.
   *
   * @param number - The footnote's number, from 1.
   * @returns The link's accessible name.
   */
  footnoteBackLabel: (number: number) => string;
}

/**
 * Parses a Markdown text into the tree to render, its spaces kept as
 * written ({@link keptSpaces}). The allow-list runs before the highlighter,
 * so the highlighter's markup is the only markup added after it.
 *
 * The footnotes' label is written as an `h1`; where it's rendered, headings
 * are lowered to fit the page like every heading in the text.
 *
 * @param text - The text, as it was stored.
 * @param options - What the page gives: the text's name and the footnotes' labels.
 * @returns The tree, or `null` for a text to show as plain text: one with
 *   too many emphasis marks, or nested too deeply.
 */
export default function markdownTree(text: string, options: MarkdownTreeOptions): Root | null {
  if (emphasisRuns(text) > MAX_EMPHASIS_RUNS) {
    return null;
  }
  const processor = markdownReader()
    .use(remarkBreaks)
    .use(keptSpaces, text)
    .use(remarkRehype, {
      clobberPrefix: `${options.id}-`,
      footnoteLabel: options.footnoteLabel,
      footnoteLabelTagName: 'h1',
      footnoteBackContent: FOOTNOTE_BACK_ARROW,
      /**
       * Names the link from a footnote back to the text; the parser counts footnotes from 0.
       *
       * @param index - The footnote's place among the footnotes.
       * @returns The link's name.
       */
      footnoteBackLabel: (index) => options.footnoteBackLabel(index + 1),
    })
    .use(rehypeSanitize, SANITIZE_SCHEMA);
  try {
    const parsed = processor.parse(text);
    if (nestingDepth(parsed) > MAX_NESTING) {
      return null;
    }
    const tree = processor.runSync(parsed);
    highlight(tree);
    return tree;
  } catch (error) {
    // Nested so deeply that the parser's own walk through the tree overflowed the stack.
    if (error instanceof RangeError) {
      return null;
    }
    throw error;
  }
}
