/**
 * @file What the editor knows of Markdown: the formatting it offers, how a
 * Markdown text becomes its content and back, and the rules that keep what
 * the editor shows in step with what the server renders (`MarkdownText`).
 *
 * - HTML is never read: a tag stays the text it was typed as.
 * - Only whole `http` and `https` addresses are links, and in a text the
 *   company reads never one of the staff's pages: such a link is its text.
 *   An address typed or pasted links by itself as GitHub Flavored Markdown
 *   links it where the text is read: one that starts with `www.` goes to
 *   `http://` and the address (`autolinkTarget`). Read from Markdown, it
 *   links only where the server lets it start, so never inside a word
 *   (`autolinksAfter`).
 * - An image is kept as it was written and shown by its description; it's
 *   never loaded.
 * - A mention is the marker of someone picked from the list at "@": a link
 *   to their key, shown as their name. A marker of any other shape is the
 *   text of its link, as where a text is read.
 * - What's pasted with its formatting keeps its mentions and images: their
 *   elements carry what the editor reads them back from (a mention's key,
 *   an image's Markdown), in the editor and, for a mention, where a text is
 *   read. A mention's element is never a link, also when it links to the
 *   person's page.
 * - Tab and Shift+Tab are never taken: they leave the editor, like any field.
 */
import { Heading } from '@tiptap/extension-heading';
import { Link, type LinkOptions } from '@tiptap/extension-link';
import {
  BulletList,
  ListItem,
  ListKeymap,
  OrderedList,
  TaskItem,
  TaskList,
} from '@tiptap/extension-list';
import { Paragraph } from '@tiptap/extension-paragraph';
import { Table, TableKit } from '@tiptap/extension-table';
import { Markdown } from '@tiptap/markdown';
import {
  type MarkType,
  type Node as ProseMirrorNode,
  type ResolvedPos,
  Slice,
} from '@tiptap/pm/model';
import {
  type EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from '@tiptap/pm/state';
import { Transform } from '@tiptap/pm/transform';
import {
  combineTransactionSteps,
  decodeHtmlEntities,
  type Editor,
  Extension,
  findChildrenInRange,
  getChangedRanges,
  InputRule,
  type JSONContent,
  type BlockParserConfig,
  type MarkdownLexerConfiguration,
  type MarkdownParseHelpers,
  type MarkdownParseResult,
  type MarkdownRendererHelpers,
  type MarkdownToken,
  markPasteRule,
  type Extensions,
  type KeyboardShortcutCommand,
  Node,
  parseIndentedBlocks,
  type RenderContext,
} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { exitSuggestion, Suggestion } from '@tiptap/suggestion';

import { defined } from '@/lib/defined';
import {
  autolinksAfter,
  autolinkTarget,
  isMentionKey,
  isStaffPage,
  lastCharacterRead,
  linkTarget,
  textLinkTarget,
  writtenMentionKey,
  writtenMentionMarker,
} from '@/lib/requests';

import { writtenLinkClasses } from '../external-link';
import {
  bracketDepth,
  endsInAddress,
  serverAddress,
  serverAddresses,
  withAddressMarksHidden,
} from './editor-address-ends';
import {
  blankLines,
  isBlank,
  isOneBlankLine,
  withBlankLinesRead,
  withoutBlankEdges,
  withUnwrittenBlanksLeftOut,
} from './editor-blank-lines';
import editorCodeBlock from './editor-code-block';
import {
  withHeadingEndAsText,
  withHeadingWordsTrimmed,
  withLineEndsTrimmed,
  withLineStartsEscaped,
} from './editor-line-starts';
import {
  addressAsRead,
  linksBothWays,
  markdownAddress,
  markerKey,
  renderedAddress,
  startsAsKeptLink,
} from './editor-link-addresses';
import {
  isListApart,
  type ListSource,
  itemTextAsWritten,
  putBackTrimmed,
  startsAtOtherNumber,
  trimmedOffAList,
  withBoxListsJoined,
  withItemsFirstLine,
  withListsApart,
  withNoWordsRead,
  withOtherMarker,
  withTasksFirstLine,
} from './editor-lists';
import editorMarked, { sharedMarked } from './editor-marked';
import type { MentionList } from './editor-mentions';
import { ONE_LINE_BLOCKS, onOneLine, TABLE_CELLS, withBlocksOnOneLine } from './editor-one-line';
import { asNumericReferences, referenceAt, withReferencesRead } from './editor-references';
import withSpaceRunsApart from './editor-space-runs';
import asMarkdownGrid, {
  startsTable,
  withCellEdgeSpacesAsReferences,
  writtenTable,
} from './editor-tables';
import type { MentionChoice } from './mentions';
import { markdownStyles } from './styles';

/** The texts the editor's content needs, in the reader's language. */
export interface EditorLabels {
  /**
   * What an image is shown as, from its description.
   *
   * @param description - The image's description, or nothing.
   * @returns The text to show in its place.
   */
  image: (description: string) => string;
  /**
   * The name of a task's checkbox.
   *
   * @param task - The task's text.
   * @param done - Whether it's ticked.
   * @returns The checkbox's accessible name.
   */
  task: (task: string, done: boolean) => string;
  /** The caption of a block of code that names no language ("Code"). */
  code: string;
}

/**
 * Takes Tab and Shift+Tab out of an extension's shortcuts. Lists and tables
 * use them to indent and to move between cells, which would keep someone on
 * the keyboard inside the editor; here they move focus on, like in any field.
 *
 * @param shortcuts - The extension's shortcuts.
 * @returns The same shortcuts without the two.
 */
function withoutTab(
  shortcuts: Record<string, KeyboardShortcutCommand>,
): Record<string, KeyboardShortcutCommand> {
  return Object.fromEntries(
    Object.entries(shortcuts).filter(([keys]) => keys !== 'Tab' && keys !== 'Shift-Tab'),
  );
}

/**
 * The shortcuts of a list item or a thing to do: its own without Tab and
 * Shift+Tab, and nesting with Ctrl or Cmd and the square brackets instead,
 * since Tab is left to the browser.
 *
 * @param editor - The editor.
 * @param name - The item's node, e.g. `listItem`.
 * @param own - The item's own shortcuts.
 * @returns The shortcuts.
 */
function nestingShortcuts(
  editor: Editor,
  name: string,
  own: Record<string, KeyboardShortcutCommand>,
): Record<string, KeyboardShortcutCommand> {
  return {
    ...withoutTab(own),
    /**
     * Nests the item under the one above it.
     *
     * @returns Whether it did.
     */
    'Mod-]': () => editor.commands.sinkListItem(name),
    /**
     * Lifts the item out of the list it's nested in.
     *
     * @returns Whether it did.
     */
    'Mod-[': () => editor.commands.liftListItem(name),
  };
}

/**
 * Stand-ins for the spaces of code while Tiptap writes it: it drops the
 * formatting of a text of only spaces, so the code's box was lost, and
 * moves the spaces at the edges of formatting out of it, so code lost the
 * spaces it starts or ends with (and `x``\u237D\u237D` was written `` `x``` ``,
 * which shows its backticks). Characters of Unicode's private use area,
 * which no text holds.
 */
const HELD_SPACES: Readonly<Record<string, string>> = {
  ' ': '\uE001',
  '\t': '\uE002',
  '\u00a0': '\uE003',
};

/** Code of only spaces, tabs and no-break spaces. */
const ONLY_SPACES = /^[ \t\u00a0]+$/;

/** The spaces, tabs and no-break spaces a text starts with, and those it ends with. */
const EDGE_SPACES = /^[ \t\u00a0]+|[ \t\u00a0]+$/g;

/**
 * Spaces as their stand-ins ({@link HELD_SPACES}).
 *
 * @param spaces - The spaces.
 * @returns Their stand-ins.
 */
const asHeld = (spaces: string) => [...spaces].map((space) => HELD_SPACES[space] ?? space).join('');

/**
 * Whether a node of a paragraph's words is code.
 *
 * @param node - The node.
 * @returns Whether it is.
 */
const isCode = (node: JSONContent | undefined) =>
  node?.type === 'text' && (node.marks ?? []).some((mark) => mark.type === 'code');

/**
 * Whether a node of a paragraph's words ends in an address written out
 * ({@link endsInAddress}) that isn't a link: a link is written with its
 * address closed off where something follows it.
 *
 * @param node - The node.
 * @returns Whether it does.
 */
const endsInPlainAddress = (node: JSONContent | undefined) =>
  node?.type === 'text' &&
  !(node.marks ?? []).some((mark) => mark.type === 'link') &&
  endsInAddress(node.text ?? '');

/** The stand-in for a tab written as it is ({@link HELD_SPACES}). */
const HELD_TAB = HELD_SPACES['\t'] ?? '\t';

/**
 * The texts of a piece of code with its spaces held as stand-ins
 * ({@link withSpacesAsCodeHeld}).
 *
 * @param code - The texts, in a row.
 * @param apart - Whether the spaces it starts with are left for Tiptap to write before it.
 * @param tabsHeld - Whether all of its tabs are held.
 * @returns The same, its spaces held.
 */
function codeHeld(code: readonly JSONContent[], apart: boolean, tabsHeld: boolean): JSONContent[] {
  const whole = code.map((node) => node.text ?? '').join('');
  const padded = !apart && !ONLY_SPACES.test(whole) && whole.startsWith(' ') && whole.endsWith(' ');
  return code.map((node, index) => {
    const first = index === 0;
    const last = index === code.length - 1;
    const text = node.text ?? '';
    const written = padded ? `${first ? ' ' : ''}${text}${last ? ' ' : ''}` : text;
    const before = apart && first ? (/^[ \t\u00a0]+/.exec(written)?.[0] ?? '') : '';
    const words = written.slice(before.length);
    const held = ONLY_SPACES.test(words)
      ? asHeld(words)
      : words.replace(EDGE_SPACES, (spaces, at: number) =>
          (at === 0 ? first : last) ? asHeld(spaces) : spaces,
        );
    return { ...node, text: before + (tabsHeld ? held.replace(/\t/g, HELD_TAB) : held) };
  });
}

/**
 * A paragraph's words with the spaces of its code held as stand-ins
 * ({@link HELD_SPACES}), so Tiptap writes them inside the code: those a
 * piece of code (one text, or several in a row) starts and ends with, and
 * every space of code of only spaces. Code that starts and ends with a
 * space gets one more at each end, as CommonMark reads code without one
 * space at each end then. In a list or a table's cell, all of its tabs are
 * held, so that every other tab, which is written as a reference there
 * ({@link withHeldSpacesBack}), is the words' own: a reference in code would
 * show as written. Code right after an address written out in plain words
 * ({@link endsInPlainAddress}) leaves the spaces it starts with to Tiptap,
 * which writes them before it: the address would run on into the code's
 * backtick, where the space ends it.
 *
 * @param content - The paragraph's words.
 * @param tabsHeld - Whether all the tabs of its code are held (in a list or a table's cell).
 * @returns The same, its code's spaces held.
 */
function withSpacesAsCodeHeld(content: readonly JSONContent[], tabsHeld: boolean): JSONContent[] {
  const held: JSONContent[] = [];
  let start = 0;
  while (start < content.length) {
    let end = start + 1;
    while (isCode(content[start]) && isCode(content[end])) {
      end += 1;
    }
    const nodes = content.slice(start, end);
    held.push(
      ...(isCode(content[start])
        ? codeHeld(nodes, endsInPlainAddress(content[start - 1]), tabsHeld)
        : nodes),
    );
    start = end;
  }
  return held;
}

/**
 * A paragraph as written with the spaces of code held as stand-ins
 * ({@link withSpacesAsCodeHeld}) as they are, after the words' own tabs,
 * where they're held, as references: marked turns a tab in a task's lines
 * into spaces, so a tab typed in one came back as other spaces than readers
 * see. A tab right after an address written out ({@link endsInAddress})
 * stays a tab, as the address would run on into a reference.
 *
 * @param written - The paragraph as Tiptap wrote it.
 * @param tabsHeld - Whether the tabs of its code were held, so that every other tab is written as a reference.
 * @returns The same, its spaces back.
 */
function withHeldSpacesBack(written: string, tabsHeld: boolean): string {
  const tabsWritten = tabsHeld
    ? written.replace(/\t/g, (tab, at: number) => (endsInAddress(written, at) ? tab : '&#x9;'))
    : written;
  return tabsWritten.replace(
    /[\uE001-\uE003]/g,
    (held) => Object.keys(HELD_SPACES).find((space) => HELD_SPACES[space] === held) ?? held,
  );
}

/**
 * A line of only spaces of which some are spaces Markdown counts as a
 * character (a no-break space): blank to JavaScript, words to the server.
 */
const LINE_OF_CHARACTER_SPACES = /^(?=[^\S\n]*[^\S\n\r \t])[^\S\n]+$/gm;

/**
 * A paragraph as written with each line of only no-break spaces as
 * references ({@link LINE_OF_CHARACTER_SPACES}): Tiptap writes a line of
 * only spaces in a quote as `>`, which ends the quote's paragraph there.
 *
 * @param words - The paragraph, as written.
 * @returns The same, those lines as references.
 */
function withSpaceLinesAsReferences(words: string): string {
  return words.replace(LINE_OF_CHARACTER_SPACES, (line) =>
    line.replace(/[^\S\r \t]/g, (space) => `&#x${space.charCodeAt(0).toString(16)};`),
  );
}

/**
 * A paragraph, written as Markdown with each line's start kept as text
 * ({@link withLineStartsEscaped}): a line that starts like a heading, a list
 * or a rule stays the words it is once the text is saved, the spaces a line
 * starts with stay in it, and a line that hard breaks leave empty stays a line. A
 * paragraph that shows nothing is written as the blank lines it shows
 * ({@link blankLines}), and read back as the same paragraph
 * ({@link withBlankLinesRead}). It's the paragraph everywhere, in lists,
 * quotes and tables too.
 */
const EditorParagraph = Paragraph.extend({
  /**
   * Reads the paragraph as Tiptap does, lines of only a no-break space as
   * empty lines, so a blank paragraph reads back as it was written.
   *
   * @param token - The paragraph as marked read it.
   * @param helpers - The Markdown reader's helpers.
   * @returns The paragraph.
   */
  parseMarkdown(token, helpers) {
    const read = defined(this.parent, "the paragraph's reader")(token, helpers);
    return Array.isArray(read) || 'mark' in read ? read : withBlankLinesRead(read);
  },
  /**
   * Writes the paragraph as Tiptap does, its line starts kept as text, its
   * lines of only no-break spaces as references ({@link withSpaceLinesAsReferences}),
   * and without what the server never shows at a line's end
   * ({@link withLineEndsTrimmed}). In a list (any level of indentation) or a
   * table's cell, its tabs are written as references ({@link withHeldSpacesBack}).
   * A paragraph that shows nothing ({@link isBlank}) is written as its blank
   * lines, or as nothing in a table's cell, which is one line (Tiptap writes
   * a cell's paragraph as the table's child).
   *
   * @param node - The paragraph.
   * @param helpers - The Markdown writer's helpers.
   * @param context - Where the paragraph stands among its neighbours.
   * @returns The paragraph as Markdown.
   */
  renderMarkdown(node, helpers, context) {
    const inCell = context.parentType === 'table';
    if (isBlank(node.content)) {
      return inCell ? '' : blankLines(node.content);
    }
    const tabsHeld = inCell || context.level > 0;
    const kept =
      node.content === undefined
        ? node
        : {
            ...node,
            content: withSpacesAsCodeHeld(withLineEndsTrimmed(node.content), tabsHeld),
          };
    const written = defined(this.parent, "the paragraph's writer")(kept, helpers, context);
    return withSpaceLinesAsReferences(
      withLineStartsEscaped(withHeldSpacesBack(written, tabsHeld), inCell),
    );
  },
});

/**
 * A heading, written as Markdown without the spaces around its words
 * ({@link withHeadingWordsTrimmed}) and with its end kept as text
 * ({@link withHeadingEndAsText}): a heading that ends in a `#` after a
 * space (`Step #`), or is only `#`, keeps it once the text is saved. A
 * heading without words is written as its marks alone (`##`).
 */
const EditorHeading = Heading.extend({
  /**
   * Writes the heading as Tiptap does, its words trimmed and its end kept
   * as text. Tiptap wrote a heading without words as nothing, which left
   * the blank lines around it, so a text grew shorter on the next save.
   *
   * @param node - The heading.
   * @param helpers - The Markdown writer's helpers.
   * @param context - Where the heading stands among its neighbours.
   * @returns The heading as Markdown.
   */
  renderMarkdown(node, helpers, context) {
    if ((node.content ?? []).length === 0) {
      const level: unknown = node.attrs?.level;
      return '#'.repeat(typeof level === 'number' ? level : 1);
    }
    return withHeadingEndAsText(
      withHeadingWordsTrimmed(defined(this.parent, "the heading's writer")(node, helpers, context)),
    );
  },
});

/**
 * The number a numbered list starts at.
 *
 * @param list - The list's attributes, as the writer hands them to its items.
 * @returns The number, 1 when it has none.
 */
function listStart(list: unknown): number {
  return typeof list === 'object' &&
    list !== null &&
    'start' in list &&
    typeof list.start === 'number' &&
    list.start >= 0
    ? list.start
    : 1;
}

/** The highest number a numbered list may start at: the server reads nine digits. */
const HIGHEST_LIST_START = 999_999_999;

/**
 * The number a numbered list's item is written with: the list's start and
 * the item's place, but never more than nine digits ({@link
 * HIGHEST_LIST_START}), since the server reads an item numbered with ten as
 * words of the item above it. Only the first item's number says where a
 * list starts, so a later item written with a lower one keeps its number.
 *
 * @param context - Where the item stands: in which list, and at which place.
 * @returns The number.
 */
function writtenItemNumber(context: RenderContext): number {
  return Math.min(listStart(context.meta?.parentAttrs) + context.index, HIGHEST_LIST_START);
}

/**
 * How far a list item's content is indented in Markdown: the width of its
 * marker and the space after it (`- `, or the number as it's written
 * ({@link writtenItemNumber}), `10. `), as Tiptap writes it.
 *
 * @param context - Where the item stands: in which list, and at which place.
 * @returns The width.
 */
function itemContentWidth(context: RenderContext): number {
  return context.parentType === 'orderedList' ? `${writtenItemNumber(context)}. `.length : 2;
}

/**
 * Where a list item stands, as Tiptap's writer of the item is to see it:
 * in a numbered list, from a start that numbers the item as it's written
 * ({@link writtenItemNumber}), so the marker and the indentation of the
 * item's later blocks fit the number.
 *
 * @param context - Where the item stands.
 * @returns The same, numbered as it's written.
 */
function numberedAsWritten(context: RenderContext): RenderContext {
  const list: unknown = context.meta?.parentAttrs;
  const start = listStart(list);
  const number = writtenItemNumber(context);
  // A list from 0 is numbered by the item itself, since Tiptap numbers it from 1.
  if (context.parentType !== 'orderedList' || start === 0 || number === start + context.index) {
    return context;
  }
  const attrs = typeof list === 'object' && list !== null ? list : {};
  return {
    ...context,
    meta: { ...context.meta, parentAttrs: { ...attrs, start: number - context.index } },
  };
}

/**
 * A list item's first paragraph as it's written after the item's marker:
 * its later lines (after hard breaks) indented to the item's content, so no
 * reader ends the item at one (marked ended it at any `#`, so `#tag` left
 * the item once the text was read again), and a space or tab at its start as
 * a reference, which would otherwise move where the item's content starts.
 *
 * @param paragraph - The paragraph as written.
 * @param width - How far the item's content is indented.
 * @returns The paragraph, to follow the marker.
 */
function asItemsFirstParagraph(paragraph: string, width: number): string {
  const lines = paragraph.split('\n');
  return lines
    .map((line, index) => {
      if (index > 0) {
        return ' '.repeat(width) + line;
      }
      const first = line.charAt(0);
      return first === ' ' || first === '\t' || first === '\u00a0'
        ? `&#x${first.charCodeAt(0).toString(16)};${line.slice(1)}`
        : line;
    })
    .join('\n');
}

/**
 * Tiptap's writer helpers for a list item's blocks: its first paragraph as
 * it goes after the marker, when the item is written with its lines inside
 * it ({@link asItemsFirstParagraph}), and as nothing when it shows one blank
 * line ({@link isOneBlankLine}: empty, or only spaces, tabs and no-break
 * spaces, a no-break space typed alone among them, which marked takes for
 * an empty line at an item's start), so the item's writer decides what its
 * first line holds (`withItemsFirstLine`, `withTasksFirstLine`); a first
 * paragraph of only line breaks is written as its blank lines, which keep
 * the item's lines. A blank line before a numbered list in
 * it that starts at another number than 1 ({@link startsAtOtherNumber}),
 * which Tiptap would write right under the item's words, and a rule as
 * `***`: Tiptap writes it right under the words before it, where `---` is
 * their heading's underline.
 *
 * @param node - The item.
 * @param helpers - The writer's helpers.
 * @param width - How far the item's content is indented, or `null` to leave its first paragraph.
 * @returns The helpers for the item's blocks.
 */
function itemHelpers(
  node: JSONContent,
  helpers: MarkdownRendererHelpers,
  width: number | null,
): MarkdownRendererHelpers {
  const first = node.content?.[0];
  /**
   * A block of the item as written, as it goes into the item.
   *
   * @param block - The block.
   * @param written - The block as Tiptap wrote it.
   * @returns The block, to go into the item.
   */
  const inItem = (block: JSONContent, written: string) => {
    if (block === first) {
      if (isOneBlankLine(block)) {
        // No words to the server: the item's writer decides what its first line holds.
        return '';
      }
      return width === null ? written : asItemsFirstParagraph(written, width);
    }
    if (block.type === 'horizontalRule') {
      return '***';
    }
    return startsAtOtherNumber(block) ? `\n${written}` : written;
  };
  const { renderChild } = helpers;
  return {
    ...helpers,
    /**
     * Writes nodes as Tiptap does, a single block of the item as it goes into the item.
     *
     * @param nodes - The nodes.
     * @param separator - What goes between them.
     * @returns The nodes as Markdown.
     */
    renderChildren: (nodes, separator) => {
      const written = helpers.renderChildren(nodes, separator);
      const only = Array.isArray(nodes) && nodes.length === 1 ? nodes[0] : undefined;
      return only === undefined ? written : inItem(only, written);
    },
    renderChild:
      renderChild === undefined
        ? undefined
        : /**
           * Writes one of the item's blocks as Tiptap does, as it goes into the item.
           *
           * @param block - The block.
           * @param index - Its place among the item's blocks.
           * @returns The block as Markdown.
           */
          (block, index) => inItem(block, renderChild(block, index)),
  };
}

/**
 * A list item or a task as Tiptap read it, its first paragraph empty when
 * it holds only a no-break space ({@link withNoWordsRead}).
 *
 * @param read - The item as Tiptap read it.
 * @returns The same, without words where it had only the no-break space.
 */
function itemWithNoWordsRead(read: MarkdownParseResult): MarkdownParseResult {
  return Array.isArray(read) || 'mark' in read ? read : withNoWordsRead(read);
}

/**
 * A list item as marked read it, with a task's box (`1. [ ] a`) as the text
 * it was written as: the editor has no tasks in a numbered list, nor among
 * a bullet list's items (marked reads a list of tasks there when Tiptap's
 * reader of task lists doesn't take it, `- [ ]⏎- [x] b`), and the list item
 * would lose the box or hold its words outside a paragraph. The item is
 * written with the box as text (`1. \[ \] a`), which the server shows as
 * the editor does.
 *
 * @param item - The item.
 * @returns The item, its box as text.
 */
function withBoxAsText(item: MarkdownToken): MarkdownToken {
  if (item.task !== true) {
    return item;
  }
  const tokens = item.tokens ?? [];
  const checkbox =
    tokens.find((token) => token.type === 'checkbox') ??
    tokens[0]?.tokens?.find((token) => token.type === 'checkbox');
  const box = checkbox?.raw ?? (item.checked === true ? '[x] ' : '[ ] ');
  const boxText: MarkdownToken = { type: 'text', raw: box, text: box };
  const [first, ...rest] = tokens.filter((token) => token.type !== 'checkbox');
  if (first?.tokens === undefined) {
    // Nothing of words to put the box in front of (code, say): the box is words of its own.
    const words: MarkdownToken = { type: 'text', raw: box, text: box, tokens: [boxText] };
    return {
      ...item,
      task: false,
      tokens: [words, ...(first === undefined ? [] : [first]), ...rest],
    };
  }
  const words = first.tokens.filter((token) => token.type !== 'checkbox');
  return {
    ...item,
    task: false,
    tokens: [{ ...first, text: `${box}${first.text ?? ''}`, tokens: [boxText, ...words] }, ...rest],
  };
}

/**
 * Whether a list or a quote as marked read it ends in words: a line right
 * under it goes on with those words, as CommonMark reads a lazy line. As
 * the editor writes it, so does an empty item (written as a no-break space)
 * or a heading an item starts with, which is its words in the editor
 * (`- #` an empty item).
 *
 * @param block - A block as marked read it.
 * @param written - Whether as the editor writes it, instead of as it was read.
 * @returns Whether a line right under it goes on with it.
 */
function endsTakingLazyLines(block: MarkdownToken, written: boolean): boolean {
  const blocks = block.type === 'list' ? (block.items?.at(-1)?.tokens ?? []) : (block.tokens ?? []);
  const last = blocks.findLast((inner) => inner.type !== 'space' && inner.type !== 'checkbox');
  if (last === undefined) {
    return written && block.type === 'list';
  }
  if (last.type === 'list' || last.type === 'blockquote') {
    return endsTakingLazyLines(last, written);
  }
  return last.type === 'text' || last.type === 'paragraph' || (written && last.type === 'heading');
}

/** A character reference or an escape in words, which bare text in an item shows as written. */
const REFERENCE_OR_ESCAPE = /&#?\w+;|\\/;

/**
 * A list item's blocks as marked read them, its words paragraphs when words
 * follow another block in it (a list, a quote, code) that can't stay as
 * Tiptap keeps them: as the item's bare text, right under that block. Words
 * with formatting, links, line breaks, escapes or references would lose
 * them, or show them as written and grow with every save, and under a list
 * or a quote that ends taking lazy lines ({@link endsTakingLazyLines})
 * they'd go on with its last words (`- -⏎  a b` would be saved as words of
 * the empty item inside). As paragraphs, they're written after a blank line.
 *
 * @param tokens - The item's blocks.
 * @returns The same, words as paragraphs where needed.
 */
function withWordsAfterBlocksApart(tokens: MarkdownToken[]): MarkdownToken[] {
  const blocks = tokens.filter((block) => block.type !== 'space' && block.type !== 'checkbox');
  const apart = blocks.some((block, index) => {
    const above = blocks[index - 1];
    return (
      block.type === 'text' &&
      above !== undefined &&
      ((block.tokens ?? []).some((piece) => piece.type !== 'text') ||
        REFERENCE_OR_ESCAPE.test(block.text ?? '') ||
        ((above.type === 'list' || above.type === 'blockquote') &&
          endsTakingLazyLines(above, true)))
    );
  });
  return apart
    ? tokens.map((block) => (block.type === 'text' ? { ...block, type: 'paragraph' } : block))
    : tokens;
}

/**
 * The spaces and tabs a paragraph's line starts with, as written: CommonMark,
 * and the server, drop them, except in code that runs on from the line above,
 * where they're the code's. marked kept them all, so the editor showed spaces
 * readers didn't see, and saved them (`&#x20;`) for readers to see. Those of
 * the first line are taken off as its words are read ({@link wordsAsRead}),
 * those of the others with the line break before them (the reader's `br`),
 * which code holds as its own. A reference (`&#x20;`) is read later, so it
 * stays.
 */
const LINE_INDENT = /^[ \t]+/;

/**
 * A paragraph's lines as the editor reads them: without the spaces and tabs
 * the first one starts with ({@link LINE_INDENT}) and without last lines of
 * only spaces.
 *
 * @param lines - The lines, as written.
 * @param goesOn - Whether they go on from a line above, which keeps what the first one starts with.
 * @returns The same, as the editor reads them.
 */
function wordsAsRead(lines: string, goesOn: boolean): string {
  const words = goesOn ? lines : lines.replace(LINE_INDENT, '');
  // Read from the end, so a long run of spaces costs its length.
  let end = words.length;
  while (end > 0 && ' \t\n'.includes(words.charAt(end - 1))) {
    end -= 1;
  }
  const lineEnd = words.indexOf('\n', end);
  return lineEnd === -1 ? words : words.slice(0, lineEnd);
}

/** A numbered item's number and the spaces after it, as wide as its other lines are indented. */
const NUMBER = /^ *\d+[.)] */;

/**
 * A list item of only a list on its own line (`- 2. n`), which Tiptap reads
 * as its words when the list is numbered, with those words' later lines
 * without the indentation that puts them in the list ({@link NUMBER}): Tiptap
 * takes the list as written, so code over two lines (``- 2. `n⏎     b` ``)
 * held it. With spaces after it, it stays the list the server reads: Tiptap
 * knows its words by the list ending as the item does.
 *
 * @param item - The item as marked read it.
 * @returns The same, its list's lines unindented.
 */
function withListAsWords(item: MarkdownToken): MarkdownToken {
  const [list, ...others] = item.tokens ?? [];
  const text = item.text ?? '';
  if (list?.type !== 'list' || others.length > 0 || list.raw !== text) {
    return item;
  }
  const written = text.trimEnd();
  if (written !== text) {
    return { ...item, tokens: [{ ...list, raw: written }] };
  }
  const indent = NUMBER.exec(written)?.[0].length ?? 0;
  const words = written.replace(new RegExp(`\\n {${indent}}`, 'g'), '\n');
  return { ...item, text: words, tokens: [{ ...list, raw: words }] };
}

/**
 * A list item, which nests with the square brackets ({@link nestingShortcuts})
 * and is written with its first paragraph's lines inside it
 * ({@link asItemsFirstParagraph}), and with a no-break space as its words
 * when its first line shows nothing and what follows wouldn't stay in it
 * otherwise ({@link withItemsFirstLine}), which it reads back as no words.
 */
const EditorListItem = ListItem.extend({
  /**
   * The item's shortcuts.
   *
   * @returns Its own without Tab, and the two for nesting.
   */
  addKeyboardShortcuts() {
    return nestingShortcuts(this.editor, this.name, this.parent?.() ?? {});
  },
  /**
   * Reads the item as Tiptap does, without the empty line marked hands over
   * first when the item's words start on the line after its marker
   * (`1.⏎   a`): Tiptap read that as an empty paragraph, and the words after
   * it as raw text, without their formatting or references, which each save
   * then escaped again. Words of only a no-break space are no words
   * ({@link withNoWordsRead}), a task's box in a bullet list is its text
   * ({@link withBoxAsText}), and words after another block in it are
   * paragraphs where they'd change ({@link withWordsAfterBlocksApart}). An
   * item of only a numbered list is its words ({@link withListAsWords}).
   *
   * @param token - The item as marked read it.
   * @param helpers - The Markdown reader's helpers.
   * @returns The item.
   */
  parseMarkdown(token, helpers) {
    const item = withBoxAsText(token);
    const tokens = item.tokens ?? [];
    let first = 0;
    while (tokens[first]?.type === 'space') {
      first += 1;
    }
    const read = withListAsWords({
      ...item,
      tokens: withWordsAfterBlocksApart(tokens.slice(first)),
    });
    return itemWithNoWordsRead(defined(this.parent, "the list item's reader")(read, helpers));
  },
  /**
   * Writes the item as Tiptap does, its first paragraph's lines inside it,
   * its number within nine digits ({@link writtenItemNumber}), with the
   * other marker where its list follows another ({@link withListsApart}),
   * and its first line decided by what it shows ({@link withItemsFirstLine}).
   *
   * @param node - The item.
   * @param helpers - The Markdown writer's helpers.
   * @param context - Where the item stands in its list.
   * @returns The item as Markdown.
   */
  renderMarkdown(node, helpers, context) {
    const list: unknown = context.meta?.parentAttrs;
    let written = defined(this.parent, "the list item's writer")(
      node,
      itemHelpers(node, helpers, itemContentWidth(context)),
      numberedAsWritten(context),
    );
    if (context.parentType === 'orderedList' && listStart(list) === 0) {
      // Tiptap numbers a list that starts at 0 from 1.
      written = written.replace(/^\d+/, String(context.index));
    }
    written = withItemsFirstLine(written, node, context.level > 1);
    return isListApart(list) ? withOtherMarker(written) : written;
  },
});

/** A number that starts a numbered list as it's typed: one to nine digits, as the server reads it. */
const NUMBERED_LIST_START = /^(\d{1,9})\.\s$/;

/**
 * A numbered list, read and written as the server reads it: by marked's
 * own list rule, never Tiptap's, which took a number of any length, a
 * letter or a Roman numeral (`a. Introduction`) for a list the server shows
 * as text; always with numbers, as the server shows every list (a lettered
 * list pasted from a document is numbered); its typed shortcut only with a
 * number the server reads; and plain text pasted into it read as Markdown,
 * like any other (`MarkdownPaste`), not by Tiptap's own list paste.
 */
const EditorOrderedList = OrderedList.extend({
  markdownTokenizer: {
    name: 'orderedList',
    level: 'block',
    /**
     * Where the list may start in a run of text: never here.
     *
     * @returns No place.
     */
    start: () => -1,
    /**
     * Reads a numbered list: never here, so marked's own list rule does.
     *
     * @returns Nothing.
     */
    tokenize: () => undefined,
  },
  /**
   * Makes the list from what marked read: its items read as a bullet list's
   * are, by the list item, so their line breaks stay (Tiptap's own reading
   * took a tight item's words as plain text), a task's box in one as its
   * text ({@link withBoxAsText}), and from the number it starts at, 0 too.
   *
   * @param token - What marked read.
   * @param helpers - The Markdown reader's helpers.
   * @returns The list, or nothing for a bullet list.
   */
  parseMarkdown: (token, helpers) => {
    if (token.type !== 'list' || token.ordered !== true) {
      return [];
    }
    const { start } = token;
    const first = typeof start === 'number' && start >= 0 ? start : 1;
    const content = helpers.parseChildren((token.items ?? []).map(withBoxAsText));
    return first === 1
      ? { type: 'orderedList', content }
      : { type: 'orderedList', attrs: { start: first }, content };
  },
  /**
   * What the list remembers.
   *
   * @returns The number it starts at, within what the server reads; no letters or numerals.
   */
  addAttributes() {
    return {
      start: {
        default: 1,
        /**
         * The number a pasted list starts at.
         *
         * @param element - The list's element.
         * @returns The number, from 0 to the highest the server reads, or 1.
         */
        parseHTML: (element: HTMLElement) => {
          const start = Number.parseInt(element.getAttribute('start') ?? '', 10);
          return Number.isInteger(start) && start >= 0 ? Math.min(start, HIGHEST_LIST_START) : 1;
        },
      },
    };
  },
  /**
   * The list's typed shortcut.
   *
   * @returns Tiptap's, for a number of one to nine digits.
   */
  addInputRules() {
    return (this.parent?.() ?? []).map(
      (rule) => new InputRule({ find: NUMBERED_LIST_START, handler: rule.handler }),
    );
  },
  /**
   * The list's plugins: none, so plain text pasted into the editor is read as Markdown.
   *
   * @returns No plugins.
   */
  addProseMirrorPlugins() {
    return [];
  },
});

/** A line break written out at a line's end: two spaces or more, or a backslash. */
const WRITTEN_LINE_BREAK = /(?: {2}|\\)$/;

/**
 * A task that Tiptap took out of a list marked read (`- c⏎- [x] b`), with
 * the lines under its first that show nothing (no-break spaces) as more of
 * its words, as the server reads them: Tiptap reads every line under a
 * task's first as blocks of their own, so they were a blank paragraph,
 * which the editor keeps as written, and a task saved with blank lines
 * after a bullet item (`- [ ] &nbsp;  ⏎  &nbsp;`) gained a paragraph at the
 * next save. Only after a line break written out, as the editor writes one
 * ({@link WRITTEN_LINE_BREAK}): Tiptap doesn't say whether a blank line came
 * between, which makes them a paragraph. Tiptap's own reader of tasks
 * ({@link readTaskList}), which notes the box as written, reads them so already.
 *
 * @param token - The task as Tiptap read it.
 * @param helpers - The Markdown reader's helpers.
 * @returns The same, those lines in its words.
 */
function withBlankLinesInWords(token: MarkdownToken, helpers: MarkdownParseHelpers): MarkdownToken {
  const nested: MarkdownToken[] = Array.isArray(token.nestedTokens) ? token.nestedTokens : [];
  const [first, ...rest] = nested;
  const words: unknown = token.mainContent;
  if (
    typeof token.box === 'string' ||
    typeof words !== 'string' ||
    !WRITTEN_LINE_BREAK.test(words) ||
    first?.type !== 'paragraph' ||
    helpers.tokenizeInline === undefined ||
    !isBlank(helpers.parseInline(first.tokens ?? []))
  ) {
    return token;
  }
  const text = `${words}\n${first.text ?? ''}`;
  return {
    ...token,
    mainContent: text,
    text,
    tokens: helpers.tokenizeInline(text),
    nestedTokens: rest,
  };
}

/**
 * A thing to do, with a checkbox. It nests like a list item, and is written
 * with the other marker in a list right after another ({@link withListsApart}).
 * A task without words is written with a no-break space as its words, which
 * it reads back as no words: the server takes a box with nothing after it
 * (`- [x] `) for the text "[x]".
 */
const EditorTaskItem = TaskItem.extend({
  /**
   * The task's shortcuts.
   *
   * @returns Its own without Tab, and the two for nesting.
   */
  addKeyboardShortcuts() {
    return nestingShortcuts(this.editor, this.name, this.parent?.() ?? {});
  },
  /**
   * Reads the task as Tiptap does, words of only a no-break space as no
   * words ({@link withNoWordsRead}), and blank lines under the words of a
   * task taken out of a list marked read as more of them
   * ({@link withBlankLinesInWords}).
   *
   * @param token - The task as Tiptap's reader of task lists read it.
   * @param helpers - The Markdown reader's helpers.
   * @returns The task.
   */
  parseMarkdown(token, helpers) {
    return itemWithNoWordsRead(
      defined(this.parent, "the task's reader")(withBlankLinesInWords(token, helpers), helpers),
    );
  },
  /**
   * Writes the task as Tiptap does, with the other marker where its list
   * follows another, and with a no-break space as its words when its first
   * line shows nothing after the box ({@link withTasksFirstLine}).
   *
   * @param node - The task.
   * @param helpers - The Markdown writer's helpers.
   * @param context - Where the task stands in its list.
   * @returns The task as Markdown.
   */
  renderMarkdown(node, helpers, context) {
    // Tiptap writes a task's own lines inside it already.
    let written = defined(this.parent, "the task's writer")(
      node,
      itemHelpers(node, helpers, null),
      context,
    );
    written = withTasksFirstLine(written);
    return isListApart(context.meta?.parentAttrs) ? withOtherMarker(written) : written;
  },
});

/**
 * A task's line as the server reads one: its marker, the box, and then a
 * space or a tab and its words, or the line's end (its words may follow on
 * the next line); a no-break space or anything else right after the box
 * makes it text. Tiptap's own took any whitespace after the box, and not the
 * line's end.
 */
const TASK_LINE = /^(\s*)([-+*])\s+\[([ xX])\](?:[ \t]+(.*))?$/;

/** Where a list of tasks starts, by {@link TASK_LINE}. */
const TASK_LIST_START = /^\s*[-+*]\s+\[[ xX]\](?:[ \t]|\n|$)/;

/** A task's words that the server takes for none: only spaces, tabs and line ends. */
const NO_WORDS_AFTER_THE_BOX = /^[ \t\n]*$/;

/** The rest of a task's line when its words start on the next one. */
const EMPTY_BOX_LINE = /^[ \t]*\n/;

/** What a task's line holds ({@link TASK_LINE}). */
interface TaskLine {
  /** Its words, with the lines that go on from them (without the spaces they start with). */
  mainContent: string;
  /** The lines that go on from its words, without the task's own indentation. */
  later: string[];
  /** How far its marker is indented. */
  indentLevel: number;
  /** Whether its box is ticked. */
  checked: boolean;
  /** Its box as written, `[ ]`, `[x]` or `[X]`. */
  box: string;
  /** Its marker, `-`, `*` or `+`. */
  marker: string;
}

/**
 * Reads a list of tasks as Tiptap's own reader does (`parseIndentedBlocks`,
 * nested lists of tasks too), by the server's line of a task
 * ({@link TASK_LINE}), noting each task's box as written and whether it has
 * words the server counts ({@link NO_WORDS_AFTER_THE_BOX}): a box with
 * nothing after it is text to the server.
 *
 * @param src - The text from here on.
 * @param lexer - The Markdown reader, for the tasks' words and what's nested in them.
 * @returns The list, or nothing where none starts.
 */
function readTaskList(src: string, lexer: MarkdownLexerConfiguration): MarkdownToken | undefined {
  let later: string[] = [];
  const noting: MarkdownLexerConfiguration = {
    ...lexer,
    /**
     * Whether a line goes on from a task's words, as the reader knows it,
     * noting the line for its task.
     *
     * @param line - The line, without the task's own indentation.
     * @returns Whether it does.
     */
    isParagraphContinuation: (line) => {
      const goesOn = defined(lexer.isParagraphContinuation, 'the rule for later lines')(line);
      if (goesOn) {
        later.push(line);
      }
      return goesOn;
    },
  };
  const reading: BlockParserConfig = {
    itemPattern: TASK_LINE,
    /**
     * What a task's line holds.
     *
     * @param match - The line, matched by {@link TASK_LINE}.
     * @returns Its indentation, words, box as written and whether it's ticked.
     */
    extractItemData: (match): TaskLine => {
      const mark = match[3] ?? ' ';
      later = [];
      return {
        indentLevel: match[1]?.length ?? 0,
        mainContent: match[4] ?? '',
        later,
        checked: mark !== ' ',
        box: `[${mark}]`,
        marker: match[2] ?? '-',
      };
    },
    /**
     * A task as Tiptap's reader of a task makes it, with its box as written
     * and whether it has no words. Words that start on the line after the
     * box start there, as on the server, without a line break before them.
     * Its later lines are read with the spaces they start with, which Tiptap
     * takes off: code that runs on over them keeps them ({@link LINE_INDENT}).
     *
     * @param data - What its line holds, its words with the lines that go on from it.
     * @param nestedTokens - What's nested in it.
     * @returns The task.
     */
    createToken: (data: TaskLine, nestedTokens) => {
      const [line = ''] = data.mainContent.split('\n', 1);
      const lines = [line, ...data.later].join('\n');
      const words = wordsAsRead(lines.replace(EMPTY_BOX_LINE, ''), false);
      return {
        type: 'taskItem',
        raw: '',
        mainContent: words,
        indentLevel: data.indentLevel,
        checked: data.checked,
        box: data.box,
        marker: data.marker,
        noWords: NO_WORDS_AFTER_THE_BOX.test(words),
        text: words,
        tokens: lexer.inlineTokens(words),
        // As paragraphs: Tiptap reads other words as bare text, without their formatting or references.
        nestedTokens: nestedTokens?.map((block) =>
          block.type === 'text' ? { ...block, type: 'paragraph' } : block,
        ),
      };
    },
    /**
     * Reads what's nested in a task: a list of tasks first, as Tiptap does.
     *
     * @param content - The nested lines, their indentation taken off.
     * @returns What they are.
     */
    customNestedParser: (content) => {
      const nested = parseIndentedBlocks(content, reading, noting);
      if (nested === undefined) {
        return lexer.blockTokens(content);
      }
      const list: MarkdownToken = {
        type: 'taskList',
        raw: nested.raw,
        items: nested.items,
        marker: nested.items[0]?.marker,
      };
      const rest = content.slice(nested.raw.length);
      return rest.trim() ? [list, ...lexer.blockTokens(rest)] : [list];
    },
  };
  const read = parseIndentedBlocks(src, reading, noting);
  return read === undefined
    ? undefined
    : { type: 'taskList', raw: read.raw, items: read.items, marker: read.items[0]?.marker };
}

/**
 * A list of things to do, read by the server's rule for a task: a box
 * with no words after it (`- [x] `) is the text "[x]" to the server, so
 * such an item is a bullet list's item whose words are the box as written,
 * which the editor writes with the box as text (`- \[x\]`). The editor
 * can't mix kinds of item, so a list with such items among its tasks is
 * several lists, one for each run of a kind; they're written one after the
 * other, as one list on the server, where the tasks keep their boxes.
 */
const EditorTaskList = TaskList.extend({
  markdownTokenizer: {
    name: 'taskList',
    level: 'block',
    /**
     * Where a list of tasks may start in a run of text.
     *
     * @param src - The text.
     * @returns Here, or nowhere.
     */
    start: (src) => (TASK_LIST_START.test(src) ? 0 : -1),
    /**
     * Reads a list of tasks ({@link readTaskList}) where one starts: it's
     * asked at every block, and Tiptap's reader splits all the text left
     * into lines, so a text of many blocks took seconds.
     *
     * @param src - The text from here on.
     * @param _tokens - What was read before.
     * @param lexer - The Markdown reader.
     * @returns The list, or nothing where none starts.
     */
    tokenize: (src, _tokens, lexer) =>
      TASK_LIST_START.test(src) ? readTaskList(src, lexer) : undefined,
  },
  /**
   * Makes the list, or lists, from what was read: tasks, and a box without
   * words as a bullet list's item that holds the box as text, each run of a
   * kind a list of its own. Tasks that Tiptap took out of a list marked read
   * (`- c⏎- [x] b`) have no note of their words, which are then looked at
   * here. Each list notes the list it came from ({@link ListSource}), so a
   * bullet list of boxes is joined again with the bullet items around it in
   * the same list ({@link withBoxListsJoined}).
   *
   * @param token - The list as read.
   * @param helpers - The Markdown reader's helpers.
   * @returns The list, or the lists one after the other.
   */
  parseMarkdown(token, helpers) {
    const lists: (JSONContent & ListSource)[] = [];
    (token.items ?? []).forEach((item) => {
      const words = typeof item.mainContent === 'string' ? item.mainContent : '';
      const asText =
        typeof item.noWords === 'boolean' ? item.noWords : NO_WORDS_AFTER_THE_BOX.test(words);
      let box = item.checked === true ? '[x]' : '[ ]';
      if (typeof item.box === 'string') {
        box = item.box;
      }
      const block: JSONContent[] = asText
        ? [
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: box }] },
                ...(item.nestedTokens === undefined
                  ? []
                  : helpers.parseChildren(item.nestedTokens)),
              ],
            },
          ]
        : helpers.parseChildren([item]);
      const type = asText ? 'bulletList' : 'taskList';
      const last = lists.at(-1);
      if (last?.type === type) {
        last.content = [...(last.content ?? []), ...block];
      } else {
        lists.push({ type, content: block, listSource: token.raw });
      }
    });
    const last = lists.at(-1);
    // A list of tasks read here ends where a bullet item may go on with the same list.
    if (last?.type === 'bulletList' && typeof token.marker === 'string') {
      last.joinsNextWith = token.marker;
    }
    return lists.length === 1 ? (lists[0] ?? []) : lists;
  },
});

/**
 * A bullet list, which notes the list it was read from ({@link ListSource}):
 * Tiptap splits a list that mixes tasks and bullets into lists of each kind,
 * and the bullet lists among them are joined again where a box with no
 * words, a bullet item, was split off with the tasks ({@link withBoxListsJoined}).
 */
const EditorBulletList = BulletList.extend({
  /**
   * Reads the list as Tiptap does, noting where it came from.
   *
   * @param token - The list as marked read it, or Tiptap's run of its bullet items.
   * @param helpers - The Markdown reader's helpers.
   * @returns The list.
   */
  parseMarkdown(token, helpers) {
    const read = defined(this.parent, "the bullet list's reader")(token, helpers);
    if (Array.isArray(read) || 'mark' in read) {
      return read;
    }
    const noted: JSONContent & ListSource = {
      ...read,
      listSource: token.raw,
      listMarker: token.raw?.trimStart().charAt(0),
    };
    return noted;
  },
});

/** What Backspace and Delete do at the edges of a list item, without its Tab. */
const EditorListKeymap = ListKeymap.extend({
  /**
   * The keymap's shortcuts.
   *
   * @returns Its own, without Tab.
   */
  addKeyboardShortcuts() {
    return withoutTab(this.parent?.() ?? {});
  },
});

/** A line of a table's delimiter row, as Tiptap's reader of a table finds one. */
const TABLE_DELIMITER_LINE = /^[ \t|:]*-[ \t|:-]*$/;

/**
 * Where a text's first line ends when its second is a table's delimiter
 * row, as Tiptap's reader of a table finds one, from those two lines only.
 *
 * @param src - The text.
 * @returns Where its first line ends, or -1 when the second is no delimiter row.
 */
function delimiterRowSecond(src: string): number {
  const firstEnd = src.indexOf('\n');
  if (firstEnd < 0) {
    return -1;
  }
  const secondEnd = src.indexOf('\n', firstEnd + 1);
  const delimiter = src.slice(firstEnd + 1, secondEnd < 0 ? src.length : secondEnd);
  return TABLE_DELIMITER_LINE.test(delimiter) && delimiter.includes('|') ? firstEnd : -1;
}

/**
 * Where a table may start in a run of text, as Tiptap's reader of a table
 * finds one (here, when the first line has a pipe and the second is a
 * delimiter row, {@link delimiterRowSecond}), from those two lines only:
 * Tiptap's split all the text left into lines at every block, so a text of
 * many blocks took seconds.
 *
 * @param src - The text.
 * @returns Here, or nowhere.
 */
function tableStart(src: string): number {
  const firstEnd = delimiterRowSecond(src);
  return firstEnd >= 0 && src.slice(0, firstEnd).includes('|') ? 0 : -1;
}

/** Tiptap's own reader of a table in Markdown. */
const tiptapTableTokenizer = Table.config.markdownTokenizer;

/** A table. The arrow keys move between its cells; Tab leaves the editor. */
const EditorTable = Table.extend({
  /**
   * Tiptap's reader of a table, finding where one starts in time with its
   * lines ({@link tableStart}), and reading one only where its second line
   * is a delimiter row ({@link delimiterRowSecond}), which Tiptap's needs
   * too: it looked for a blank line in all the text left first, at every
   * block, so a list item's many lines (read one by one) took seconds.
   */
  markdownTokenizer:
    tiptapTableTokenizer === undefined
      ? undefined
      : {
          ...tiptapTableTokenizer,
          start: tableStart,
          /**
           * Reads a table as Tiptap does, where its delimiter row is.
           *
           * @param src - The text left to read.
           * @param tokens - The blocks read before it.
           * @param helper - The Markdown reader's helpers.
           * @returns The table, or nothing where none starts.
           */
          tokenize: (src, tokens, helper) =>
            delimiterRowSecond(src) < 0
              ? undefined
              : tiptapTableTokenizer.tokenize(src, tokens, helper),
        },
  /**
   * The table's shortcuts.
   *
   * @returns The table's own, without Tab.
   */
  addKeyboardShortcuts() {
    return withoutTab(this.parent?.() ?? {});
  },
  /**
   * Writes the table as Tiptap does, its cells' spaces as the editor shows them.
   *
   * @param node - The table.
   * @param helpers - The Markdown writer's helpers.
   * @returns The table as Markdown.
   */
  renderMarkdown: (node, helpers) => writtenTable(node, helpers),
});

/**
 * Whether the selection is inside one of some kinds of block.
 *
 * @param state - The editor's state.
 * @param names - The kinds of block.
 * @returns Whether either end of the selection is inside one.
 */
function selectionInside(state: EditorState, names: ReadonlySet<string>): boolean {
  const { $from, $to } = state.selection;
  return [$from, $to].some(($position) => {
    for (let { depth } = $position; depth > 0; depth -= 1) {
      if (names.has($position.node(depth).type.name)) {
        return true;
      }
    }
    return false;
  });
}

/**
 * Whether a table's cell holds anything but one paragraph, which Markdown
 * can't write on its line.
 *
 * @param block - The heading or cell.
 * @returns Whether it's a cell that does.
 */
function holdsBlocks(block: ProseMirrorNode): boolean {
  const only = block.firstChild;
  return (
    TABLE_CELLS.has(block.type.name) &&
    (block.childCount !== 1 || only === null || only.type.name !== 'paragraph')
  );
}

/**
 * Where the table's cell is that a place in the document is in.
 *
 * @param $position - The place, resolved.
 * @returns Where the innermost cell around it starts, or nothing outside a cell.
 */
function cellAround($position: ResolvedPos): number | null {
  for (let { depth } = $position; depth > 0; depth -= 1) {
    if (TABLE_CELLS.has($position.node(depth).type.name)) {
      return $position.before(depth);
    }
  }
  return null;
}

/**
 * Whether a change may have changed a table's grid: whether it reaches
 * past one cell's content (typing in a cell can't).
 *
 * @param doc - The document after the change.
 * @param from - Where the change starts.
 * @param to - Where it ends.
 * @returns Whether it does.
 */
function reachesPastACell(doc: ProseMirrorNode, from: number, to: number): boolean {
  const cell = cellAround(doc.resolve(from));
  return cell === null || cell !== cellAround(doc.resolve(to));
}

/**
 * Whether a heading or a cell holds a line break: a hard break, or a line's
 * end in a text (a block of code pasted into a sentence leaves them).
 *
 * @param block - The heading or cell.
 * @returns Whether it does.
 */
function holdsLineBreaks(block: ProseMirrorNode): boolean {
  let found = false;
  block.descendants((node) => {
    found ||= node.type.name === 'hardBreak' || (node.isText && node.text?.includes('\n') === true);
    return !found;
  });
  return found;
}

/**
 * Replaces a block's content with another's in one step, over only the part
 * where the two differ: what comes before and after it keeps its places.
 *
 * @param tr - The step being made.
 * @param position - Where the block starts in the step's document.
 * @param block - The block as it is.
 * @param replacement - The block as it's to be.
 */
function replaceChanged(
  tr: Transaction,
  position: number,
  block: ProseMirrorNode,
  replacement: ProseMirrorNode,
) {
  const start = block.content.findDiffStart(replacement.content);
  const ends = block.content.findDiffEnd(replacement.content);
  if (start === null || ends === null) {
    return;
  }
  // Where the two ends overlap (a repeated character), the change reaches back to its start.
  const overlap = Math.max(0, start - Math.min(ends.a, ends.b));
  tr.replace(
    position + 1 + start,
    position + 1 + ends.a + overlap,
    replacement.slice(start, ends.b + overlap),
  );
}

/**
 * Where a place inside a table's cell falls once its blocks are joined into
 * one paragraph ({@link onOneLine}): how far into that paragraph. Each line
 * keeps its length (a hard break or a line of code's end is a space), and a
 * space joins it to the line before; an empty line is left out.
 *
 * @param cell - The cell.
 * @param position - Where the cell starts in the document.
 * @param place - The place inside it.
 * @returns How far into the joined paragraph it falls.
 */
function placeOnOneLine(cell: ProseMirrorNode, position: number, place: number): number {
  let offset = 0;
  let lines = 0;
  let found: number | null = null;
  cell.descendants((node, at) => {
    if (found !== null || !node.isTextblock) {
      return found === null;
    }
    const start = position + 2 + at;
    const { size } = node.content;
    if (size > 0 && lines > 0) {
      offset += 1;
    }
    if (place >= start && place <= start + size) {
      found = offset + place - start;
    }
    if (size > 0) {
      offset += size;
      lines += 1;
    }
    return false;
  });
  return found ?? offset;
}

/** What Tiptap keeps of a block's shortcut (an input rule) that just acted, to undo it. */
interface ShortcutUsed {
  /** The shortcut's steps, and the documents they were taken on. */
  transform: Transform;
  /** Where the typed text that set it off starts. */
  from: number;
  /** Where the text it replaced ends. */
  to: number;
  /** The typed text, which the shortcut kept out of the document. */
  text: string;
}

/**
 * Whether what Tiptap keeps of an input rule is what's needed to undo it.
 *
 * @param kept - What it keeps.
 * @returns Whether it holds the rule's steps, its place and its text.
 */
function isShortcutUsed(kept: unknown): kept is ShortcutUsed {
  return (
    typeof kept === 'object' &&
    kept !== null &&
    'transform' in kept &&
    kept.transform instanceof Transform &&
    'from' in kept &&
    typeof kept.from === 'number' &&
    'to' in kept &&
    typeof kept.to === 'number' &&
    'text' in kept &&
    typeof kept.text === 'string'
  );
}

/**
 * The block's shortcut that acted in a table's cell in the last change, as
 * Tiptap keeps it: typed (`- `, `1. `, `> `, `# `, `[ ] `, three backticks,
 * `---`), at the end of a word put in by a keyboard that composes, or with
 * Enter. Only when the cell held one paragraph before it (so the shortcut
 * made its blocks) and nothing changed the document after it, so its steps
 * can still be undone.
 *
 * @param transactions - The changes just made.
 * @param state - The editor's state after them.
 * @returns The shortcut, or nothing when none acted in a cell.
 */
function shortcutInCell(
  transactions: readonly Transaction[],
  state: EditorState,
): ShortcutUsed | null {
  const rules = state.plugins.filter((plugin) => plugin.spec.isInputRules === true);
  const last = transactions.findLastIndex((transaction) => transaction.docChanged);
  const transaction = transactions[last];
  if (transaction === undefined) {
    return null;
  }
  const kept: unknown = rules
    .map((rule): unknown => transaction.getMeta(rule))
    .find((meta) => meta !== undefined);
  if (!isShortcutUsed(kept)) {
    return null;
  }
  const before = kept.transform.docs[0];
  if (before === undefined || kept.from > before.content.size) {
    return null;
  }
  const $from = before.resolve(kept.from);
  for (let { depth } = $from; depth > 0; depth -= 1) {
    const cell = $from.node(depth);
    if (TABLE_CELLS.has(cell.type.name)) {
      // Only a shortcut that made the cell's blocks: it held one paragraph before.
      return holdsBlocks(cell) ? null : kept;
    }
  }
  return null;
}

/**
 * An editor plugin that keeps headings and table cells on one line, as
 * Markdown writes them ({@link onOneLine}), and tables the grid it writes,
 * in the same step as each change:
 *
 * - A block's shortcut that acts in a cell (`- ` typed at its start, say)
 *   is undone as Backspace undoes it, so the typed text stays text: a cell
 *   can't hold a list, a quote, a heading, code or a rule.
 * - A line break that came into a heading or a cell (pasted or dropped) is
 *   swapped for a space where it is.
 * - A cell's paragraphs are joined into one, with a space between them, in
 *   place; a cell with a list or code in it is put on one line as a whole,
 *   the cursor back at its place on the line.
 * - A table whose grid changed (pasted from a document or a page, say) is
 *   made the grid Markdown writes ({@link asMarkdownGrid}): no cell spans,
 *   every row is as long, the first row is the header and the others hold
 *   plain cells.
 *
 * The cursor keeps its place in the words. Only the blocks around what
 * changed are looked at.
 *
 * @returns The plugin.
 */
function oneLineBlocks(): Plugin {
  return new Plugin({
    key: new PluginKey('oneLineBlocks'),
    /**
     * Puts the headings and cells that changed on one line, and makes the
     * tables whose grid may have changed the grid Markdown writes.
     *
     * @param transactions - The changes just made.
     * @param before - The editor's state before them.
     * @param state - Its state after them.
     * @returns The step that does, or nothing when they are on one line and tables are grids.
     */
    appendTransaction: (transactions, before, state) => {
      if (!transactions.some((transaction) => transaction.docChanged)) {
        return null;
      }
      const blocks = new Map<number, ProseMirrorNode>();
      const tables = new Set<number>();
      const transform = combineTransactionSteps(before.doc, [...transactions]);
      getChangedRanges(transform).forEach(({ newRange }) => {
        state.doc.nodesBetween(newRange.from, newRange.to, (node, position) => {
          if (
            node.type.name === 'table' &&
            reachesPastACell(state.doc, newRange.from, newRange.to)
          ) {
            tables.add(position);
          }
          if (!ONE_LINE_BLOCKS.has(node.type.name)) {
            return true;
          }
          if (holdsBlocks(node) || holdsLineBreaks(node)) {
            blocks.set(position, node);
          }
          return false;
        });
      });
      if (blocks.size === 0 && tables.size === 0) {
        return null;
      }
      const { tr } = state;
      const shortcut = shortcutInCell(transactions, state);
      if (shortcut !== null && [...blocks.values()].some(holdsBlocks)) {
        // As Tiptap's own undoInputRule does it, so the typed text goes in as text.
        const { steps, docs } = shortcut.transform;
        for (let index = steps.length - 1; index >= 0; index -= 1) {
          const step = steps[index];
          const doc = docs[index];
          if (step !== undefined && doc !== undefined) {
            tr.step(step.invert(doc));
          }
        }
        if (shortcut.text !== '') {
          const marks = tr.doc.resolve(shortcut.from).marks();
          tr.replaceWith(shortcut.from, shortcut.to, state.schema.text(shortcut.text, marks));
        }
        return tr;
      }
      const { selection } = state;
      // Where the selection's ends go once a block is on one line, and the step after which that
      // place holds.
      const placed: { anchor?: [number, number]; head?: [number, number] } = {};
      // From the last to the first, so the blocks before keep their places. One step per block,
      // whatever it holds (a step per line break or paragraph copied the block each time), over
      // only the part that changes, where the undo history puts the cursor back on a redo.
      [...blocks.entries()]
        .sort(([first], [second]) => second - first)
        .forEach(([position, block]) => {
          const end = position + block.nodeSize;
          const oneLine = state.schema.nodeFromJSON(onOneLine(block.toJSON()));
          replaceChanged(tr, position, block, oneLine);
          // A heading's or a paragraph's line breaks become spaces of the same size, so every
          // place in it stays; a cell's blocks join into one line, each place found on it.
          const joined = holdsBlocks(block);
          const paragraphSize = oneLine.firstChild?.content.size ?? 0;
          (['anchor', 'head'] as const).forEach((side) => {
            const at = selection[side];
            if (selection instanceof TextSelection && at > position && at < end) {
              const offset = Math.min(placeOnOneLine(block, position, at), paragraphSize);
              placed[side] = [joined ? position + 2 + offset : at, tr.steps.length];
            }
          });
        });
      if (placed.anchor !== undefined || placed.head !== undefined) {
        /**
         * Where one end of the selection goes: its place on a cell's line,
         * carried past the steps after it, or wherever the steps take it.
         *
         * @param side - The end.
         * @returns Its place in the changed document.
         */
        const placeOf = (side: 'anchor' | 'head') => {
          const found = placed[side];
          return found === undefined
            ? tr.mapping.map(selection[side])
            : tr.mapping.slice(found[1]).map(found[0]);
        };
        tr.setSelection(TextSelection.create(tr.doc, placeOf('anchor'), placeOf('head')));
      }
      // From the last to the first, so each leaves the places of the tables before it; the
      // selection follows the steps.
      [...tables]
        .sort((first, second) => second - first)
        .forEach((position) => {
          asMarkdownGrid(tr, tr.mapping.map(position));
        });
      return tr.docChanged ? tr : null;
    },
  });
}

/** A part of a line as the Markdown reader hands it over: its text, and the parts inside it. */
interface InlineToken {
  /** The part's own text, with what was escaped as the character it stands for. */
  text?: string;
  /** The parts inside it, when it has any (emphasis, say). */
  tokens?: InlineToken[];
}

/**
 * The text of a link as it reads, without the formatting inside it, its
 * character references read as Tiptap reads a text's words (which the
 * reader hands it as numbers: `characterReference`).
 *
 * @param tokens - The link's parts.
 * @returns Their text.
 */
function plainText(tokens: readonly InlineToken[]): string {
  return tokens
    .map((token) => (token.tokens ? plainText(token.tokens) : decodeHtmlEntities(token.text ?? '')))
    .join('');
}

/** What a link in a text that's written may go to. */
interface WrittenLinkOptions extends LinkOptions {
  /**
   * Whether an address may be a link here.
   *
   * @param address - The address.
   * @returns Whether it may.
   */
  mayLink: (address: string) => boolean;
}

/**
 * An editor plugin that keeps every link in the text to a whole `http` or
 * `https` address ({@link linkTarget}): after each change, a link to any
 * other address is taken out again, in the same step, so it's never shown or
 * written. Every way in checks the address itself (Markdown read, HTML
 * pasted, a link set, an address typed or pasted, found by the server's
 * rules); this holds if one ever doesn't.
 *
 * Only the address is checked here, not whether the text's readers may
 * follow it (a page for the staff): a link that's already written stays
 * when they change, as the editor promises (`editorExtensions`).
 *
 * @param link - The link's mark.
 * @returns The plugin.
 */
function wholeLinksOnly(link: MarkType): Plugin {
  return new Plugin({
    key: new PluginKey('wholeLinksOnly'),
    /**
     * Takes out the links to anything but a whole address.
     *
     * @param transactions - The changes just made.
     * @param _before - The editor's state before them.
     * @param state - Its state after them.
     * @returns The step that takes them out, or nothing when there are none.
     */
    appendTransaction: (transactions, _before, state) => {
      if (!transactions.some((transaction) => transaction.docChanged)) {
        return null;
      }
      const { tr } = state;
      state.doc.descendants((node, position) => {
        node.marks.forEach((mark) => {
          const { href } = mark.attrs;
          const address = typeof href === 'string' ? href : '';
          if (
            mark.type === link &&
            !linksBothWays(address, (reading) => linkTarget(reading) !== null)
          ) {
            tr.removeMark(position, position + node.nodeSize, mark);
          }
        });
      });
      // The autolinker would otherwise look at the text again and link the same address.
      return tr.docChanged ? tr.setMeta('preventAutolink', true) : null;
    },
  });
}

/** Whitespace, which ends a word as it's typed. */
const TYPED_WHITESPACE = /\s/;

/**
 * An editor plugin that links an address as it's typed, by the server's
 * rules ({@link serverAddresses}), in place of Tiptap's autolinker, which
 * finds addresses with linkify: that knows only public top-level domains, so
 * `www.intranet` or `www.adiutor.test` wasn't linked until the text was sent,
 * and took `www.intranet/@adiutor.dev` for an email address. Like Tiptap's,
 * it acts when the typed text ends in whitespace (or a paragraph is split),
 * and looks only at the last word before it, never inside code or a link.
 *
 * @param link - The link's mark.
 * @param mayLinkAsWritten - Whether an address written out may link here (`shouldAutoLink`).
 * @returns The plugin.
 */
function typedAddresses(link: MarkType, mayLinkAsWritten: (written: string) => boolean): Plugin {
  return new Plugin({
    key: new PluginKey('typedAddresses'),
    /**
     * Links the addresses in the word just typed.
     *
     * @param transactions - The changes just made.
     * @param before - The editor's state before them.
     * @param state - Its state after them.
     * @returns The step that links them, or nothing when there are none.
     */
    appendTransaction: (transactions, before, state) => {
      const changed = transactions.some((transaction) => transaction.docChanged);
      const prevented = transactions.some((transaction) => transaction.getMeta('preventAutolink'));
      if (!changed || prevented || before.doc.eq(state.doc)) {
        return null;
      }
      const { tr } = state;
      const transform = combineTransactionSteps(before.doc, [...transactions]);
      getChangedRanges(transform).forEach(({ newRange }) => {
        const blocks = findChildrenInRange(state.doc, newRange, (node) => node.isTextblock);
        const block = blocks[0];
        if (block === undefined) {
          return;
        }
        let typed: string;
        if (blocks.length > 1) {
          typed = state.doc.textBetween(block.pos, block.pos + block.node.nodeSize, undefined, ' ');
        } else {
          const end = state.doc.textBetween(newRange.from, newRange.to, ' ', ' ');
          if (!TYPED_WHITESPACE.test(end.slice(-1))) {
            return;
          }
          typed = state.doc.textBetween(block.pos, newRange.to, undefined, ' ');
        }
        const words = typed.split(TYPED_WHITESPACE).filter(Boolean);
        const word = words.at(-1);
        if (word === undefined) {
          return;
        }
        // Where the word starts in the document: after the block's opening, as Tiptap counts it.
        const offset = block.pos + typed.lastIndexOf(word) + 1;
        serverAddresses(word, autolinksAfter)
          .filter((address) => mayLinkAsWritten(address.text))
          .forEach((address) => {
            const from = offset + address.start;
            const to = from + address.end;
            const taken =
              state.doc.rangeHasMark(from, to, link) ||
              (state.schema.marks.code !== undefined &&
                state.doc.rangeHasMark(from, to, state.schema.marks.code));
            if (!taken) {
              tr.addMark(from, to, link.create({ href: address.href }));
            }
          });
      });
      return tr.docChanged ? tr.setMeta('preventAutolink', true) : null;
    },
  });
}

/**
 * An editor plugin that links the selection to an address pasted over it,
 * when what's pasted is one whole address the server links (in place of
 * Tiptap's, which found it with linkify).
 *
 * @param editor - The editor.
 * @param link - The link's mark.
 * @param mayLinkAsWritten - Whether an address written out may link here (`shouldAutoLink`).
 * @returns The plugin.
 */
function addressPastedOverSelection(
  editor: Editor,
  link: MarkType,
  mayLinkAsWritten: (written: string) => boolean,
): Plugin {
  return new Plugin({
    key: new PluginKey('addressPastedOverSelection'),
    props: {
      /**
       * Links the selection when an address is pasted over it.
       *
       * @param view - The editor's view.
       * @param _event - The paste.
       * @param slice - What's pasted.
       * @returns Whether it was taken.
       */
      handlePaste: (view, _event, slice) => {
        if (view.state.selection.empty) {
          return false;
        }
        let pasted = '';
        slice.content.forEach((node) => {
          pasted += node.textContent;
        });
        const [address, ...more] = serverAddresses(pasted, autolinksAfter);
        const whole =
          address !== undefined &&
          more.length === 0 &&
          address.start === 0 &&
          address.end === pasted.length &&
          mayLinkAsWritten(address.text);
        return whole && editor.commands.setMark(link, { href: address.href });
      },
    },
  });
}

/**
 * A link. When Markdown is read or HTML is pasted, and when a link is set,
 * an address that may not be a link here (`mayLink`: one that isn't a whole
 * `http` or `https` address, and in a text the company reads one of the
 * staff's pages) gives no link, only its text: what the server does too.
 * An address written out, typed, pasted or read from Markdown, links by
 * itself by the rule the editor gives as `shouldAutoLink`, found by the
 * server's rules ({@link typedAddresses}, the link's paste rule).
 * The marker of a mention is the exception: a link whose text starts with
 * "@" and whose address is someone's key becomes the mention of them
 * ({@link WrittenMention}).
 */
const WrittenLink = Link.extend<WrittenLinkOptions>({
  /**
   * The link's options.
   *
   * @returns The link's own, links to whole `http` and `https` addresses, and addresses written
   *   out that link where the server links them, until told otherwise.
   */
  addOptions() {
    return {
      ...defined(this.parent, "the link's options")(),
      /**
       * Whether an address may be a link.
       *
       * @param address - The address.
       * @returns Whether it's a whole `http` or `https` address.
       */
      mayLink: (address: string) =>
        linksBothWays(address, (reading) => linkTarget(reading) !== null),
      /**
       * Whether an address written out links by itself.
       *
       * @param written - The address as it was written.
       * @returns Whether the server links it ({@link autolinkTarget}).
       */
      shouldAutoLink: (written: string) => autolinkTarget(written) !== null,
    };
  },
  /**
   * The link's commands, with the address of a link that's set held to
   * `mayLink`, as when Markdown is read: Tiptap checks it by `isAllowedUri`,
   * the rule for an address as it was typed, which takes `www.` without a
   * scheme. Taking a link away needs no address.
   *
   * @returns The link's own commands, with `setLink` and `toggleLink` checked.
   */
  addCommands() {
    const commands = defined(this.parent, "the link's commands")();
    const setLink = defined(commands.setLink, 'setting a link');
    const toggleLink = defined(commands.toggleLink, 'toggling a link');
    const { mayLink } = this.options;
    return {
      ...commands,
      /**
       * Links the selection, when the address may be a link.
       *
       * @param attributes - The link's attributes, with its address.
       * @returns The command.
       */
      setLink: (attributes) => (props) => mayLink(attributes.href) && setLink(attributes)(props),
      /**
       * Links the selection or takes its link away, when the address (if any) may be a link.
       *
       * @param attributes - The link's attributes, with its address, or nothing.
       * @returns The command.
       */
      toggleLink: (attributes) => (props) =>
        (!attributes?.href || mayLink(attributes.href)) && toggleLink(attributes)(props),
    };
  },
  /**
   * The link's editor plugins, with one that keeps every link to a whole
   * address ({@link wholeLinksOnly}).
   *
   * @returns The plugins.
   */
  addProseMirrorPlugins() {
    const { shouldAutoLink } = this.options;
    return [
      ...(this.parent?.() ?? []),
      typedAddresses(this.type, shouldAutoLink),
      addressPastedOverSelection(this.editor, this.type, shouldAutoLink),
      wholeLinksOnly(this.type),
    ];
  },
  /**
   * The link's paste rules: the addresses in pasted text, found by the
   * server's rules ({@link serverAddresses}) rather than linkify, linked
   * where they may be.
   *
   * @returns The rule.
   */
  addPasteRules() {
    const { shouldAutoLink } = this.options;
    return [
      markPasteRule({
        /**
         * Finds the addresses in a pasted text.
         *
         * @param text - The text.
         * @returns Where each is, with its address.
         */
        find: (text) =>
          serverAddresses(text, autolinksAfter)
            .filter((address) => shouldAutoLink(address.text))
            .map((address) => ({
              index: address.start,
              text: text.slice(address.start, address.start + address.end),
              data: { href: address.href },
            })),
        type: this.type,
        /**
         * The link's attributes for one address found.
         *
         * @param match - The address found.
         * @returns Its address.
         */
        getAttributes: (match) => {
          const href: unknown = match.data?.href;
          return { href: typeof href === 'string' ? href : '' };
        },
      }),
    ];
  },
  /**
   * Which elements of pasted HTML are links: an `<a>` whose address may be
   * a link here, as when Markdown is read. A mention's element never is,
   * though for the staff it links to the person's page (which a browser
   * copies as a whole address): it's the mention ({@link WrittenMention}),
   * or else its text.
   *
   * @returns The rule.
   */
  parseHTML() {
    const { mayLink } = this.options;
    return [
      {
        tag: 'a[href]:not([data-mention])',
        /**
         * Takes the element when its address may be a link.
         *
         * @param element - The `<a>`.
         * @returns Nothing to add (the address is read by the link's attribute), or `false`.
         */
        getAttrs: (element) => (mayLink(element.getAttribute('href') ?? '') ? null : false),
      },
    ];
  },
  /**
   * Reads a link from Markdown. An address written out (the parser's link
   * is the address as it was written, with nothing around it) links by the
   * rule for one that's typed (`shouldAutoLink`), so `www.sam@adiutor.dev`,
   * an email address to the server, stays text here too; any other link
   * only to an address that may be a link (`mayLink`). The address of a link
   * written `[text](address)` is read as the server reads it ({@link
   * addressAsRead}): what's checked and kept is the address the server links
   * to. One written out, also between angle brackets, keeps its references as
   * written, on the server too, in its address and in its words. A mention's
   * marker is matched as it was written, as the server matches it
   * ({@link markerKey}), so an `@` or a key behind a reference is none.
   *
   * @param token - The parser's link.
   * @param helpers - The Markdown reader's helpers.
   * @returns A mention, or the link's text, linked when its address may be.
   */
  parseMarkdown(token, helpers) {
    const raw = typeof token.raw === 'string' ? token.raw : '';
    // An address written out: marked's own (its words are how it was written) or the editor's reader's.
    const writtenOut = token.writtenOut === true || raw === token.text;
    const shown = typeof token.text === 'string' ? token.text : raw;
    const asWritten = writtenOut || raw.startsWith('<');
    const href = typeof token.href === 'string' ? token.href : '';
    const address = asWritten ? href : addressAsRead(raw, href);
    const key = markerKey(raw, writtenMentionKey);
    const label = plainText(token.tokens ?? []);
    if (key !== null && label.startsWith('@')) {
      return { type: 'writtenMention', attrs: { key, name: label.slice(1) } };
    }
    // Tiptap would read `&amp;` in an address written out as `&`; the server shows it as written.
    const text = asWritten
      ? [{ type: 'text', text: shown }]
      : helpers.parseInline(token.tokens ?? []);
    const links = writtenOut ? this.options.shouldAutoLink(shown) : this.options.mayLink(address);
    return links ? helpers.applyMark('link', text, { href: address }) : text;
  },
  /**
   * Writes the link as Markdown, with its address written so that the server
   * reads exactly the address the editor keeps ({@link markdownAddress}). A
   * title, which the server never shows, isn't written.
   *
   * @param node - The link, with its text.
   * @param helpers - The Markdown writer's helpers.
   * @returns The link as Markdown.
   */
  renderMarkdown(node, helpers) {
    const href = typeof node.attrs?.href === 'string' ? node.attrs.href : '';
    return `[${helpers.renderChildren(node)}](${markdownAddress(href)})`;
  },
});

/**
 * Reads a mention from its element in pasted HTML: one this editor wrote,
 * or one where a text is read for someone who may write in the request
 * (`MarkdownMention`). Both carry the person's key (`data-mention-key`) and
 * show their name after an "@".
 *
 * @param element - The element.
 * @returns The mention's key and name, or `false` when the element isn't a
 *   mention (no key of the right shape, or no name after an "@").
 */
function pastedMention(element: HTMLElement): { key: string; name: string } | false {
  const key = element.getAttribute('data-mention-key') ?? '';
  const shown = (element.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!isMentionKey(key) || !shown.startsWith('@') || shown.length < 2) {
    return false;
  }
  return { key, name: shown.slice(1) };
}

/**
 * A mention of someone, picked from the list at "@": their name after an
 * "@", as one piece that's deleted as a whole. In Markdown it's the marker
 * the server takes for a mention (`writtenMentionMarker`): the name, linked
 * to the key that stands for the person. It's read back from that marker by
 * {@link WrittenLink}, so a text that was kept still shows its mentions, and
 * from its element with the key when it's pasted ({@link pastedMention}).
 * Who the writer may mention is still settled when the text is sent.
 */
const WrittenMention = Node.create({
  name: 'writtenMention',
  group: 'inline',
  inline: true,
  atom: true,
  /**
   * What the node remembers.
   *
   * @returns The person's key, and their name as the list showed it.
   */
  addAttributes() {
    return { key: { default: '' }, name: { default: '' } };
  },
  /**
   * Which elements of pasted HTML are mentions.
   *
   * @returns The rule: an element marked as a mention, with a key.
   */
  parseHTML() {
    return [{ tag: '[data-mention][data-mention-key]', getAttrs: pastedMention }];
  },
  /**
   * How the node looks in the editor, and what's copied of it.
   *
   * @param props - What's rendered.
   * @param props.node - The mention.
   * @returns A span with the name after an "@", as where a text is read, and
   *   the person's key, which a paste reads the mention back from.
   */
  renderHTML({ node }) {
    return [
      'span',
      {
        class: markdownStyles.mention,
        'data-mention': '',
        'data-mention-key': String(node.attrs.key),
      },
      `@${String(node.attrs.name)}`,
    ];
  },
  /**
   * What the node is as plain text.
   *
   * @param props - What's rendered.
   * @param props.node - The mention.
   * @returns The name after an "@".
   */
  renderText({ node }) {
    return `@${String(node.attrs.name)}`;
  },
  /**
   * Writes the mention as Markdown.
   *
   * @param node - The node.
   * @returns Its marker.
   */
  renderMarkdown: (node) =>
    writtenMentionMarker(String(node.attrs?.name ?? ''), String(node.attrs?.key ?? '')),
});

/** The name of the plugin that follows what's typed after an "@". */
const MENTION_TRIGGER = new PluginKey('mentionTrigger');

/**
 * Opens the list of people while a name is typed after an "@" (at the start
 * of a line or after a space, so an email address opens nothing; the name
 * may have spaces), and puts
 * the mention of whoever is picked in its place, with a space after it. Not
 * in code, where an "@" is code. The list itself, and what the keys do in
 * it, is the {@link MentionList}'s; Escape and a click elsewhere close it.
 * Without a list the extension does nothing.
 */
const MentionTrigger = Extension.create<{ list: MentionList | null }>({
  name: 'mentionTrigger',
  /**
   * The extension's options.
   *
   * @returns No list, until one is given.
   */
  addOptions() {
    return { list: null };
  },
  /**
   * The plugin that follows what's typed.
   *
   * @returns The plugin, or none without a list.
   */
  addProseMirrorPlugins() {
    const { list } = this.options;
    if (list === null) {
      return [];
    }
    const { editor } = this;
    return [
      Suggestion<MentionChoice, MentionChoice>({
        editor,
        pluginKey: MENTION_TRIGGER,
        char: '@',
        // A name has spaces. The list closes itself once what's typed can't be a name any more.
        allowSpaces: true,
        /**
         * Whether a name can be typed here: not in code.
         *
         * @param props - Where the "@" is.
         * @param props.state - The editor's state.
         * @param props.range - The place of the "@" and what follows it.
         * @returns Whether the list may open.
         */
        allow: ({ state, range }) => {
          const $from = state.doc.resolve(range.from);
          const inCode = $from.marks().some((mark) => mark.type.spec.code);
          return !$from.parent.type.spec.code && !inCode;
        },
        /**
         * Puts the mention in place of what was typed.
         *
         * @param props - What was picked, and where.
         * @param props.range - The place of the "@" and what follows it.
         * @param props.props - Who was picked.
         */
        command: ({ range, props }) => {
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              { type: 'writtenMention', attrs: { key: props.key, name: props.name } },
              { type: 'text', text: ' ' },
            ])
            .run();
        },
        /**
         * Passes what's typed on to the list.
         *
         * @returns What to do as the typing starts, goes on and ends, and with a key.
         */
        render: () => {
          /**
           * Tells the list what's typed now.
           *
           * @param props - The trigger's state.
           * @param props.query - What's typed after the "@".
           * @param props.clientRect - Measures where that is.
           * @param props.command - Puts a mention in its place.
           */
          const show = ({
            query,
            clientRect,
            command,
          }: {
            query: string;
            clientRect?: (() => DOMRect | null) | null;
            command: (choice: MentionChoice) => void;
          }) => {
            list.show({
              query,
              /**
               * Measures where the name is typed.
               *
               * @returns Its box, or `null` when it can't be measured.
               */
              rect: () => clientRect?.() ?? null,
              pick: command,
              /** Closes the list; what was typed stays text. */
              close: () => {
                exitSuggestion(editor.view, MENTION_TRIGGER);
              },
            });
          };
          return {
            onStart: show,
            onUpdate: show,
            /** The typing ended: with a mention, or because the cursor left. */
            onExit: () => {
              list.hide();
            },
            /**
             * Lets the list have a key first.
             *
             * @param props - The key press.
             * @param props.event - The key.
             * @returns Whether the list took it.
             */
            onKeyDown: ({ event }) => list.keyDown(event),
          };
        },
      }),
    ];
  },
});

/**
 * Keeps headings and table cells on one line, as Markdown writes them: the
 * server can't show a line break in them, so the editor makes none.
 * Shift+Enter (and Mod+Enter) in a heading or a cell does nothing, and so
 * does Enter in a cell; the list at "@" has these keys first, so Enter still
 * picks someone there. A block's shortcut in a cell is undone, so what's
 * typed stays text, and what comes in another way is put on one line
 * ({@link oneLineBlocks}).
 * Listed before the list at "@" and after the editor's other formatting
 * (the hard break's shortcuts among them), so its keys come after the
 * list's and before theirs.
 */
const OneLineBlocks = Extension.create({
  name: 'oneLineBlocks',
  /**
   * The keys that would break a heading's or a cell's line.
   *
   * @returns Shift+Enter and Mod+Enter, taken in a heading or a cell, and
   *   Enter, taken in a cell.
   */
  addKeyboardShortcuts() {
    const { editor } = this;
    /**
     * Takes a key that makes a hard break where there can be none.
     *
     * @returns Whether it's taken (and does nothing).
     */
    const noHardBreak = () => selectionInside(editor.state, ONE_LINE_BLOCKS);
    return {
      'Shift-Enter': noHardBreak,
      'Mod-Enter': noHardBreak,
      /**
       * Takes Enter in a table's cell, where it would start a new paragraph.
       *
       * @returns Whether it's taken (and does nothing).
       */
      Enter: () => selectionInside(editor.state, TABLE_CELLS),
    };
  },
  /**
   * The plugin that undoes a block's shortcut in a cell and puts what comes
   * in another way on one line.
   *
   * @returns The plugin.
   */
  addProseMirrorPlugins() {
    return [oneLineBlocks()];
  },
});

/**
 * The start of a heading that ends a list item, as CommonMark (and the
 * server) reads it: one to six `#` and then a space, a tab or the line's
 * end, with fewer spaces before them than the item's content has. marked's
 * own rule takes any `#`, so `#tag` on an item's later line written without
 * indentation (as texts saved before the editor indented them are) left the
 * item in the editor and stayed in it on the server.
 *
 * @param indent - How far the item's content is indented.
 * @returns The rule.
 */
function headingStartEndingAnItem(indent: number): RegExp {
  return new RegExp(`^ {0,${Math.min(3, indent - 1)}}#{1,6}(?:[ \\t]|$)`);
}

/**
 * The thematic break that ends a list item, with tabs between or after its
 * marks too, as CommonMark reads one: marked's own rule allows only spaces,
 * and reads an item's lines with its tabs as written
 * ({@link listWithTabsAsWritten}), so `--⇥-` under a list in an item went on
 * with that list's item.
 *
 * @param indent - How far the item's content is indented.
 * @returns The rule.
 */
function breakEndingAnItem(indent: number): RegExp {
  return new RegExp(
    `^ {0,${Math.min(3, indent - 1)}}(?:(?:-[ \\t]*){3,}|(?:_[ \\t]*){3,}|(?:\\*[ \\t]*){3,})(?:\\n|$)`,
  );
}

/**
 * A quote's lazy line shaped like a setext heading's underline, which
 * marked's quote reader indents as more of the words above it: CommonMark
 * never reads a lazy line as an underline. marked's own rule allows only
 * spaces after the `=` or `-`, so `> a⏎b⏎=⇥` became a heading in the quote.
 */
const QUOTE_LAZY_UNDERLINE = /\n {0,3}((?:=+|-+)[ \t]*)(?=\n|$)/g;

/**
 * The start of a list, as CommonMark reads it: a bullet, or one to nine
 * digits and `.` or `)`, and then a space or tab, or the line's end. marked's
 * own rule wants a word after the space, so it read `1. ` with nothing after
 * it (an item that starts with a list, a quote or code, as Tiptap writes it)
 * as a paragraph.
 */
const LIST_START = /^( {0,3}(?:[*+-]|\d{1,9}[.)]))(?:[ \t][^\n]*)?(?:\n|$)/;

/**
 * marked's rule for a run of plain text when every line's end is a line
 * break (the editor's `breaks`), made to take time in step with the text:
 * marked's looks for spaces and a line's end (` *\n`) at every place of the
 * run, so 40,000 spaces in a row took seconds to read. Here it looks only
 * where a run of spaces starts, where the run would end the text anyway.
 * `null` if marked's rule changed, which is then used as it is.
 */
const TEXT_WITH_LINE_BREAKS = ((): RegExp | null => {
  const { source } = sharedMarked.Lexer.rules.inline.breaks.text;
  const linear = source.replace('|\\b_| *\\n|', '|\\b_|(?<! ) *\\n|');
  return linear === source ? null : new RegExp(linear);
})();

/**
 * Lines indented as code (four spaces or a tab) that aren't blank: right
 * under a paragraph's line, they go on with it, as indented code can't
 * break into a paragraph (the reader's `indentedLinesOfWords`).
 */
const INDENTED_LINES = /^(?:(?: {4}| {0,3}\t)[ \t]*[^ \t\n][^\n]*(?:\n|$))+/;

/**
 * What may start a block on a setext heading's first line, so that the
 * line can't be its words: marked's own (a list, code, a fence, a quote, a
 * heading or a tag), but a heading only where CommonMark reads one, with a
 * space or a tab after its `#`s or nothing (`#tag` is words).
 */
const SETEXT_FIRST_LINE_BLOCK =
  / {0,3}(?:[*+-]|\d{1,9}[.)]) | {4}| {0,3}\t| {0,3}(?:`{3,}(?=[^`\n]*(?:\n|$))|~{3,})| {0,3}>| {0,3}#{1,6}(?=[ \t\n]|$)| {0,3}<[^\n>]+>\n/
    .source;

/**
 * What ends a paragraph's lines before an underline would make them a
 * heading, as CommonMark reads it: a blank line (only spaces and tabs), a
 * list that may break into a paragraph (a bullet, or `1.` or `1)`, with
 * words after it), a fence, a quote, a heading, a tag on its own line or a
 * thematic break. marked's own rule also ended them at a `#` with no space
 * after it, a line shaped like a table's delimiter row, an indented line and
 * any list, and went on past a rule of `*` or `_`; a table that does start
 * is checked apart ({@link startsTable}).
 */
const PARAGRAPH_INTERRUPTION =
  /[ \t]*\n| {0,3}(?:[*+-]|1[.)])[ \t]+[^ \t\n]| {0,3}(?:`{3,}(?=[^`\n]*(?:\n|$))|~{3,})| {0,3}>| {0,3}#{1,6}(?=[ \t\n]|$)| {0,3}<[^\n>]+>\n| {0,3}(?:(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n|$)/
    .source;

/**
 * A setext heading, as CommonMark reads one: lines of words
 * ({@link SETEXT_FIRST_LINE_BLOCK}, {@link PARAGRAPH_INTERRUPTION}) and an
 * underline of `=` (level 1) or `-` (level 2). The words are the first
 * group, the underline the second.
 */
const SETEXT_HEADING = new RegExp(
  `^(?!${SETEXT_FIRST_LINE_BLOCK})((?:.|\\n(?!${PARAGRAPH_INTERRUPTION}))+?)\\n {0,3}(=+|-+)[ \\t]*(?:\\n+|$)`,
);

/**
 * The lines a setext heading's words may run over from here
 * ({@link PARAGRAPH_INTERRUPTION}): as far as {@link SETEXT_HEADING} looks
 * for an underline.
 */
const SETEXT_WORDS_RUN = new RegExp(`^(?:.|\\n(?!${PARAGRAPH_INTERRUPTION}))*`);

/**
 * Where the reader is: the text left to read, and the blocks read so far
 * of the run of blocks it's in, noted at every place ({@link placeNoted})
 * for the readers marked hands only the text.
 */
let place: { src: string; blocks: readonly { type: string }[] } | null = null;

/**
 * Whether the words read here are right under other words, whose lines
 * marked joins them to.
 *
 * @param type - What marked calls such words: a `paragraph`, or `text` in a list item.
 * @param src - The text left to read.
 * @returns Whether they go on with the words above.
 */
const goesOnWith = (type: 'paragraph' | 'text', src: string) =>
  place?.src === src && place.blocks.at(-1)?.type === type;

/**
 * Where no setext heading starts in a run of blocks ({@link place}): from
 * the text left where a look found none, as long as it is, to the end of
 * the lines it looked at ({@link SETEXT_WORDS_RUN}), as long as the text
 * left there is. A later place in between sees the same lines without
 * the first ones, so it finds none either.
 */
const noSetextHeading = new WeakMap<object, { from: number; to: number }>();

/**
 * What's left to read after the line of a list item's words read last, to
 * know whether a list starts right under them ({@link interruptsItemWords}).
 */
let afterItemWords: string | null = null;

/**
 * Whether a list starting here, right under a list item's words, may not
 * start there, as CommonMark reads it: only a list that starts at 1 and
 * whose first item isn't empty may break into a paragraph's lines; any
 * other is more of its words (`- a⏎  2. b` is "a", a line break and "2.
 * b"). marked read it as a list inside the item, where the server shows text.
 *
 * @param src - The text left to read, from the list's start.
 * @returns Whether it's more of the words above.
 */
function interruptsItemWords(src: string): boolean {
  // Words after a space or tab, as CommonMark counts them: a no-break space is a word too.
  const start = /^ {0,3}(?:[*+-]|(\d{1,9})[.)])([ \t]+[^ \t\n])?/.exec(src);
  if (start === null) {
    return false;
  }
  const [, number, words] = start;
  return words === undefined || (number !== undefined && Number(number) !== 1);
}

/** Whether the Markdown reader was given the editor's rules (once is enough: all editors share it). */
let readerIsSetUp = false;

/** The start of an address the Markdown reader links by itself: `www.` or `http://` and `https://`. */
const WRITTEN_ADDRESS_START = /^(?:www\.|https?:\/\/)/i;

/**
 * The lexer the reader last read with: marked's hooks aren't handed it (its
 * `use()` calls them on the hooks), and a link's text is read by the same
 * lexer that the reader's extensions saw at its `[`.
 */
let lexerInUse: { state: { inLink: boolean } } | null = null;

/** Whether the reader is reading ahead for {@link plainTextLength}, when it reads no address itself. */
let readingAhead = false;

/**
 * A character that may start formatting (emphasis, code, a link, a tag): only
 * then is reading ahead needed. An `_` inside a word never does.
 */
const MAY_FORMAT = /[*~`[<!]|(?<![\dA-Za-z])_|_(?![\dA-Za-z])/;

/**
 * How far {@link plainTextLength} reads ahead, so that a word with many
 * addresses costs no more than its length: further than any address but the
 * rarest runs.
 */
const READ_AHEAD_LIMIT = 128;

/**
 * How much of a word is plain text before emphasis, code, a link or a tag
 * starts in it: the piece the server reads as one, within which remark's
 * own pass looks for an address. The word is read ahead with marked's own
 * rules, an address in it read as text (the reader hands its start over as
 * text meanwhile), as it is to remark: only when it holds a character that
 * may start formatting, and no further than {@link READ_AHEAD_LIMIT}.
 *
 * @param word - The word.
 * @param read - Reads a text into marked's pieces (the reader's own `inlineTokens`).
 * @returns The length of its plain text from its start.
 */
function plainTextLength(
  word: string,
  read: (text: string) => readonly { type: string; raw: string; text?: string }[],
): number {
  if (!MAY_FORMAT.test(word)) {
    return word.length;
  }
  readingAhead = true;
  let pieces: readonly { type: string; raw: string; text?: string }[];
  try {
    pieces = read(word.slice(0, READ_AHEAD_LIMIT));
  } finally {
    readingAhead = false;
  }
  let length = 0;
  for (const piece of pieces) {
    const plain =
      piece.type === 'text' ||
      piece.type === 'escape' ||
      (piece.type === 'link' && piece.raw === piece.text);
    if (!plain) {
      return length;
    }
    length += piece.raw.length;
  }
  // Plain as far as it was read: an address longer than that is taken to run on.
  return length >= READ_AHEAD_LIMIT ? word.length : length;
}

/** A piece marked has read, as {@link insideOpenBracket} looks at it. */
interface BracketPiece {
  /** What kind of piece it is. */
  type: string;
  /** It as written. */
  raw: string;
  /** The pieces inside it (emphasis, say). */
  tokens?: readonly BracketPiece[];
}

/** The pieces whose plain text inside counts for square brackets: emphasis, strong and struck-through text. */
const FORMATTING = new Set(['em', 'strong', 'del']);

/**
 * How deep in square brackets a piece leaves the text, counting its plain
 * text only (a `[` in code, in a link or escaped opens nothing), also inside
 * emphasis, strong and struck-through text.
 *
 * @param piece - The piece.
 * @param depth - How deep the text is before it.
 * @returns How deep it is after it.
 */
function plainBracketDepth(piece: BracketPiece, depth: number): number {
  if (piece.type === 'text') {
    return bracketDepth(piece.raw, depth);
  }
  if (FORMATTING.has(piece.type)) {
    return (piece.tokens ?? []).reduce((inside, child) => plainBracketDepth(child, inside), depth);
  }
  return depth;
}

/**
 * For each run of pieces the reader is reading, how many of them are read
 * for {@link insideOpenBracket} and how deep in square brackets they leave
 * it, so a run with many addresses is read once.
 */
const bracketsRead = new WeakMap<object, { read: number; depth: number }>();

/**
 * Whether a `[` read before this point in the same run of text is still open,
 * where micromark takes no address written out and only remark's own pass
 * links one (`previousUnbalanced`): counted in its plain text only, as
 * micromark balances them (a `[` in code, in a link or escaped opens
 * nothing; one inside emphasis counts), a `]` closing the last one open.
 *
 * @param tokens - What was read before, in the same run of formatting.
 * @returns Whether a `[` is open.
 */
function insideOpenBracket(tokens: readonly BracketPiece[]): boolean {
  const known = bracketsRead.get(tokens) ?? { read: 0, depth: 0 };
  let { depth } = known;
  for (let index = known.read; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token !== undefined) {
      depth = plainBracketDepth(token, depth);
    }
    // The last piece may still grow (marked adds the next text to it), so it's read again next time.
    if (index < tokens.length - 1) {
      known.read = index + 1;
      known.depth = depth;
    }
  }
  bracketsRead.set(tokens, known);
  return depth > 0;
}

/**
 * Where a run of text is cut so that what comes after it can be read (the
 * first group): before the next `www.`, which marked's own text reads past in
 * capitals; before a `:` or an `@`, which it also reads past unless an
 * address with a scheme or an email address starts there; and before an `&`,
 * which may start a character reference. The search ends at the first of
 * these, or at a character that always ends marked's text (a mark of
 * formatting, an escape, a link, code or a line break), so it never looks
 * further than the run goes.
 */
const NEXT_RUN_CUT = /([wW][wW][wW]\.|[:@&])|[\\<![`*~_\n]/;

/**
 * Where marked could next read something of its own after an address that
 * may not start where it's written: the start of another address, a space,
 * a character reference, or a character it reads itself (a mark of
 * formatting, an escape, a link or code).
 */
const NEXT_READ_POINT = /[wW][wW][wW]\.|[hH][tT][tT][pP][sS]?:\/\/|[\s\\<![`*~_&]/;

/** The marks of emphasis and strikethrough, which marked reads by the character before them. */
const EMPHASIS_MARKS: ReadonlySet<string> = new Set(['*', '_', '~']);

/**
 * The text an address that may not start where it's written is read as: up
 * to where marked could next read something of its own ({@link
 * NEXT_READ_POINT}), so a `www.` later in the same word is weighed again
 * (`xhttps://www.adiutor.dev` links its `www.`, as on the server), and one
 * read of a long word is all it takes. Marked reads a mark of emphasis by the
 * character before it, which it knows only from text it read itself, so the
 * character before one is left to it (`xhttps://adiutor.dev/a_b_c` stays
 * free of emphasis).
 *
 * @param src - The text from the address on.
 * @param start - How the address starts: `www.` or its scheme.
 * @returns The text to read as text.
 */
function refusedAddressText(src: string, start: string): string {
  const next = NEXT_READ_POINT.exec(src.slice(start.length));
  if (next === null) {
    return src;
  }
  const end = start.length + next.index;
  return EMPHASIS_MARKS.has(next[0]) && end > start.length
    ? src.slice(0, end - 1)
    : src.slice(0, end);
}

/** The tokenizers the editor's reader gives marked. */
type ReaderTokenizers = NonNullable<Parameters<typeof sharedMarked.use>[number]['tokenizer']>;

/** marked's tokenizer, as the editor's reader's own run on it. */
type MarkedTokenizer = ThisParameterType<NonNullable<ReaderTokenizers['list']>>;

/** marked's own lexer. */
type MarkedLexer = MarkedTokenizer['lexer'];

/** The blocks marked's lexer reads into. */
type LexedBlocks = NonNullable<Parameters<MarkedLexer['blockTokens']>[1]>;

/** A list as marked reads one. */
type MarkedList = NonNullable<ReturnType<MarkedTokenizer['list']>>;

/** A table as marked reads one. */
type MarkedTable = NonNullable<ReturnType<MarkedTokenizer['table']>>;

/** marked's own table reader, run with the tokenizer reading a text. */
let markedTable: ((this: MarkedTokenizer, src: string) => MarkedTable | undefined) | null = null;

/** A space Markdown counts as a character (a no-break space), which it trims off no cell. */
const CHARACTER_SPACE = /[^\S\n\r \t]/;

/**
 * A line's end, with the spaces or the backslash before it, before a line
 * that starts with a no-break space (or another space Markdown counts as a
 * character, {@link CHARACTER_SPACE}) when only spaces and such lines are left.
 */
const BREAK_BEFORE_SPACES_LINE = /^(?: *|\\)\n[ \t]*(?=[^\S\n \t])(?=\s*$)/;

/** A quote as marked reads one. */
type MarkedQuote = NonNullable<ReturnType<MarkedTokenizer['blockquote']>>;

/** marked's own quote reader, run with the tokenizer reading a text. */
let markedQuote: ((this: MarkedTokenizer, src: string) => MarkedQuote | undefined) | null = null;

/** A line of a quote that's its own: one that starts with `>`, not a lazy line. */
const QUOTE_LINE = /^ {0,3}>/;

/** A blank line of a quote, with or without its `>`. */
const QUOTE_BLANK_LINE = /^ {0,3}>?[ \t]*$/;

/**
 * A blank line (only spaces and tabs) without `>` under a line of a quote,
 * which ends the quote: marked goes on past one that holds a tab.
 */
const BLANK_LINE_UNDER = /\n[ \t]+(?=\n|$)/;

/**
 * A quote without the paragraph it ends with when that paragraph starts on
 * a lazy line (one without `>`): marked's quote reader takes a line after a
 * table or another block for more of the quote (`> | a |⏎> |-|⏎⍽`), where
 * CommonMark goes on with a paragraph on a lazy line only, never starts
 * one. The paragraph is read after the quote.
 *
 * @param quote - The quote as marked read it.
 * @param written - The lines marked took for the quote, as written: `raw` isn't always them (marked adds a line's end under a list).
 * @returns The same, without that paragraph.
 */
function withoutLazyParagraph(quote: MarkedQuote, written: string): MarkedQuote {
  const last = quote.tokens.at(-1);
  if (last?.type !== 'paragraph') {
    return quote;
  }
  const lines = written.split('\n');
  // Its words end on the last line that isn't blank; how many lines they have is in its text.
  const end = lines.findLastIndex((line) => !QUOTE_BLANK_LINE.test(line)) + 1;
  const start = end - last.text.split('\n').length;
  if (start <= 0 || QUOTE_LINE.test(lines[start] ?? '')) {
    return quote;
  }
  return {
    ...quote,
    raw: `${lines.slice(0, start).join('\n')}\n`,
    text: quote.text.split('\n').slice(0, start).join('\n'),
    tokens: quote.tokens.slice(0, -1),
  };
}

/** marked's own list reader, run with the tokenizer reading a text. */
let markedList: ((this: MarkedTokenizer, src: string) => MarkedList | undefined) | null = null;

/**
 * A list read by marked's own reader, each item's blocks read once, from its
 * text with the tabs after each line's indentation as written
 * ({@link itemTextAsWritten}): marked reads an item's blocks right after
 * taking its lines, from a text with every tab turned into spaces. Its
 * reader is lent a lexer that leaves the blocks of every item but a task
 * (whose box it reads from the item's blocks) to be read here, after it,
 * with the list loose where marked would make it so (a blank line between
 * an item's blocks). Each item is still read only once, also in lists
 * inside lists. The lexer is left reading at the level it was: marked's
 * reader of blocks ends taking what follows for the top level, so words
 * after a list inside an item (`- a⏎  - b⏎    ```⏎    c⏎    ```⏎  d`)
 * were read as a paragraph there, which made Tiptap read the item's first
 * words as bare text under an empty line, and every save added a line.
 *
 * @param tokenizer - The tokenizer reading the text.
 * @param src - The text left to read.
 * @returns The list, or nothing where none starts.
 */
function listWithTabsAsWritten(tokenizer: MarkedTokenizer, src: string): MarkedList | undefined {
  const { lexer, rules } = tokenizer;
  const { top } = lexer.state;
  const blocksOf = sharedMarked.Lexer.prototype.blockTokens;
  const left = new Map<object, { blocks: LexedBlocks; text: string }>();
  Object.defineProperty(lexer, 'blockTokens', {
    configurable: true,
    /**
     * Reads a task's blocks, and leaves every other item's to be read later.
     *
     * @param text - The item's text, as marked made it.
     * @param blocks - Where its blocks go.
     * @returns Where its blocks go.
     */
    value: (text: string, blocks: LexedBlocks): LexedBlocks => {
      if (rules.other.listIsTask.test(text)) {
        return blocksOf.call(lexer, text, blocks);
      }
      left.set(blocks, { blocks, text });
      return blocks;
    },
  });
  let list: MarkedList | undefined;
  try {
    markedList ??= new sharedMarked.Tokenizer().list;
    list = markedList.call(tokenizer, src);
  } finally {
    Reflect.deleteProperty(lexer, 'blockTokens');
  }
  if (list === undefined) {
    return undefined;
  }
  const { items } = list;
  items.forEach((item, index) => {
    const waiting = left.get(item.tokens);
    if (waiting === undefined) {
      return;
    }
    const { blocks, text } = waiting;
    const read = itemTextAsWritten(item, index === items.length - 1) ?? text;
    Object.assign(item, { text: read });
    lexer.state.top = false;
    blocksOf.call(lexer, read, blocks);
    const spacers = blocks.filter((block) => block.type === 'space');
    if (spacers.some((block) => rules.other.anyLine.test(block.raw))) {
      list.loose = true;
    }
  });
  if (list.loose) {
    items.forEach((item) => {
      Object.assign(item, { loose: true });
      item.tokens.forEach((block) => {
        if (block.type === 'text') {
          Object.assign(block, { type: 'paragraph' });
        }
      });
    });
  }
  lexer.state.top = top;
  return list;
}

/**
 * A line indented as code right under what's read: after the no-break space
 * a list ends with, it's more of the item's words to CommonMark, and would
 * be code after the list.
 */
const INDENTED_LINE_UNDER = /^\n(?: {4}| {0,3}\t)[ \t]*[^ \t\n]/;

/** The spaces and tabs left of a line. */
const LINE_END_SPACES = /^[ \t]+(?=\n|$)/;

/**
 * A list with what marked trimmed off its end put back: a no-break space
 * (or a line of them) where the server keeps it, read once
 * ({@link trimmedOffAList}, {@link putBackTrimmed}), which marked read as a
 * paragraph after the list, and the spaces and tabs after its last line in
 * `raw` only, as they show nothing. marked's quote reader takes a list's
 * `raw` for the end of what it has read: without them, it read a line right
 * under the list (`> - a ⏎b`) as a paragraph of its own, not as a lazy line
 * of the item's words. An item without words, or one that ends in code,
 * takes no lazy line. What isn't put back is read after the list, and so is
 * all of it before an indented line ({@link INDENTED_LINE_UNDER}), which it
 * keeps from being read as code.
 *
 * @param list - The list as marked read it, changed in place.
 * @param src - The text it was read from.
 * @param lexer - The lexer reading the text.
 * @returns The list.
 */
function withEndAsWritten(list: MarkedList, src: string, lexer: MarkedLexer): MarkedList {
  const start = list.raw.length;
  const after = src.slice(start);
  const trimmed = trimmedOffAList(after);
  if (trimmed !== null && INDENTED_LINE_UNDER.test(after.slice(trimmed.length))) {
    return list;
  }
  const taken =
    trimmed === null
      ? (LINE_END_SPACES.exec(endsTakingLazyLines(list, false) ? after : '')?.[0].length ?? 0)
      : putBackTrimmed(list, trimmed, {
          /**
           * Reads words into their inline tokens, as marked does.
           *
           * @param text - The words.
           * @param into - Tokens to read them after.
           * @returns Their tokens.
           */
          words: (text, into) => lexer.inline(text, into),
          /**
           * Reads a list item's content into its blocks, as marked's list
           * reader does.
           *
           * @param text - The content.
           * @returns Its blocks.
           */
          blocks(text) {
            const { state } = lexer;
            const { top } = state;
            state.top = false;
            try {
              return lexer.blockTokens(text, []);
            } finally {
              state.top = top;
            }
          },
        });
  return Object.assign(list, { raw: src.slice(0, start + taken) });
}

/**
 * Gives marked's tokenizer the editor's rules for lists and quotes, once
 * for each lexer (which hands it marked's own again): a list starts as
 * CommonMark reads one ({@link LIST_START}), an item ends only at a heading
 * CommonMark reads ({@link headingStartEndingAnItem}) and at every thematic
 * break it reads ({@link breakEndingAnItem}), and a quote's lazy line is
 * never an underline ({@link QUOTE_LAZY_UNDERLINE}).
 *
 * @param tokenizer - marked's tokenizer.
 */
function withListAndQuoteRules(tokenizer: MarkedTokenizer): void {
  if (tokenizer.rules.other.headingBeginRegex === headingStartEndingAnItem) {
    return;
  }
  Object.assign(tokenizer, {
    rules: {
      ...tokenizer.rules,
      block: { ...tokenizer.rules.block, list: LIST_START },
      other: {
        ...tokenizer.rules.other,
        headingBeginRegex: headingStartEndingAnItem,
        hrRegex: breakEndingAnItem,
        blockquoteSetextReplace: QUOTE_LAZY_UNDERLINE,
      },
    },
  });
}

/**
 * Gives the editor's Markdown reader (marked, shared by every editor) the
 * rules that keep it in step with how the server reads a text:
 *
 * - It never reads HTML, so a tag stays the text it was typed as. Left on, it
 *   would turn `<b>` into bold and drop a tag it doesn't know together with
 *   everything in it.
 * - An address written out links only where it may start on the server
 *   (`autolinksAfter`): marked links a `www.` or an `http://` wherever it
 *   finds one, so `wwww.adiutor.dev` and `xhttps://adiutor.dev` would become
 *   links the server never makes, and an edit saved from the editor would
 *   write them in (`w[www.adiutor.dev](http://www.adiutor.dev)`). Such an
 *   address is read as text instead, up to where a `www.` later in the same
 *   word may still link as on the server (`xhttps://www.adiutor.dev`).
 * - A `www.` in capitals (`WWW.adiutor.dev`), which marked reads as text,
 *   links as on the server.
 *
 * They're given once each time this file is loaded, straight to the shared
 * reader ({@link sharedMarked}): the tokenizers that leave HTML alone would
 * wrap marked's own again with every call, and past {@link editorMarked}'s
 * check by name a changed reader extension takes over when the file is
 * loaded anew in development.
 *
 * @param editor - An editor with the Markdown extension.
 */
function setUpReader(editor: Editor) {
  if (readerIsSetUp || !editor.markdown) {
    return;
  }
  sharedMarked.use({
    hooks: {
      /**
       * Hides the marks of emphasis inside an address from marked's emphasis
       * reader, as micromark reads an address first ({@link withAddressMarksHidden}).
       * Not while reading ahead for remark's piece of text, which starts at
       * an address without what's before it, nor in a link's own text.
       *
       * @param src - The text marked looks through for emphasis.
       * @returns The text, with the marks inside addresses hidden.
       */
      emStrongMask: (src) =>
        // Not in a link's own text either, where micromark reads no address (its `[` is open).
        readingAhead || lexerInUse?.state.inLink === true
          ? src
          : withAddressMarksHidden(src, autolinksAfter),
    },
    tokenizer: {
      /**
       * A block of HTML: never one.
       *
       * @returns Nothing, so the block is read as text.
       */
      html: () => undefined,
      /**
       * A tag inside a sentence: never one.
       *
       * @returns Nothing, so the tag is read as text.
       */
      tag: () => undefined,
      /**
       * A run of plain text, read by marked's own rule for it, in time with
       * its length ({@link TEXT_WITH_LINE_BREAKS}).
       *
       * @param src - The text left to read.
       * @returns The run, nothing where none starts, or `false` for marked's own reader.
       */
      inlineText(src) {
        if (TEXT_WITH_LINE_BREAKS === null) {
          return false;
        }
        const found = TEXT_WITH_LINE_BREAKS.exec(src);
        return found === null
          ? undefined
          : { type: 'text', raw: found[0], text: found[0], escaped: this.lexer.state.inRawBlock };
      },
      /**
       * A line break, read by marked's own rule, with the spaces and tabs
       * the next line starts with, which show nothing ({@link LINE_INDENT}).
       *
       * @param src - The text left to read.
       * @returns The line break, or nothing where none is.
       */
      br(src) {
        const found = this.rules.inline.br.exec(src);
        if (found === null) {
          return undefined;
        }
        const [lineEnd] = found;
        const indent = LINE_INDENT.exec(src.slice(lineEnd.length))?.[0] ?? '';
        return { type: 'br', raw: `${lineEnd}${indent}` };
      },
      /**
       * A paragraph, read as marked reads one, without the spaces and tabs
       * it starts with ({@link wordsAsRead}). Not right under another one,
       * which it goes on with: marked's quote reader reads a quote's lazy
       * lines apart and joins them.
       *
       * @param src - The text left to read.
       * @returns The paragraph, or nothing where none starts.
       */
      paragraph(src) {
        const found = this.rules.block.paragraph.exec(src);
        if (found === null) {
          return undefined;
        }
        const [raw, lines = ''] = found;
        const text = wordsAsRead(lines, goesOnWith('paragraph', src));
        return { type: 'paragraph', raw, text, tokens: this.lexer.inline(text) };
      },
      /**
       * A line of a list item's words, read as marked reads one (a whole
       * line), without the spaces and tabs it starts with when it's the
       * first of them ({@link wordsAsRead}), after noting what follows it,
       * for {@link interruptsItemWords}.
       *
       * @param src - The text left to read.
       * @returns The line, or nothing where none starts.
       */
      text(src) {
        const found = this.rules.block.text.exec(src);
        if (found === null) {
          return undefined;
        }
        const [raw] = found;
        if (!this.lexer.state.top) {
          afterItemWords = src.slice(raw.length);
        }
        const text = wordsAsRead(raw, goesOnWith('text', src));
        return {
          type: 'text',
          raw,
          text,
          tokens: this.lexer.inline(text),
        };
      },
      /**
       * A setext heading (words over a line of `=` or `-`), read as
       * CommonMark reads one ({@link SETEXT_HEADING}): marked's own rule
       * read `#tag⏎---` as words and a rule, `a⏎***⏎b⏎---` as one heading,
       * and an underline under a line shaped like a table's delimiter row
       * (`a | b⏎| - |⏎===`) as no heading, where the server shows one. Lines
       * where a table starts aren't a heading's ({@link startsTable}). Its
       * words are trimmed as marked trims them. marked looks at every line
       * of a list item's words, so where a look finds none, the lines it
       * looked at are skipped by the next ({@link noSetextHeading}).
       *
       * @param src - The text left to read.
       * @returns The heading, or nothing where none starts.
       */
      lheading(src) {
        const blocks = place?.src === src ? place.blocks : null;
        const none = blocks === null ? undefined : noSetextHeading.get(blocks);
        if (none !== undefined && src.length <= none.from && src.length > none.to) {
          return undefined;
        }
        const found = SETEXT_HEADING.exec(src);
        if (found === null) {
          if (blocks !== null) {
            const run = SETEXT_WORDS_RUN.exec(src)?.[0].length ?? 0;
            noSetextHeading.set(blocks, { from: src.length, to: src.length - run });
          }
          return undefined;
        }
        const [raw, lines = '', underline = ''] = found;
        if (startsTable(lines)) {
          return undefined;
        }
        const text = lines.trim();
        return {
          type: 'heading',
          raw,
          depth: underline.startsWith('=') ? 1 : 2,
          text,
          tokens: this.lexer.inline(text),
        };
      },
      /**
       * A list, read by marked's own rule as CommonMark reads one: an item
       * may start with an empty line (`1.` and nothing else, as Tiptap
       * writes an item that starts with a list), an item ends only at a
       * heading CommonMark reads ({@link headingStartEndingAnItem}), and a
       * list can't start right under an item's words where CommonMark
       * doesn't let it ({@link interruptsItemWords}). An item's tabs after
       * its lines' indentation are read as written ({@link listWithTabsAsWritten}).
       * What marked trims off its end goes back ({@link withEndAsWritten}).
       *
       * @param src - The text left to read.
       * @returns The list, or nothing where none starts.
       */
      list(src) {
        if (!this.lexer.state.top && afterItemWords === `\n${src}` && interruptsItemWords(src)) {
          return undefined;
        }
        withListAndQuoteRules(this);
        const list = listWithTabsAsWritten(this, src);
        return list === undefined ? undefined : withEndAsWritten(list, src, this.lexer);
      },
      /**
       * A quote, read by marked's own rule, its lazy lines shaped like an
       * underline never a heading's ({@link QUOTE_LAZY_UNDERLINE}), ended
       * by a blank line without `>` ({@link BLANK_LINE_UNDER}), and without
       * a paragraph a lazy line would start ({@link withoutLazyParagraph}).
       *
       * @param src - The text left to read.
       * @returns The quote, or nothing where none starts.
       */
      blockquote(src) {
        withListAndQuoteRules(this);
        markedQuote ??= new sharedMarked.Tokenizer().blockquote;
        const found = this.rules.block.blockquote.exec(src);
        if (found === null) {
          return undefined;
        }
        const blank = BLANK_LINE_UNDER.exec(found[0]);
        const lines = blank === null ? found[0] : found[0].slice(0, blank.index + 1);
        const quote = markedQuote.call(this, blank === null ? src : lines);
        return quote === undefined
          ? undefined
          : withoutLazyParagraph(quote, lines.replace(/\n+$/, ''));
      },
      /**
       * A table, read by marked's own rule, with the spaces Markdown counts
       * as characters at its cells' edges read as references
       * ({@link withCellEdgeSpacesAsReferences}): marked trims a cell as
       * JavaScript trims, a no-break space too, where the server keeps it.
       * Those at a cell's end are read apart from its words.
       *
       * @param src - The text left to read.
       * @returns The table, or nothing where none starts.
       */
      table(src) {
        markedTable ??= new sharedMarked.Tokenizer().table;
        const found = this.rules.block.table.exec(src);
        if (found === null || !CHARACTER_SPACE.test(found[0])) {
          return markedTable.call(this, src);
        }
        const [raw] = found;
        const read = withCellEdgeSpacesAsReferences(raw);
        const table = markedTable.call(this, read.table);
        if (table === undefined) {
          return undefined;
        }
        const { lexer } = this;
        [table.header, ...table.rows].flat().forEach((cell) => {
          const end = read.wordsEnd(cell.text);
          if (end > 0 && end < cell.text.length) {
            // The spaces after the words read apart, as the server reads what's before them.
            const tokens = lexer.inline(cell.text.slice(0, end));
            lexer.inline(cell.text.slice(end), tokens);
            Object.assign(cell, { tokens });
          }
        });
        return { ...table, raw };
      },
    },
    extensions: [
      {
        name: 'placeNoted',
        level: 'block',
        /**
         * Notes where the reader is ({@link place}), after the other block
         * readers here (the first given runs last), for marked's own readers.
         *
         * @param src - The text left to read.
         * @param tokens - The blocks read so far in the same run.
         * @returns Nothing, so the other readers read the block.
         */
        tokenizer(src, tokens) {
          place = { src, blocks: tokens };
          return undefined;
        },
      },
      {
        name: 'linesUnderTasks',
        level: 'block',
        /**
         * Reads a line of only no-break spaces right under a list of tasks
         * as blank space: Tiptap's reader of tasks ({@link readTaskList})
         * ends a task at such a line, which marked then read as a paragraph
         * after the list, where the server keeps it in the task. A task loses
         * such spaces, as one marked reads does ({@link putBackTrimmed}).
         * Not before an indented line ({@link INDENTED_LINE_UNDER}).
         *
         * @param src - The text left to read.
         * @param tokens - What was read before it among the same blocks.
         * @returns The lines, or nothing.
         */
        tokenizer(src, tokens) {
          const trimmed = tokens.at(-1)?.type === 'taskList' ? trimmedOffAList(`\n${src}`) : null;
          const spaces = trimmed?.slice(1) ?? '';
          return trimmed === null || INDENTED_LINE_UNDER.test(src.slice(spaces.length))
            ? undefined
            : { type: 'space', raw: spaces };
        },
      },
      {
        name: 'indentedLinesOfWords',
        level: 'block',
        /**
         * Reads lines indented as code right under a paragraph's line as
         * more of its lines ({@link INDENTED_LINES}), as CommonMark reads
         * them, the spaces and tabs they start with taken off as any line's
         * ({@link LINE_INDENT}). marked read them as code and added the code's text
         * to the paragraph, a quote's lazy line (`> a⏎     b`) or a list
         * item's later line (`- a⏎       b`) keeping the spaces past the
         * fourth, which the editor showed and saved (`&#x20;b`). The
         * paragraph is given back with them: its pieces are read with its
         * new words, and `raw` holds only these lines, which marked moves on by.
         * The last line's end stays out of `raw`, as with marked's own lines
         * of words: a blank line after them then stays a space between
         * blocks, where marked took that line's end as the end of these
         * lines and read the words after the blank line as more of the
         * paragraph (`- a⏎      b⏎⏎  c`).
         *
         * @param src - The text left to read.
         * @param tokens - What was read before it among the same blocks.
         * @returns The paragraph with the lines, or nothing anywhere else.
         */
        tokenizer(src, tokens) {
          const words = tokens.at(-1);
          if (words?.type !== 'paragraph' && words?.type !== 'text') {
            return undefined;
          }
          const found = INDENTED_LINES.exec(src);
          if (found === null) {
            return undefined;
          }
          const raw = found[0].replace(/\n$/, '');
          const queued = this.lexer.inlineQueue.at(-1);
          tokens.pop();
          words.text = `${words.text}\n${raw}`;
          if (queued !== undefined && queued.tokens === words.tokens) {
            queued.src = words.text;
          } else {
            words.tokens = this.lexer.inline(words.text);
          }
          words.raw = raw;
          return words;
        },
      },
      {
        name: 'addressWrittenOut',
        level: 'inline',
        /**
         * Where a run of text is to end so that an address may be read after
         * it ({@link NEXT_RUN_CUT}).
         *
         * @param src - The text after the run's first character.
         * @returns Where to end the run, or -1 when it may go on.
         */
        start: (src) => {
          const next = NEXT_RUN_CUT.exec(src);
          return next?.[1] === undefined ? -1 : next.index;
        },
        /**
         * Reads an address written out by the server's rules: where it may
         * start ({@link autolinksAfter}) and where it ends
         * ({@link serverAddress}, micromark's literal autolinks and remark's
         * own pass), never inside a link's own text. Every address start ends
         * in a piece of its own, link or text, so the text before the next one
         * stays short to look at, also in a long word.
         *
         * @param src - The text from here on.
         * @param tokens - What was read before it in the same run of formatting.
         * @returns The address's link, the address as text where it doesn't link
         *   ({@link refusedAddressText}), or nothing to leave the text to marked.
         */
        tokenizer(src, tokens) {
          const start = WRITTEN_ADDRESS_START.exec(src);
          if (start !== null && readingAhead) {
            // Reading ahead for remark's piece of text, an address is text, not marked's link.
            return { type: 'text', raw: start[0], text: start[0] };
          }
          if (this.lexer.state.inLink || start === null) {
            return undefined;
          }
          const { lexer } = this;
          // What's before, as it reads: a reference before it is the character it stands for.
          const before = tokens.at(-1);
          const read = (before?.type === 'text' ? before.text : before?.raw) ?? '';
          const found = autolinksAfter(read, src)
            ? serverAddress(
                src,
                { written: (before?.raw ?? '').slice(-1), read: lastCharacterRead(read) },
                insideOpenBracket(tokens),
                (word) => plainTextLength(word, (ahead) => lexer.inlineTokens(ahead)),
              )
            : null;
          if (found !== null) {
            const written = src.slice(0, found.end);
            return {
              type: 'link',
              raw: written,
              text: found.text,
              href: found.href,
              writtenOut: true,
              tokens: [{ type: 'text', raw: written, text: found.text }],
            };
          }
          const text = refusedAddressText(src, start[0]);
          return { type: 'text', raw: text, text };
        },
      },
      {
        name: 'characterReference',
        level: 'inline',
        /**
         * Reads a character reference in a text's words as the server does
         * ({@link referenceAt}): `&eacute;` is "é" and `&#128;` "�", where
         * Tiptap would keep the first as written (and write it back as
         * `&amp;eacute;`) and read the second as "€". The character is handed
         * over as numeric references ({@link asNumericReferences}), which
         * Tiptap's own reading of the words then turns into exactly it. The
         * run of text before it is cut at the `&` ({@link NEXT_RUN_CUT}). It
         * runs at every place, so it also notes the lexer for the emphasis hook
         * ({@link lexerInUse}).
         *
         * @param src - The text from here on.
         * @returns The reference's character, or nothing where no reference starts.
         */
        tokenizer(src) {
          lexerInUse = this.lexer;
          const reference = referenceAt(src);
          return reference === null
            ? undefined
            : {
                type: 'text',
                raw: reference.written,
                text: asNumericReferences(reference.character),
              };
        },
      },
      {
        name: 'breakBeforeSpacesLine',
        level: 'inline',
        /**
         * Reads the line's end before a sentence's last lines as a line break
         * when those lines hold only spaces and no-break spaces among them
         * ({@link BREAK_BEFORE_SPACES_LINE}): marked's own rule takes such a
         * line for blank, as JavaScript does, and kept the line's end in the
         * words as text, which the editor wrote as a line break, so a list
         * item's words (`- a⏎  ⍽`) gained one at the next save. The server
         * breaks the line there.
         *
         * @param src - The text from here on.
         * @returns The line break, or nothing anywhere else.
         */
        tokenizer(src) {
          const found = BREAK_BEFORE_SPACES_LINE.exec(src);
          return found === null ? undefined : { type: 'br', raw: found[0] };
        },
      },
    ],
  });
  readerIsSetUp = true;
}

/**
 * Reads an image from its element in pasted HTML, which this editor wrote:
 * the Markdown it was written as (`data-markdown`), read as Markdown is. It
 * counts only when that's one image and nothing else, so a paste can't turn
 * into anything a writer couldn't have typed.
 *
 * @param editor - The editor, whose Markdown reader reads it; none while there's no editor.
 * @param element - The element.
 * @returns The image's Markdown and description, or `false` when it isn't one image.
 */
function pastedImage(
  editor: Editor | undefined,
  element: HTMLElement,
): { raw: string; description: string } | false {
  const written = element.getAttribute('data-markdown') ?? '';
  if (!editor?.markdown || !written || written.includes('\n')) {
    return false;
  }
  setUpReader(editor);
  // A lone image is read as the text's only node, anything more inside a paragraph.
  const read = editor.markdown.parse(written).content ?? [];
  const [first] = read;
  const [image, ...rest] =
    read.length === 1 && first?.type === 'paragraph' ? (first.content ?? []) : read;
  if (image?.type !== 'writtenImage' || rest.length > 0) {
    return false;
  }
  return {
    raw: String(image.attrs?.raw ?? ''),
    description: String(image.attrs?.description ?? ''),
  };
}

/** The spaces and tabs the later lines of an image as written start with, which show nothing. */
const IMAGE_LINE_INDENTS = /(?<=\n)[ \t]+/g;

/**
 * An image someone wrote (`![description](address)`). The editor keeps the
 * Markdown as it was written and shows the image by its description, as a
 * word that can't be edited in place: it's never loaded, here or where the
 * text is read. Copied and pasted, it's read back from that Markdown. An
 * image of one of the staff's pages, in a text the company reads
 * (`toStaffPage`), is its description as text, as when the text is saved.
 */
const WrittenImage = Node.create<
  Pick<EditorLabels, 'image'> & {
    /**
     * Whether an image's address is one of the staff's pages in a text the company reads.
     *
     * @param address - The image's address.
     * @returns Whether the image is to be its description instead.
     */
    toStaffPage: (address: string) => boolean;
  }
>({
  name: 'writtenImage',
  group: 'inline',
  inline: true,
  atom: true,
  /**
   * The node's options.
   *
   * @returns A label that shows the description as it is, and no address of a staff page, until
   *   they're given.
   */
  addOptions() {
    return {
      /**
       * Shows an image by its description.
       *
       * @param description - The description.
       * @returns It.
       */
      image: (description: string) => description,
      /**
       * Whether an image's address is one of the staff's pages.
       *
       * @returns Never, until told.
       */
      toStaffPage: () => false,
    };
  },
  /**
   * What the node remembers.
   *
   * @returns The Markdown it was written as, and its description.
   */
  addAttributes() {
    return { raw: { default: '' }, description: { default: '' } };
  },
  /**
   * Which elements of pasted HTML are images: one this editor wrote, with
   * the Markdown it was written as ({@link pastedImage}).
   *
   * @returns The rule.
   */
  parseHTML() {
    const { editor } = this;
    return [
      {
        tag: 'span[data-written-image][data-markdown]',
        /**
         * Reads the image back from its Markdown.
         *
         * @param element - The span.
         * @returns The image's attributes, or `false` when it isn't one image.
         */
        getAttrs: (element) => pastedImage(editor, element),
      },
    ];
  },
  /**
   * How the node looks in the editor, and what's copied of it.
   *
   * @param props - What's rendered.
   * @param props.node - The image.
   * @returns A span with the image's label, and the Markdown it was written
   *   as, which a paste reads the image back from.
   */
  renderHTML({ node }) {
    return [
      'span',
      {
        class: writtenLinkClasses,
        'data-written-image': '',
        'data-markdown': String(node.attrs.raw),
      },
      this.options.image(String(node.attrs.description)),
    ];
  },
  markdownTokenName: 'image',
  /**
   * Reads an image from Markdown, its address read as the server reads it
   * ({@link addressAsRead}) to tell whether it's a staff page, and its
   * description with its character references read, as the server shows it.
   *
   * @param token - The parser's image.
   * @returns The node; for an image of a staff page, its description as text (nothing without one).
   */
  parseMarkdown(token) {
    const description = withReferencesRead((token.text ?? '').replace(IMAGE_LINE_INDENTS, ''));
    const raw = (token.raw ?? '').replace(IMAGE_LINE_INDENTS, '');
    const href = typeof token.href === 'string' ? token.href : '';
    if (this.options.toStaffPage(addressAsRead(raw, href))) {
      return description ? { type: 'text', text: description } : [];
    }
    return { type: 'writtenImage', attrs: { raw, description } };
  },
  /**
   * Writes the image back as Markdown.
   *
   * @param node - The node.
   * @returns The Markdown it was written as.
   */
  renderMarkdown: (node) => String(node.attrs?.raw ?? ''),
});

/**
 * A document as read, its blocks as the server shows them: without the
 * empty paragraphs Tiptap makes of blank lines between blocks
 * ({@link withUnwrittenBlanksLeftOut}), and with the bullet lists the reader
 * made of one list joined again ({@link withBoxListsJoined}).
 *
 * @param editor - The editor, with the Markdown extension.
 * @param markdown - The text.
 * @returns The document, as the editor's JSON.
 */
function parsedMarkdown(editor: Editor, markdown: string): JSONContent {
  setUpReader(editor);
  return withBoxListsJoined(
    withUnwrittenBlanksLeftOut(defined(editor.markdown, 'the Markdown reader').parse(markdown)),
  );
}

/**
 * Puts a Markdown text in the editor, in place of what it holds
 * ({@link parsedMarkdown}), without blank paragraphs at its start and end,
 * which saving leaves out ({@link withoutBlankEdges}). It's where the editor
 * starts from, not something its writer did: undoing never takes it out
 * again.
 *
 * @param editor - The editor.
 * @param markdown - The text.
 */
export function readMarkdown(editor: Editor, markdown: string) {
  if (!editor.markdown) {
    return;
  }
  const doc = withoutBlankEdges(parsedMarkdown(editor, markdown));
  // A text of only blank paragraphs leaves the editor empty, as a document holds a block at least.
  const content: JSONContent =
    (doc.content ?? []).length === 0 ? { type: 'doc', content: [{ type: 'paragraph' }] } : doc;
  editor.chain().setMeta('addToHistory', false).setContent(content, { emitUpdate: false }).run();
}

/**
 * Whether a character is one of the blank lines and spaces around a text,
 * but not a no-break space, which is text.
 *
 * @param character - The character.
 * @returns Whether it is.
 */
const isSurroundingSpace = (character: string | undefined) =>
  character === ' ' || character === '\t' || character === '\n' || character === '\r';

/**
 * A text without the blank lines and spaces around it ({@link isSurroundingSpace}),
 * read from each end, so a long run of spaces inside it costs no more than
 * its length (a regular expression anchored at the end tries again from
 * every space in the run).
 *
 * @param text - The text.
 * @returns The text without them.
 */
function withoutSurroundingSpace(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isSurroundingSpace(text[start])) {
    start += 1;
  }
  while (end > start && isSurroundingSpace(text[end - 1])) {
    end -= 1;
  }
  return text.slice(start, end);
}

/**
 * The editor's content as Markdown, without the blank lines and spaces
 * around it, and without blank paragraphs at its start and end
 * ({@link withoutBlankEdges}), so an editor that shows nothing writes
 * nothing; a quote or a task without words is written (Tiptap counts an
 * editor holding only such a block as empty). A no-break space stays (a
 * JavaScript `trim` would take it, and `&nbsp;# x` would then be written as
 * a heading). Headings and table cells are written on one line ({@link withBlocksOnOneLine}),
 * whatever the editor holds: the editor keeps them so ({@link OneLineBlocks}),
 * and the server can't show a line break in them. A list right after another
 * of its kind is written with the other marker ({@link withListsApart}), so
 * the server doesn't read the two as one. Writing takes time in step with
 * the text's length, also for long runs of spaces ({@link withSpaceRunsApart}).
 *
 * @param editor - The editor.
 * @returns The Markdown; nothing for an editor without text.
 */
export function writeMarkdown(editor: Editor): string {
  if (!editor.markdown) {
    return '';
  }
  return withoutSurroundingSpace(
    editor.markdown.serialize(
      withSpaceRunsApart(withoutBlankEdges(withListsApart(withBlocksOnOneLine(editor.getJSON())))),
    ),
  );
}

/**
 * The spaces pasted text starts with, which join the line it lands in: one
 * to three, as four (or a tab) make code.
 */
const PASTED_INDENT = /^ {1,3}(?![ \t])/;

/**
 * Pasted text read as Markdown, the spaces it starts with kept at the start
 * of its first paragraph: they join the line the text lands in, where the
 * reader would drop them as a line's indentation. Four or a tab, which make
 * code, are read as they are.
 *
 * @param read - The reader.
 * @param editor - The editor.
 * @param text - The pasted text.
 * @returns The text as the editor's JSON.
 */
function withPastedIndent(
  read: (editor: Editor, markdown: string) => JSONContent,
  editor: Editor,
  text: string,
): JSONContent {
  const indent = PASTED_INDENT.exec(text)?.[0] ?? '';
  const doc = read(editor, text.slice(indent.length));
  const [first, ...rest] = doc.content ?? [];
  if (indent === '' || first?.type !== 'paragraph') {
    return doc;
  }
  const words: JSONContent = { type: 'text', text: indent };
  return { ...doc, content: [{ ...first, content: [words, ...(first.content ?? [])] }, ...rest] };
}

/**
 * Pastes plain text as the Markdown it is: formatted, at the cursor, joined
 * to the line it lands in. Text copied with its formatting, and anything
 * pasted into code, is left to the editor.
 *
 * @param editor - The editor.
 * @param event - The paste.
 * @returns Whether the paste was handled here.
 */
export function pasteMarkdown(editor: Editor, event: ClipboardEvent): boolean {
  const text = event.clipboardData?.getData('text/plain') ?? '';
  const formatted = event.clipboardData?.getData('text/html') ?? '';
  if (!text || formatted || editor.isActive('codeBlock') || editor.isActive('code')) {
    return false;
  }
  if (!editor.markdown) {
    return false;
  }
  const pasted = editor.schema.nodeFromJSON(withPastedIndent(parsedMarkdown, editor, text));
  editor.view.dispatch(
    editor.state.tr.replaceSelection(Slice.maxOpen(pasted.content)).scrollIntoView(),
  );
  return true;
}

/** The elements of a text whose look is their own, not formatting: mentions and images. */
const OWN_LOOKS = '[data-mention], [data-written-image]';

/** The elements a text is shown with in a weight of their own: headings and header cells. */
const OWN_WEIGHTS = 'h1, h2, h3, h4, h5, h6, th';

/**
 * A block of code as it's shown where a text is read: its caption and Copy
 * button around the code (`MarkdownCodeBlock` in `elements.tsx`).
 */
const CODE_FIGURE = 'figure[data-code-figure]';

/** Whether pasted HTML may hold anything {@link withoutOwnLooks} takes off. */
const MAY_HOLD_OWN_LOOKS = /data-mention|data-written-image|data-code-figure|<(?:h[1-6]|th)[\s>]/i;

/**
 * Takes off what the elements of pasted HTML look like by themselves, which
 * isn't formatting anyone gave the text. A browser copies every element with
 * the styles it was shown in, and the editor reads some styles as formatting
 * (a weight from 500 up as bold, which is how Google Docs copies bold):
 *
 * - a mention or an image loses its styles, or a mention copied from where a
 *   text is read would come in bold;
 * - a heading or a table's header cell loses its weight, or its text would
 *   come in bold (`### **Steps**`); its other styles stay, for the editor's
 *   rules to ignore;
 * - a block of code copied from where a text is read is its code alone, or
 *   its caption (the language's name) would paste as a paragraph above it.
 *   The code keeps its language, which the editor reads from its
 *   `language-*` class. Another site's figure keeps its caption, which is
 *   part of what it says.
 *
 * Bold someone gave the text (`<strong>`, `<b>`, or a weight on a `<span>`)
 * stays. Read in a template, where nothing runs or loads, and which keeps
 * table cells and rows that come without their table.
 *
 * @param html - The pasted HTML.
 * @returns The HTML, without those looks.
 */
export function withoutOwnLooks(html: string): string {
  if (!MAY_HOLD_OWN_LOOKS.test(html)) {
    return html;
  }
  const template = document.createElement('template');
  template.innerHTML = html;
  const { content } = template;
  content.querySelectorAll(OWN_LOOKS).forEach((element) => {
    element.removeAttribute('style');
  });
  content.querySelectorAll<HTMLElement>(OWN_WEIGHTS).forEach((element) => {
    element.style.removeProperty('font-weight');
    if (element.style.length === 0) {
      element.removeAttribute('style');
    }
  });
  content.querySelectorAll(CODE_FIGURE).forEach((figure) => {
    // Its caption alone (a selection that ended before the code) isn't part of the text either.
    const code = figure.querySelector('pre');
    if (code) {
      figure.replaceWith(code);
    } else {
      figure.remove();
    }
  });
  return template.innerHTML;
}

/**
 * Pastes plain text as the Markdown it is ({@link pasteMarkdown}), and
 * takes what elements look like by themselves off pasted HTML ({@link withoutOwnLooks}).
 */
const MarkdownPaste = Extension.create({
  name: 'markdownPaste',
  transformPastedHTML: withoutOwnLooks,
  /**
   * The editor plugin that takes a paste.
   *
   * @returns The plugin.
   */
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          /**
           * Handles a paste.
           *
           * @param _view - The editor's view.
           * @param event - The paste.
           * @returns Whether it was handled here.
           */
          handlePaste: (_view, event) => pasteMarkdown(this.editor, event),
        },
      }),
    ];
  },
});

/**
 * Adiutor's own address for a text being written, which can change while
 * it's written (a new request that becomes internal): the editor keeps it
 * up to date (`set`), and its extensions read it as it is (`get`), since
 * they can't change after the editor started.
 *
 * @param initial - The address to start with; `null` while only the staff read the text.
 * @returns The address's getter and setter.
 */
export function followedAddress(initial: string | null): {
  get: () => string | null;
  set: (address: string | null) => void;
} {
  let current = initial;
  return {
    /**
     * The address as it is now.
     *
     * @returns It, or `null`.
     */
    get: () => current,
    /**
     * Changes the address.
     *
     * @param address - The new one, or `null`.
     */
    set: (address) => {
      current = address;
    },
  };
}

/**
 * Builds the editor's extensions: the formatting Markdown has (headings,
 * emphasis, lists, things to do, quotations, code that's highlighted, tables,
 * links), with the same classes as where a text is read, and Markdown as
 * what the content is read from and written to.
 *
 * In a text the company reads (`appUrl` given), a link to one of the
 * staff's pages is kept as its text, however it comes in: pasted with its
 * formatting or as Markdown, typed, or pasted over a selection; an image of
 * one is its description. Only a text the staff alone read (an internal
 * note, an internal request's) may link to them, as where the text is saved
 * (`withoutStaffPageLinks`) and shown (`textLinkTarget`).
 *
 * @param labels - The texts the content needs.
 * @param mentions - The list of people at "@", for a text that can mention people.
 * @param appUrl - Adiutor's own address (the page's), for a text the company reads; `null` for a
 *   text only the staff read. A function gives it as it is each time it's needed, for a text
 *   whose readers can change while it's written (a new request that becomes internal).
 * @returns The extensions.
 */
export function editorExtensions(
  labels: EditorLabels,
  mentions: MentionList | null = null,
  appUrl: string | null | (() => string | null) = null,
): Extensions {
  /**
   * Adiutor's own address as it is now: `null` while only the staff read the text.
   *
   * @returns The address, or `null`.
   */
  const ownAddress = typeof appUrl === 'function' ? appUrl : () => appUrl;
  /**
   * Whether an address may be a link in this text.
   *
   * @param address - The address.
   * @returns Whether it's a whole `http` or `https` address, and not a page for the staff in a
   *   text the company reads, both as it's saved and as it's shown ({@link linksBothWays}).
   */
  const mayLink = (address: string) =>
    linksBothWays(address, (reading) => textLinkTarget(reading, ownAddress()) !== null);
  /**
   * Whether an address written out, as it's typed or pasted, may link here
   * by itself: where the server links it ({@link autolinkTarget}, so
   * `www.adiutor.dev` counts as `http://www.adiutor.dev`), as written and as
   * the server renders it ({@link renderedAddress}), by the same rule as
   * {@link mayLink}.
   *
   * @param written - The address as it was written.
   * @returns Whether it links by itself in this text.
   */
  const mayLinkAsWritten = (written: string) =>
    startsAsKeptLink(written) &&
    [written, renderedAddress(written)].every((reading) => {
      const target = autolinkTarget(reading);
      return target !== null && mayLink(target);
    });
  return [
    StarterKit.configure({
      // These come in their own form below; Markdown has no underline.
      codeBlock: false,
      link: false,
      listItem: false,
      listKeymap: false,
      paragraph: false,
      underline: false,
      heading: false,
      bulletList: false,
      orderedList: false,
      blockquote: { HTMLAttributes: { class: markdownStyles.quote } },
      code: { HTMLAttributes: { class: markdownStyles.inlineCode } },
      horizontalRule: { HTMLAttributes: { class: markdownStyles.rule } },
    }),
    EditorParagraph,
    EditorHeading.configure({ HTMLAttributes: { class: markdownStyles.heading } }),
    editorCodeBlock(labels.code),
    EditorBulletList.configure({ HTMLAttributes: { class: markdownStyles.bulletList } }),
    EditorOrderedList.configure({ HTMLAttributes: { class: markdownStyles.orderedList } }),
    EditorListItem.configure({ HTMLAttributes: { class: markdownStyles.listItem } }),
    EditorListKeymap,
    EditorTaskList.configure({ HTMLAttributes: { class: markdownStyles.taskList } }),
    EditorTaskItem.configure({
      nested: true,
      HTMLAttributes: { class: markdownStyles.editorTaskItem },
      a11y: {
        /**
         * Names a task's checkbox.
         *
         * @param node - The task.
         * @param checked - Whether it's ticked.
         * @returns The checkbox's name.
         */
        checkboxLabel: (node, checked) => labels.task(node.textContent, checked),
      },
    }),
    TableKit.configure({ table: false }),
    EditorTable.configure({ HTMLAttributes: { class: markdownStyles.table } }),
    OneLineBlocks,
    WrittenLink.configure({
      // A link in a text being written isn't followed; it's edited.
      openOnClick: false,
      // Addresses typed or pasted are linked by the server's rules (`typedAddresses`,
      // `addressPastedOverSelection` and the link's paste rule), not linkify's.
      autolink: false,
      linkOnPaste: false,
      // A typed or pasted `www.` address links to `http://` and the address, as GFM gives it.
      defaultProtocol: 'http',
      // A link read from Markdown or pasted HTML: only a whole address, as the server takes it.
      mayLink,
      // An address typed or pasted, and one pasted over a selection, links by itself where the
      // server links it (`typedAddresses`, `addressPastedOverSelection`, the paste rule). Tiptap
      // asks `isAllowedUri` only of a link's whole address, where `mayLink` decides.
      isAllowedUri: mayLink,
      shouldAutoLink: mayLinkAsWritten,
      HTMLAttributes: { class: writtenLinkClasses, rel: 'noopener noreferrer nofollow' },
    }),
    WrittenImage.configure({
      image: labels.image,
      /**
       * Whether an image's address is one of the staff's pages, in a text the company reads.
       *
       * @param address - The image's address.
       * @returns Whether the image is to be its description.
       */
      toStaffPage: (address) => {
        const own = ownAddress();
        // Either way the server reads it: as it's saved, and as it's shown.
        return (
          own !== null && (isStaffPage(address, own) || isStaffPage(renderedAddress(address), own))
        );
      },
    }),
    WrittenMention,
    MentionTrigger.configure({ list: mentions }),
    MarkdownPaste,
    // GitHub Flavored Markdown, with every line break kept: as the server reads it. Read with the
    // shared reader that takes Tiptap's reader extensions once, not again for every editor.
    Markdown.configure({ marked: editorMarked, markedOptions: { gfm: true, breaks: true } }),
  ];
}
