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
 * - A link or an image written with square brackets is found where the
 *   server finds one, by CommonMark's rules (`editor-bracket-links.ts`), and
 *   so are italics, bold and strikethrough (`editor-emphasis.ts`).
 * - An image is kept as it was written and shown by its description; it's
 *   never loaded.
 * - Nothing in a link's text links elsewhere, as for readers (HTML has no
 *   link inside a link): an image there and an address between angle
 *   brackets are part of the link.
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
import { Bold } from '@tiptap/extension-bold';
import { Heading } from '@tiptap/extension-heading';
import { Italic } from '@tiptap/extension-italic';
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
import { Strike } from '@tiptap/extension-strike';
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
  type MarkdownParseResult,
  type MarkdownRendererHelpers,
  type MarkdownToken,
  markPasteRule,
  type Extensions,
  type KeyboardShortcutCommand,
  Node,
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
  ADDRESS_SCAN_LIMIT,
  bracketDepth,
  emailAddressEnd,
  emailNameStart,
  endsInAddress,
  micromarkAddress,
  type FoundAddress,
  serverAddress,
  serverAddresses,
  spelledAddress,
  spelledAddressStart,
  spelledStartBefore,
} from './editor-address-ends';
import {
  blankLines,
  isBlank,
  isOneBlankLine,
  withBlankLinesRead,
  withoutBlankEdges,
  withUnwrittenBlanksLeftOut,
} from './editor-blank-lines';
import {
  bracketLinks,
  definitionResource,
  isFootnoteLabel,
  type ReadRun,
  readRun,
  withMarksHidden,
} from './editor-bracket-links';
import editorCodeBlock from './editor-code-block';
import {
  fencedCodeAt,
  FENCE_BEFORE_LINE_BREAK,
  FENCE_BEFORE_LINE_END,
  indentedCodeAt,
} from './editor-code-fences';
import { type Formatting, formattingIn } from './editor-emphasis';
import { LAZY_JOIN, putLazyLinesApart } from './editor-lazy-lines';
import {
  withHeadingEndAsText,
  withHeadingWordsTrimmed,
  withLaterLinesLazy,
  withLazyLineEnds,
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
  listAsTheServerReadsIt,
  listTakesUpTo,
  withCharacterSpacesHidden,
  withItemsAsWritten,
  withLazyLinesJoined,
} from './editor-list-reading';
import {
  isListApart,
  JOINED,
  listAtTheStart,
  startsAtOtherNumber,
  startsWithItemWithoutWords,
  withItemsFirstLine,
  withListsApart,
  withNoWordsRead,
  withOtherMarker,
  withTasksFirstLine,
  withWordsRightUnder,
  WORDS_RIGHT_UNDER,
} from './editor-lists';
import withMarksNested, {
  codePiece,
  holdsReferenceMark,
  withReferencesWritten,
} from './editor-mark-nesting';
import editorMarked, { sharedMarked } from './editor-marked';
import type { MentionList } from './editor-mentions';
import { ONE_LINE_BLOCKS, onOneLine, TABLE_CELLS, withBlocksOnOneLine } from './editor-one-line';
import { quotationLines } from './editor-quotes';
import { asNumericReferences, referenceAt, withReferencesRead } from './editor-references';
import withSpaceRunsApart from './editor-space-runs';
import asMarkdownGrid, {
  startsTableWith,
  tableStartIn,
  withCellEdgeSpacesAsReferences,
  withPipesEscaped,
  writtenTable,
} from './editor-tables';
import {
  type AddressRules,
  holdsAddressMarks,
  isNotedAsText,
  linksTakenOff,
  markWrittenBetween,
  TextAddress,
  withAddresses,
  withMarksWritten,
  withTextAddressesNoted,
  withTextJoined,
  withoutHiddenText,
} from './editor-text-addresses';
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

/** The attribute of a paragraph whose later lines are written lazily, set only while a text is written. */
const LINES_LAZY = 'linesLazy';

/**
 * The attribute a paragraph gets while a text is written, with the Markdown
 * of the images held in it ({@link withImagesHeld}): the paragraph puts them
 * back itself, so each line of an image's Markdown is one of its lines.
 */
const IMAGES_HELD = 'imagesHeld';

/**
 * Stand-ins for the spaces of code while Tiptap writes it: it drops the
 * formatting of a text of only spaces, so the code's box was lost, and
 * moves the spaces at the edges of formatting out of it, so code lost the
 * spaces it starts or ends with (and `x``\u237D\u237D` was written `` `x``` ``,
 * which shows its backticks). Characters of Unicode's private use area:
 * in words that hold one themselves ({@link holdsHeldSpaces}), no space is held.
 */
const HELD_SPACES: Readonly<Record<string, string>> = {
  ' ': '\uE001',
  '\t': '\uE002',
  '\u00a0': '\uE003',
};

/** Any of the stand-ins ({@link HELD_SPACES}). */
const HELD_SPACE = /[\uE001-\uE003]/;

/**
 * Whether a block's words, their addresses and names hold one of the
 * stand-ins ({@link HELD_SPACES}) themselves, which would be written as a space.
 *
 * @param words - The words, as the editor's JSON.
 * @returns Whether they do.
 */
const holdsHeldSpaces = (words: readonly JSONContent[]) => HELD_SPACE.test(JSON.stringify(words));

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

/** The stand-in for a tab written as it is ({@link HELD_SPACES}). */
const HELD_TAB = HELD_SPACES['\t'] ?? '\t';

/**
 * The texts of a piece of code with its spaces held as stand-ins
 * ({@link withSpacesAsCodeHeld}).
 *
 * @param code - The texts, in a row.
 * @param tabsHeld - Whether all of its tabs are held.
 * @returns The same, its spaces held.
 */
function codeHeld(code: readonly JSONContent[], tabsHeld: boolean): JSONContent[] {
  const whole = code.map((node) => node.text ?? '').join('');
  const padded = !ONLY_SPACES.test(whole) && whole.startsWith(' ') && whole.endsWith(' ');
  return code.map((node, index) => {
    const first = index === 0;
    const last = index === code.length - 1;
    const text = node.text ?? '';
    const written = padded ? `${first ? ' ' : ''}${text}${last ? ' ' : ''}` : text;
    const held = ONLY_SPACES.test(written)
      ? asHeld(written)
      : written.replace(EDGE_SPACES, (spaces, at: number) =>
          (at === 0 ? first : last) ? asHeld(spaces) : spaces,
        );
    return { ...node, text: tabsHeld ? held.replace(/\t/g, HELD_TAB) : held };
  });
}

/**
 * A paragraph's words with the spaces of its code held as stand-ins
 * ({@link HELD_SPACES}), so Tiptap writes them inside the code: those a
 * piece of code (one text, or several in a row, {@link codePiece}) starts and
 * ends with, and every space of code of only spaces. Code that starts and
 * ends with a space gets one more at each end, as CommonMark reads code
 * without one space at each end then. In a list or a table's cell, all of its tabs are
 * held, so that every other tab, which is written as a reference there
 * ({@link withHeldSpacesBack}), is the words' own: a reference in code would
 * show as written.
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
    while (isCode(content[end]) && codePiece(content[end]) === codePiece(content[start])) {
      end += 1;
    }
    const nodes = content.slice(start, end);
    held.push(...(isCode(content[start]) ? codeHeld(nodes, tabsHeld) : nodes));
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
    new RegExp(HELD_SPACE.source, 'g'),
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
 * The character that marks the place of an image held in a link's text or
 * in formatting while a text is written ({@link withImagesHeld}): one for
 * private use, which no keyboard types. A text that holds one anywhere (an
 * address, a name, an image's Markdown) has no image held.
 */
const IMAGE_PLACE = '\uE000';

/** The place of a held image, with its number. */
const HELD_IMAGE = new RegExp(`${IMAGE_PLACE}(\\d+)${IMAGE_PLACE}`, 'g');

/**
 * A text as written with the held images' Markdown in their places
 * ({@link withImagesHeld}).
 *
 * @param written - The text, or one paragraph of it.
 * @param images - The images' Markdown by their number; anything else for a paragraph without any.
 * @returns The same, the images back.
 */
function withImagesBack(written: string, images: unknown): string {
  return Array.isArray(images) && images.length > 0
    ? written.replace(HELD_IMAGE, (_place, index: string) => String(images[Number(index)] ?? ''))
    : written;
}

/**
 * A paragraph, written as Markdown with each line's start kept as text
 * ({@link withLineStartsEscaped}): a line that starts like a heading, a list
 * or a rule stays the words it is once the text is saved, the spaces a line
 * starts with stay in it, and a line that hard breaks leave empty stays a
 * line. A paragraph that shows nothing is written as the blank lines it shows
 * ({@link blankLines}), and read back as the same paragraph
 * ({@link withBlankLinesRead}). In a list item nested deep, its later lines
 * go without the item's indentation where they may
 * ({@link withDeepLinesLazy}). It's the paragraph everywhere, in lists,
 * quotes and tables too.
 */
const EditorParagraph = Paragraph.extend({
  /**
   * Reads the paragraph as Tiptap does, lines of only a no-break space as
   * empty lines, so a blank paragraph reads back as it was written. One of
   * only an image stays a paragraph: Tiptap reads the image alone, which left
   * an item that starts with it without a first paragraph (`- ![a](/b)` got
   * an empty line above the image).
   *
   * @param token - The paragraph as marked read it.
   * @param helpers - The Markdown reader's helpers.
   * @returns The paragraph.
   */
  parseMarkdown(token, helpers) {
    const read = defined(this.parent, "the paragraph's reader")(token, helpers);
    if (Array.isArray(read)) {
      return { type: 'paragraph', content: read };
    }
    return 'mark' in read ? read : withBlankLinesRead(read);
  },
  /**
   * Writes the paragraph as Tiptap does, its line starts kept as text, its
   * lines of only no-break spaces as references ({@link withSpaceLinesAsReferences}),
   * and without what the server never shows at a line's end
   * ({@link withLineEndsTrimmed}). In a list (any level of indentation) or a
   * table's cell, its tabs are written as references ({@link withHeldSpacesBack}).
   * A paragraph that shows nothing ({@link isBlank}) is written as its blank
   * lines, or as nothing in a table's cell, which is one line (Tiptap writes
   * a cell's paragraph as the table's child). The images held in its
   * formatting and links ({@link IMAGES_HELD}) are back before its line starts
   * are looked at, as one may run over lines. In a list item nested deep
   * ({@link LINES_LAZY}), its later lines are written without the item's
   * indentation where they may ({@link withLaterLinesLazy}).
   *
   * @param node - The paragraph.
   * @param helpers - The Markdown writer's helpers.
   * @param context - Where the paragraph stands among its neighbours.
   * @returns The paragraph as Markdown.
   */
  renderMarkdown(node, helpers, context) {
    const inCell = context.parentType === 'table';
    /**
     * The paragraph's lines as they go into the item it's in.
     *
     * @param lines - The lines, as written.
     * @returns The same, the later ones lazy in an item nested deep.
     */
    const inPlace = (lines: string) =>
      node.attrs?.[LINES_LAZY] === true ? withLaterLinesLazy(lines) : lines;
    if (isBlank(node.content)) {
      return inCell ? '' : inPlace(blankLines(node.content));
    }
    const tabsHeld = inCell || context.level > 0;
    const words = withLineEndsTrimmed(node.content ?? []);
    const holds = !holdsHeldSpaces(words);
    const kept = { ...node, content: holds ? withSpacesAsCodeHeld(words, tabsHeld) : words };
    const written = defined(this.parent, "the paragraph's writer")(kept, helpers, context);
    const withSpaces = holds ? withHeldSpacesBack(written, tabsHeld) : written;
    return inPlace(
      withSpaceLinesAsReferences(
        withLineStartsEscaped(withImagesBack(withSpaces, node.attrs?.[IMAGES_HELD]), inCell),
      ),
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
   * as text, and the spaces of its code inside the code, as in a paragraph
   * ({@link withSpacesAsCodeHeld}). Tiptap wrote a heading without words as
   * nothing, which left the blank lines around it, so a text grew shorter on
   * the next save.
   *
   * @param node - The heading.
   * @param helpers - The Markdown writer's helpers.
   * @param context - Where the heading stands among its neighbours.
   * @returns The heading as Markdown.
   */
  renderMarkdown(node, helpers, context) {
    const words = node.content ?? [];
    if (words.length === 0) {
      const level: unknown = node.attrs?.level;
      return '#'.repeat(typeof level === 'number' ? level : 1);
    }
    const holds = !holdsHeldSpaces(words);
    const kept = { ...node, content: holds ? withSpacesAsCodeHeld(words, false) : words };
    const written = withHeadingWordsTrimmed(
      defined(this.parent, "the heading's writer")(kept, helpers, context),
    );
    return withHeadingEndAsText(holds ? withHeldSpacesBack(written, false) : written);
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

/** Where a list item stands: in which kind of list, at which place, and the list's attributes. */
type ItemPlace = Pick<RenderContext, 'index' | 'meta' | 'parentType'>;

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
function writtenItemNumber(context: ItemPlace): number {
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
function itemContentWidth(context: ItemPlace): number {
  return context.parentType === 'orderedList' ? `${writtenItemNumber(context)}. `.length : 2;
}

/** The width of a quotation's mark and the space after it (`> `). */
const QUOTE_MARK_WIDTH = 2;

/**
 * How far in the content of a list item may start, in columns, for its
 * words' later lines to be written indented to it: four numbered lists deep
 * (`1. `), or six bullet lists. Lines of an ordinary list are indented, as
 * every reader of the text as it's stored expects them (a webhook's
 * receiver, and the field before its editor has loaded). Deeper, the
 * indentation before each line would make a text many times as long with a
 * save (thirty times, forty deep), past what a request's text may hold, so
 * the lines go without it where they may ({@link withDeepLinesLazy}).
 */
const DEEPEST_INDENTED_CONTENT = 12;

/**
 * A document with the paragraphs of each list item whose content starts
 * further in than {@link DEEPEST_INDENTED_CONTENT} marked to be written with
 * their later lines lazy ({@link LINES_LAZY}). The marks of the quotations
 * around an item count too, as they're written before each line.
 *
 * @param node - The document, or a block in it.
 * @param column - Where the block's content starts.
 * @returns The same, its deep paragraphs marked.
 */
function withDeepLinesLazy(node: JSONContent, column = 0): JSONContent {
  const isItem = node.type === 'listItem' || node.type === 'taskItem';
  const lazy = isItem && column > DEEPEST_INDENTED_CONTENT;
  return node.content === undefined
    ? node
    : {
        ...node,
        content: node.content.map((child, index) => {
          switch (child.type) {
            case 'paragraph':
              return lazy ? { ...child, attrs: { ...child.attrs, [LINES_LAZY]: true } } : child;
            case 'listItem':
            case 'taskItem': {
              const place = { parentType: node.type, index, meta: { parentAttrs: node.attrs } };
              return withDeepLinesLazy(child, column + itemContentWidth(place));
            }
            case 'blockquote':
              return withDeepLinesLazy(child, column + QUOTE_MARK_WIDTH);
            default:
              return withDeepLinesLazy(child, column);
          }
        }),
      };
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
 * Nested deep, the lines that may go without the indentation are joined to
 * the line above meanwhile ({@link withDeepLinesLazy}).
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
 * spaces), so the item's writer decides what its first line holds
 * (`withItemsFirstLine`, `withTasksFirstLine`); a first paragraph of only
 * line breaks is written as its blank lines, which keep the item's lines. A
 * blank line before a numbered list in it that starts at another number than
 * 1 ({@link startsAtOtherNumber}) or a list whose first item has no words
 * before a block ({@link startsWithItemWithoutWords}), also at the start of
 * a quotation ({@link listAtTheStart}), which Tiptap would write right under
 * the item's words (not right after its marker alone, where a blank line
 * would end the item). A rule as `***`: Tiptap writes it right under the
 * words before it, where `---` is their heading's underline. And words to go
 * right under the block before them as the paragraph they are
 * ({@link withWordsRightUnder}).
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
  const [first, second] = node.content ?? [];
  const noWordsFirst = isOneBlankLine(first);
  /**
   * A block of the item as written, as it goes into the item.
   *
   * @param block - The block.
   * @param written - The block as Tiptap wrote it.
   * @returns The block, to go into the item.
   */
  const inItem = (block: JSONContent, written: string) => {
    if (block === first) {
      if (noWordsFirst) {
        // No words to the server: the item's writer decides what its first line holds.
        return '';
      }
      return width === null ? written : asItemsFirstParagraph(written, width);
    }
    if (block.type === 'horizontalRule') {
      return '***';
    }
    // Right after an item's marker alone, a list needs no blank line, and one would end the item.
    const afterWords = !(block === second && noWordsFirst);
    // A list that starts a quotation right under words breaks into them as the quotation does.
    const list = afterWords ? listAtTheStart(block) : block;
    return startsAtOtherNumber(block) ||
      (afterWords && (startsAtOtherNumber(list) || startsWithItemWithoutWords(list)))
      ? `\n${written}`
      : written;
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
          (block, index) =>
            inItem(
              block,
              renderChild(
                block.type === WORDS_RIGHT_UNDER ? { ...block, type: 'paragraph' } : block,
                index,
              ),
            ),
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
 * One of a list item's blocks, its words as a paragraph: marked hands over
 * a tight item's words as text, which Tiptap reads as words with their
 * formatting only as the item's first block, and as raw text after another
 * (`- # a⏎  **b**` showed the stars, and each save escaped them again) or
 * once the item holds a paragraph.
 *
 * @param block - The block.
 * @returns The block, words as a paragraph.
 */
function asParagraph(block: MarkdownToken): MarkdownToken {
  return block.type === 'text' && block.tokens !== undefined
    ? { ...block, type: 'paragraph' }
    : block;
}

/** A paragraph without words, which an item that starts with a heading or a list holds before it. */
const NO_WORDS_PARAGRAPH: MarkdownToken = { type: 'paragraph', raw: '', text: '', tokens: [] };

/**
 * The blocks an item read from a text may start with that Tiptap's reader
 * of an item loses: a heading (made the item's words, its look lost) and a
 * list (`- 1. a`, read as words, the list lost). Such an item holds a
 * paragraph without words before them ({@link NO_WORDS_PARAGRAPH}), as an
 * item the editor holds starts with one.
 */
const STARTS_WITHOUT_WORDS: ReadonlySet<string> = new Set(['heading', 'list', 'taskList']);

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

/**
 * A list item, which nests with the square brackets ({@link nestingShortcuts})
 * and is written with its first paragraph's lines inside it
 * ({@link asItemsFirstParagraph}), with a paragraph after a rule, a heading
 * or code on the next line ({@link withWordsRightUnder}), and with a no-break
 * space as its words when its first line shows nothing and what follows
 * wouldn't stay in it otherwise ({@link withItemsFirstLine}), which it reads
 * back as no words.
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
   * then escaped again. An item that starts with a heading (`- # a`, or an
   * underlined one) or a list (`- 1. a`) holds a paragraph without words
   * before it ({@link STARTS_WITHOUT_WORDS}). Its words are paragraphs
   * ({@link asParagraph}), which Tiptap read as raw text after a heading.
   * Words of only a no-break space are no words ({@link withNoWordsRead}).
   *
   * @param token - The item as marked read it.
   * @param helpers - The Markdown reader's helpers.
   * @returns The item.
   */
  parseMarkdown(token, helpers) {
    const tokens = token.tokens ?? [];
    let first = 0;
    while (tokens[first]?.type === 'space') {
      first += 1;
    }
    const blocks = tokens.slice(first).map(asParagraph);
    const read = STARTS_WITHOUT_WORDS.has(blocks[0]?.type ?? '')
      ? { ...token, tokens: [NO_WORDS_PARAGRAPH, ...blocks] }
      : { ...token, tokens: blocks };
    return itemWithNoWordsRead(defined(this.parent, "the list item's reader")(read, helpers));
  },
  /**
   * Writes the item as Tiptap does, its first paragraph's lines inside it,
   * words after a rule, a heading or code on the next line
   * ({@link withWordsRightUnder}), its number within nine digits
   * ({@link writtenItemNumber}), with the other marker where its list follows
   * another ({@link withListsApart}), and its first line decided by what it
   * shows ({@link withItemsFirstLine}).
   *
   * @param node - The item.
   * @param helpers - The Markdown writer's helpers.
   * @param context - Where the item stands in its list.
   * @returns The item as Markdown.
   */
  renderMarkdown(node, helpers, context) {
    const list: unknown = context.meta?.parentAttrs;
    const item = withWordsRightUnder(node);
    let written = defined(this.parent, "the list item's writer")(
      item,
      itemHelpers(item, helpers, itemContentWidth(context)),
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
   * text (the reader marks no tasks in a numbered list, so the box stays the
   * item's words), and from the number it starts at, 0 too.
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
    const content = helpers.parseChildren(token.items ?? []);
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
   * Reads the task as Tiptap does, its blocks after its first words as
   * paragraphs where they're words ({@link asParagraph}: Tiptap read words
   * after a rule or a heading in a task as raw text, which each save escaped
   * again), and words of only a no-break space as no words
   * ({@link withNoWordsRead}).
   *
   * @param token - The task as the editor's reader of lists read it (`listAsTheServerReadsIt`).
   * @param helpers - The Markdown reader's helpers.
   * @returns The task.
   */
  parseMarkdown(token, helpers) {
    const read = { ...token, nestedTokens: token.nestedTokens?.map(asParagraph) };
    return itemWithNoWordsRead(defined(this.parent, "the task's reader")(read, helpers));
  },
  /**
   * Writes the task as Tiptap does, with the other marker where its list
   * follows another, words after a rule, a heading or code on the next line
   * ({@link withWordsRightUnder}), and with a no-break space as its words when
   * its first line shows nothing after the box ({@link withTasksFirstLine}).
   *
   * @param node - The task.
   * @param helpers - The Markdown writer's helpers.
   * @param context - Where the task stands in its list.
   * @returns The task as Markdown.
   */
  renderMarkdown(node, helpers, context) {
    // Tiptap writes a task's own lines inside it already.
    const task = withWordsRightUnder(node);
    let written = defined(this.parent, "the task's writer")(
      task,
      itemHelpers(task, helpers, null),
      context,
    );
    written = withTasksFirstLine(written);
    return isListApart(context.meta?.parentAttrs) ? withOtherMarker(written) : written;
  },
});

/**
 * A list of things to do, as the editor's reader hands it over: a bullet
 * list marked read with a task in it by the server's rule
 * (`listAsTheServerReadsIt` in `editor-list-reading.ts`), its tasks and its
 * other items (a box with nothing after it is the text "[x]" to the server,
 * an item of the list it stands in). It reads no list itself (`start` and
 * `tokenize` never find one), so every list is read by marked's own rule, as
 * CommonMark reads it. The editor can't mix kinds of item, so a list with
 * other items among its tasks is several lists, one for each run of a kind,
 * each after the first marked `joined`; they're written one under the
 * other, as the one list they were read from, where the tasks keep their
 * boxes ({@link withListsApart}).
 */
const EditorTaskList = TaskList.extend({
  /**
   * The attribute a bullet list and a list of things to do take from
   * Markdown that was read (a text, or Markdown pasted): `joined`, when the
   * list goes on the list right before it in the text (another run of the
   * same list). It's never shown, nor read from HTML, so a list made in the
   * editor or pasted as HTML (also one copied in the editor) has it off and
   * is written as a list of its own, as it shows.
   *
   * @returns The attribute, for both kinds of list.
   */
  addGlobalAttributes() {
    return [
      ...(this.parent?.() ?? []),
      {
        types: ['bulletList', this.name],
        attributes: {
          [JOINED]: {
            default: false,
            rendered: false,
            /**
             * The attribute in pasted HTML: never there.
             *
             * @returns Off.
             */
            parseHTML: () => false,
          },
        },
      },
    ];
  },
  markdownTokenizer: {
    name: 'taskList',
    level: 'block',
    /**
     * Where a list of tasks may start in a run of text: never here.
     *
     * @returns No place.
     */
    start: () => -1,
    /**
     * Reads a list of tasks: never here, so marked's own list rule does.
     *
     * @returns Nothing.
     */
    tokenize: () => undefined,
  },
  /**
   * Makes the list, or lists, from what was read: tasks, and the other
   * items as a bullet list's, each run of a kind a list of its own.
   *
   * @param token - The list as read.
   * @param helpers - The Markdown reader's helpers.
   * @returns The list, or the lists one after the other.
   */
  parseMarkdown(token, helpers) {
    const lists: JSONContent[] = [];
    (token.items ?? []).forEach((item) => {
      const type = item.type === 'taskItem' ? 'taskList' : 'bulletList';
      const content = helpers.parseChildren([item]);
      const last = lists.at(-1);
      if (last?.type === type) {
        last.content?.push(...content);
      } else {
        lists.push(last ? { type, attrs: { [JOINED]: true }, content } : { type, content });
      }
    });
    return lists.length === 1 ? (lists[0] ?? []) : lists;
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

/** A table's row of dashes that starts a list item (`- | -`), which it's read as first. */
const DELIMITER_ROW_IS_AN_ITEM = /^ {0,3}-[ \t]/;

/**
 * Whether a text starts with a table, as the server reads one
 * ({@link startsTableWith}), told from its first two lines alone.
 *
 * @param src - The text.
 * @returns Whether it does.
 */
function startsWithTable(src: string): boolean {
  const firstEnd = src.indexOf('\n');
  if (firstEnd === -1) {
    return false;
  }
  const secondEnd = src.indexOf('\n', firstEnd + 1);
  const second = src.slice(firstEnd + 1, secondEnd === -1 ? src.length : secondEnd);
  return !DELIMITER_ROW_IS_AN_ITEM.test(second) && startsTableWith(src.slice(0, firstEnd), second);
}

/** Tiptap's own reader of a table in Markdown. */
const tiptapTableTokenizer = Table.config.markdownTokenizer;

/** A table. The arrow keys move between its cells; Tab leaves the editor. */
const EditorTable = Table.extend({
  /**
   * Tiptap's reader of a table, reading one only where the server does
   * ({@link startsWithTable}): it looked for a blank line in all the text left
   * first, at every block, so a list item's many lines (read one by one) took
   * seconds.
   */
  markdownTokenizer:
    tiptapTableTokenizer === undefined
      ? undefined
      : {
          ...tiptapTableTokenizer,
          /**
           * Where a table starts inside a paragraph's words: never, as it
           * starts at a line's start, where the reader of a paragraph
           * ends the words. Tiptap's looked from the words' second
           * character, so a line of cells that don't match the delimiter row
           * under it (`| a | b⏎| -`) was cut after its first one.
           *
           * @returns Nowhere.
           */
          start: () => -1,
          /**
           * Reads a table as Tiptap does, where one starts.
           *
           * @param src - The text left to read.
           * @param tokens - The blocks read before it.
           * @param helper - The Markdown reader's helpers.
           * @returns The table, or nothing where none starts.
           */
          tokenize: (src, tokens, helper) =>
            startsWithTable(src) ? tiptapTableTokenizer.tokenize(src, tokens, helper) : undefined,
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

/** What's read inside a mark that gets the mark: words, images and mentions. */
const MARKED_INLINE: ReadonlySet<string> = new Set(['text', 'writtenImage', 'writtenMention']);

/**
 * The words, images and mentions read inside a mark (bold, italics,
 * strikethrough, a link), with the mark on each, as the server reads them:
 * Tiptap's own `applyMark` marks only words, so an image in bold or in a
 * link's text was shown, and saved, outside it. A part that holds the mark
 * already keeps it: emphasis inside emphasis is the same italics. (A link's
 * text has no link of its own left by then: {@link withoutLinks}.)
 *
 * @param content - What was read inside the mark, as the editor's JSON.
 * @param mark - The mark.
 * @param mark.type - Its name.
 * @param mark.attrs - Its attributes.
 * @returns The content, marked.
 */
function withMarkOnInline(
  content: MarkdownParseResult,
  mark: { type: string; attrs?: Record<string, unknown> },
): JSONContent[] {
  const nodes = (Array.isArray(content) ? content : [content]).filter(
    (node): node is JSONContent => node !== null && typeof node === 'object' && !('mark' in node),
  );
  return nodes.map((node) => {
    const marks = node.marks ?? [];
    // Emphasis inside emphasis is the same italics.
    const held = marks.some((own) => own.type === mark.type);
    return MARKED_INLINE.has(node.type ?? '') && !held
      ? { ...node, marks: [...marks, mark] }
      : node;
  });
}

/**
 * What was read in a link's text, without the links of its own: an address
 * between angle brackets in it, which the parser reads as a link. Readers
 * get no link inside a link (`insideLinks` where a text is read): what's in
 * a link's text is part of that link, so the editor shows it so too.
 *
 * @param content - What was read in the link's text, as the editor's JSON.
 * @returns The same, without links.
 */
function withoutLinks(content: MarkdownParseResult): MarkdownParseResult {
  if (!Array.isArray(content)) {
    return content !== null && typeof content === 'object' && !('mark' in content)
      ? withoutLinks([content])
      : content;
  }
  return content.map((node) =>
    node.marks ? { ...node, marks: node.marks.filter((mark) => mark.type !== 'link') } : node,
  );
}

/**
 * Bold, read with the images in it bold too ({@link withMarkOnInline}), and
 * never written as the HTML tag Tiptap falls back on, which readers would
 * see: its marks nest before it's written (`withMarksNested`).
 */
const EditorBold = Bold.extend({
  /** No HTML tags for where marks overlap. */
  markdownOptions: {},
  /**
   * Reads bold from Markdown.
   *
   * @param token - The parser's bold.
   * @param helpers - The Markdown reader's helpers.
   * @returns What it holds, in bold.
   */
  parseMarkdown: (token, helpers) =>
    withMarkOnInline(helpers.parseInline(token.tokens ?? []), { type: 'bold' }),
});

/**
 * Italics, read with the images in them in italics too ({@link withMarkOnInline}),
 * and never written as an HTML tag, like {@link EditorBold}.
 */
const EditorItalic = Italic.extend({
  /** No HTML tags for where marks overlap. */
  markdownOptions: {},
  /**
   * Reads italics from Markdown.
   *
   * @param token - The parser's italics.
   * @param helpers - The Markdown reader's helpers.
   * @returns What they hold, in italics.
   */
  parseMarkdown: (token, helpers) =>
    withMarkOnInline(helpers.parseInline(token.tokens ?? []), { type: 'italic' }),
});

/**
 * Strikethrough, read with the images in it struck through too ({@link withMarkOnInline}).
 */
const EditorStrike = Strike.extend({
  /**
   * Reads strikethrough from Markdown.
   *
   * @param token - The parser's strikethrough.
   * @param helpers - The Markdown reader's helpers.
   * @returns What it holds, struck through.
   */
  parseMarkdown: (token, helpers) =>
    withMarkOnInline(helpers.parseInline(token.tokens ?? []), { type: 'strike' }),
});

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
 * The character the editor writes at a place where marks start or end
 * ({@link markWrittenBetween}).
 *
 * @param place - The place, between two characters of a paragraph.
 * @returns The character, or nothing where there's none.
 */
const markWrittenAt = (place: ResolvedPos) =>
  markWrittenBetween(
    place.nodeBefore?.toJSON() as JSONContent | undefined,
    place.nodeAfter?.toJSON() as JSONContent | undefined,
  );

/**
 * An editor plugin that links an address as it's typed, by the server's
 * rules ({@link serverAddresses}), in place of Tiptap's autolinker, which
 * finds addresses with linkify: that knows only public top-level domains, so
 * `www.intranet` or `www.adiutor.test` wasn't linked until the text was sent,
 * and took `www.intranet/@adiutor.dev` for an email address. Like Tiptap's,
 * it acts when the typed text ends in whitespace (or a paragraph is split),
 * and looks only at the last word before it, never inside code or a link,
 * nor at an address whose link was taken off ({@link isNotedAsText}).
 * The text before an address is read as written ({@link markWrittenAt}), so
 * one typed right after bold, italics, strikethrough, code or a link links,
 * as it will once the text is sent.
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
        const wordAt = typed.lastIndexOf(word);
        const offset = block.pos + wordAt + 1;
        // A no-break space before the word decides how the server reads it, as no other space does.
        serverAddresses(
          word,
          autolinksAfter,
          (place) =>
            markWrittenAt(state.doc.resolve(offset + place)) ??
            (place === 0 ? typed.charAt(wordAt - 1) : undefined),
        )
          .filter((address) => mayLinkAsWritten(address.href))
          .forEach((address) => {
            const from = offset + address.start;
            const to = from + address.end;
            const taken =
              isNotedAsText(state.doc, from) ||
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
          mayLinkAsWritten(address.href);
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
   * address ({@link wholeLinksOnly}) and one that keeps an address text once
   * its link is taken off ({@link linksTakenOff}).
   *
   * @returns The plugins.
   */
  addProseMirrorPlugins() {
    const { mayLink, shouldAutoLink } = this.options;
    const note = defined(this.editor.schema.marks[TextAddress.name], "a text address's mark");
    return [
      ...(this.parent?.() ?? []),
      linksTakenOff(this.type, note, mayLink),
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
            .filter((address) => shouldAutoLink(address.href))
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
   * How the link looks in the editor, and what's copied of it: with its
   * address as the page renders it ({@link renderedAddress}), so it goes
   * where it will for readers. A browser follows a `\` in an address as a
   * `/` and drops a line break, where the page has `%5C` and `%0A`. Tiptap's
   * own look still checks the address (`isAllowedUri`, the editor's
   * `mayLink`), so an address with a user name before its host is no link.
   *
   * @param props - What's rendered.
   * @param props.HTMLAttributes - The link's attributes, with its address.
   * @param props.mark - The link.
   * @returns The link's element.
   */
  renderHTML({ HTMLAttributes, mark }) {
    const { href } = HTMLAttributes;
    return defined(this.parent, "the link's look").call(this, {
      mark,
      HTMLAttributes: {
        ...HTMLAttributes,
        href: typeof href === 'string' ? renderedAddress(href) : href,
      },
    });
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
   * An image in its text is linked with its words ({@link withMarkOnInline}),
   * and so is an address between angle brackets ({@link withoutLinks}): HTML
   * has no link inside a link, so readers get it as part of the link. In a
   * link that doesn't link, such an address keeps its own, as for readers.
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
    // The reader's address is checked by where it links: `www.` ending in its dot shows `www`.
    const links = writtenOut
      ? this.options.shouldAutoLink(token.writtenOut === true ? href : shown)
      : this.options.mayLink(address);
    return links
      ? withMarkOnInline(withoutLinks(text), { type: 'link', attrs: { href: address } })
      : text;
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
 * Rules for a line that ends a list item, made once for each number of
 * spaces that may stand before it: none to three, and fewer than the item's
 * content is indented by.
 *
 * @param line - The line after its spaces, as a regular expression's source.
 * @returns The rule for an item whose content is indented by a number of columns.
 */
function endingAnItem(line: string): (indent: number) => RegExp {
  const rules = [0, 1, 2, 3].map((spaces) => new RegExp(`^ {0,${spaces}}${line}`));
  return (indent) => defined(rules[Math.max(0, Math.min(3, indent - 1))], 'the rule');
}

/**
 * The start of a heading that ends a list item, as CommonMark (and the
 * server) reads it: one to six `#` and then a space, a tab or the line's
 * end, with fewer spaces before them than the item's content has. marked's
 * own rule takes any `#`, so `#tag` on an item's later line written without
 * indentation (as texts saved before the editor indented them are) left the
 * item in the editor and stayed in it on the server.
 */
const headingStartEndingAnItem = endingAnItem(/#{1,6}(?:[ \t]|$)/.source);

/**
 * The thematic break that ends a list item, with tabs between or after its
 * marks too, as CommonMark reads one: marked's own rule allows only spaces,
 * so `--⇥-` under a list in an item went on with that list's item.
 */
const breakEndingAnItem = endingAnItem(
  /(?:(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n|$)/.source,
);

/**
 * The start of a list, as CommonMark reads it: a bullet, or one to nine
 * digits and `.` or `)`, and then a space or tab, or the line's end. marked's
 * own rule wants a word after the space, so it read `1. ` with nothing after
 * it (an item that starts with a list, a quote or code, as Tiptap writes it)
 * as a paragraph. One with nothing after it that a lazy line goes on in is
 * words, which the line was joined to ({@link LAZY_JOIN}): an item without
 * words takes none.
 */
const LIST_START = new RegExp(
  `^( {0,3}(?:[*+-]|\\d{1,9}[.)]))(?![ \\t]*${LAZY_JOIN})(?:[ \\t][^\\n]*)?(?:\\n|$)`,
);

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
 * is checked apart ({@link tableStartIn}).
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

/** What the reader's rules need of a block marked read. */
interface BlockRead {
  /** What kind of block it is. */
  type: string;
  /** It as written. */
  raw: string;
  /** How its code is written, for code. */
  codeBlockStyle?: string;
}

/** Where the reader is, for the readers marked hands only the text. */
interface ReaderPlace {
  /** The text left to read. */
  src: string;
  /** The blocks read before it, in the same item, quotation or text. */
  blocks: readonly BlockRead[];
  /**
   * Whether a container that starts here breaks into something open above
   * it, as micromark has it (its `interrupt`): the blocks above leave
   * something open ({@link leavesOpen}), or the place is the first in a
   * container that started where one broke in ({@link openedInterrupting}).
   */
  interrupting: boolean;
}

/** Where the reader is, noted at every place by the reader of lists, which runs first there. */
let place: ReaderPlace = { src: '', blocks: [], interrupting: false };

/**
 * Whether the words read here are right under other words, whose lines
 * marked joins them to.
 *
 * @param type - What marked calls such words: a `paragraph`, or `text` in a list item.
 * @param src - The text left to read.
 * @returns Whether they go on with the words above.
 */
const goesOnWith = (type: 'paragraph' | 'text', src: string) =>
  place.src === src && place.blocks.at(-1)?.type === type;

/**
 * Where no setext heading starts in a run of blocks ({@link place}): from
 * the text left where a look found none, as long as it is, to the end of
 * the lines it looked at ({@link SETEXT_WORDS_RUN}), as long as the text
 * left there is. A later place in between sees the same lines without
 * the first ones, so it finds none either.
 */
const noSetextHeading = new WeakMap<object, { from: number; to: number }>();

/**
 * Whether the container the reader starts reading in next (a list's first
 * item, or a quotation) started where one broke in ({@link ReaderPlace}):
 * micromark lets every container opened on that line break in, up to the
 * line's end. The reader of lists uses it up at the container's first place;
 * a new item of the list starts on a line of its own, where nothing breaks
 * in.
 */
let openedInterrupting = false;

/**
 * Whether a block the reader read takes in an empty line after it, as a
 * definition takes in every one. It looks at the last line alone, as it's
 * asked again at every line of an item's words.
 *
 * @param raw - The block as written.
 * @returns Whether its last line is empty.
 */
function endsInEmptyLine(raw: string): boolean {
  const end = raw.endsWith('\n') ? raw.length - 1 : raw.length;
  return /^[ \t]*$/.test(raw.slice(raw.lastIndexOf('\n', end - 1) + 1, end));
}

/** The lists the reader reads. */
const LISTS = new Set(['list', 'taskList']);

/**
 * Whether the blocks marked read leave something open that a container right
 * under them breaks into ({@link ReaderPlace}), as the last one does when
 * it's words (marked's `paragraph`, or `text` in a list item, either of which
 * takes in a single line end after them) or a definition with no empty line
 * after it ({@link endsInEmptyLine}), or code indented by four spaces (which
 * stays open across empty lines, which the block takes in, `indentedCodeAt`).
 * Such code
 * whose only line ended a list or a quotation (a list is still open after
 * empty lines, a quotation isn't) leaves nothing open: micromark takes that
 * line as one the list or quotation may have gone on in (a lazy line), where
 * code ends at the line's end; on any later line it's code like any other.
 *
 * @param blocks - The blocks read so far, in the same item or text.
 * @returns Whether they do.
 */
function leavesOpen(blocks: readonly BlockRead[]): boolean {
  const block = blocks.at(-1);
  const before = blocks.at(-2);
  // The list the block came after, with or without empty lines between (marked reads those as one block).
  const list = before?.type === 'space' ? blocks.at(-3) : before;
  switch (block?.type) {
    case 'text':
    case 'paragraph':
    case 'def':
      return !endsInEmptyLine(block.raw);
    case 'code':
      return (
        block.codeBlockStyle === 'indented' &&
        (block.raw.trimEnd().includes('\n') ||
          !(before?.type === 'blockquote' || LISTS.has(list?.type ?? '')))
      );
    default:
      return false;
  }
}

/**
 * Whether a list starting here may not start where it breaks into something
 * ({@link ReaderPlace}), as CommonMark reads it: only a list that starts at
 * 1, written `1` (`01` isn't, to micromark), and whose first item isn't empty
 * may break into a paragraph's lines; any other is more of its words
 * (`- a⏎  2. b` is "a", a line break and "2. b"). marked read it as a list,
 * where the server shows text.
 *
 * @param src - The text left to read, from the list's start.
 * @returns Whether it may not.
 */
function mayNotInterrupt(src: string): boolean {
  // Words after a space or tab, as CommonMark counts them: a no-break space is a word too.
  const start = /^ {0,3}(?:[*+-]|(\d{1,9})[.)])([ \t]+[^ \t\n])?/.exec(src);
  if (start === null) {
    return false;
  }
  const [, number, words] = start;
  return words === undefined || (number !== undefined && number !== '1');
}

/** A link defined below the text, up to its label's end: the label as written. */
const DEFINITION_LABEL = /^ {0,3}\[((?:\\[\s\S]|[^[\]\\])+)\]/;

/** What the content the reader is reading belongs to. */
interface ReaderContainer {
  /** Whether it's a list item's or a quotation's, whose tabs that count are spaces (`withTabsAsSpaces`). */
  inside: boolean;
  /**
   * Whether another list item follows it: it's an item's, or that of a
   * quotation or a list the item ends with. A block of code that isn't closed
   * there holds an empty line at its end ({@link fencedCodeAt}).
   */
  itemFollows: boolean;
}

/** A text of its own. */
const NO_CONTAINER: ReaderContainer = { inside: false, itemFollows: false };

/** What the content the reader is reading belongs to, changed only by {@link readInContainer}. */
let container = NO_CONTAINER;

/**
 * Reads the content of a list item or a quotation, and puts back what the
 * reader was reading also when that fails (a text nested too deep does):
 * every editor shares the reader.
 *
 * @param itemFollows - Whether another list item follows the content.
 * @param read - Reads the content.
 * @returns What was read.
 */
function readInContainer<Read>(itemFollows: boolean, read: () => Read): Read {
  const around = container;
  container = { inside: true, itemFollows };
  try {
    return read();
  } finally {
    container = around;
  }
}

/** Whether the Markdown reader was given the editor's rules (once is enough: all editors share it). */
let readerIsSetUp = false;

/**
 * marked's rule for a task in a list, in the editor's reader: one that never
 * matches, so marked takes no box off an item; the reader decides which
 * items are tasks by the server's rule ({@link readList}).
 */
const NO_TASKS = /(?!)/;

/** marked's rule for a list item that ends a paragraph's words: a bullet or `1.`, then a space or tab. */
const ITEM_ENDING_WORDS = ' {0,3}(?:[*+-]|1[.)])[ \\t]';

/**
 * The same, as CommonMark has it: only an item with words after its marker
 * ends a paragraph's words; an empty one is more of them (`a⏎1. ` is the
 * words "a" and "1.").
 */
const ITEM_WITH_WORDS_ENDING_WORDS = ` {0,3}(?:[*+-]|1[.)])[ \\t]+[^ \\t\\n${LAZY_JOIN}]`;

/** The start of a table's delimiter row in marked's rules for a table and for a paragraph, which one ends. */
const DELIMITER_ROW_STARTS = '\\n {0,3}((?:\\| *)?:?-+:?';

/**
 * The same, but not where the row starts a list item, as CommonMark has it:
 * a line is first looked at for the blocks it starts, so `a⏎- |` is the words
 * "a" and a list whose item is "|", where marked made a table of them.
 */
const DELIMITER_ROW_STARTS_NO_ITEM = `\\n(?! {0,3}- +\\|)${DELIMITER_ROW_STARTS.slice(2)}`;

/** marked's rules the reader changes, each with the reader's ({@link changedRule}). */
const changedRules = new WeakMap<RegExp, RegExp>();

/**
 * One of marked's rules with parts of it changed, made once.
 *
 * @param rule - marked's rule.
 * @param changes - Each part of its source, and what comes in its place.
 * @returns The reader's.
 */
function changedRule(rule: RegExp, changes: readonly (readonly [string, string])[]): RegExp {
  let ours = changedRules.get(rule);
  if (ours === undefined) {
    const source = changes.reduce(
      (changed, [from, to]) => changed.replace(from, () => to),
      rule.source,
    );
    ours = new RegExp(source, rule.flags);
    changedRules.set(rule, ours);
  }
  return ours;
}

/** The change to marked's rules that lets a fence break in on the text's last line too. */
const FENCE_ON_LAST_LINE = [FENCE_BEFORE_LINE_BREAK, FENCE_BEFORE_LINE_END] as const;

/** The change to marked's rule for a paragraph that ends it at a blank line of tabs too, not only of spaces. */
const PARAGRAPH_ENDS_AT_TABS = ['| +\\n)', '|[ \\t]+\\n)'] as const;

/** The same change to its rule for a table. */
const TABLE_ENDS_AT_TABS = ['(?! *\\n|', '(?![ \\t]*\\n|'] as const;

/**
 * marked's rule for a paragraph, with an empty list item no end to its words
 * ({@link ITEM_WITH_WORDS_ENDING_WORDS}), but a fence on its last line
 * ({@link FENCE_ON_LAST_LINE}) and a line of only tabs
 * ({@link PARAGRAPH_ENDS_AT_TABS}) one. Where a table ends its words is found
 * apart ({@link tableStartIn}): marked's rule ended them at any line over a
 * row of dashes, also one with other cells, and looked through all the rows
 * after it at each.
 *
 * @param rule - marked's rule.
 * @param table - marked's rule for a table, which the one for a paragraph holds.
 * @returns The reader's.
 */
const paragraphRule = (rule: RegExp, table: RegExp) =>
  changedRule(rule, [
    [`|${table.source.replace(/^\^/, '')}`, ''],
    [ITEM_ENDING_WORDS, ITEM_WITH_WORDS_ENDING_WORDS],
    FENCE_ON_LAST_LINE,
    PARAGRAPH_ENDS_AT_TABS,
  ]);

/**
 * marked's rule for a table, whose delimiter row starts no list item
 * ({@link DELIMITER_ROW_STARTS_NO_ITEM}), and which ends at a fence, also one
 * on the text's last line ({@link FENCE_ON_LAST_LINE}), and at a line of only
 * tabs ({@link TABLE_ENDS_AT_TABS}).
 *
 * @param rule - marked's rule.
 * @returns The reader's.
 */
const tableRule = (rule: RegExp) =>
  changedRule(rule, [
    [DELIMITER_ROW_STARTS, DELIMITER_ROW_STARTS_NO_ITEM],
    FENCE_ON_LAST_LINE,
    TABLE_ENDS_AT_TABS,
  ]);

/** The start of an address written out: `www.`, `http://` or `https://`, in capitals or not. */
const WRITTEN_ADDRESS_START = /^(?:www\.|https?:\/\/)/i;

/**
 * The text from the place the reader is at on, noted at every place: marked
 * hands what cuts its text ({@link NEXT_RUN_CUT}) only what comes after the
 * first character.
 */
let placeInUse = '';

/** Whether the reader is reading ahead for {@link plainTextLength}, when it reads no address itself. */
let readingAhead = false;

/**
 * How many `[` are open before the pieces the reader is reading: where it
 * reads ahead from an address ({@link addressTextRun}), or inside emphasis or
 * strikethrough, whose text marked reads apart, where micromark reads the
 * brackets of the whole run before its marks ({@link withBracketsAround}).
 */
let bracketDepthBefore = 0;

/** An address or email address later in a word, which micromark may read ({@link plainTextLength}). */
const LATER_ADDRESS = /www\.|https?:\/\/|@/i;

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
 * own pass looks for an address. The text from the word on is read ahead
 * with marked's own rules, past the word's end (a link's text may hold a
 * space: `http://l.[ ]()` ends the piece at its `[`), an address in it read
 * as text (the reader hands its start over as text meanwhile), as it is to
 * remark, except where micromark would read one, which ends the piece
 * whether it links or not, as an email address does: no further than
 * {@link READ_AHEAD_LIMIT}.
 *
 * @param word - The word.
 * @param read - Reads a text into marked's pieces (the reader's own `inlineTokens`).
 * @param ahead - The text from the word on, of which the word is the start.
 * @returns The length of its plain text from its start.
 */
function plainTextLength(
  word: string,
  read: (text: string) => readonly { type: string; raw: string; text?: string }[],
  ahead: string,
): number {
  readingAhead = true;
  let pieces: readonly { type: string; raw: string; text?: string }[];
  try {
    pieces = read(ahead.slice(0, READ_AHEAD_LIMIT));
  } finally {
    readingAhead = false;
  }
  let length = 0;
  for (const piece of pieces) {
    if (piece.type !== 'text' && piece.type !== 'escape') {
      return Math.min(length, word.length);
    }
    length += piece.raw.length;
  }
  // Plain as far as it was read: an address longer than that is taken to run on.
  return length >= READ_AHEAD_LIMIT ? word.length : Math.min(length, word.length);
}

/** A backslash before an ASCII punctuation character, which escapes it. */
const ESCAPED_PUNCTUATION = /\\([!-/:-@[-`{-~])/g;

/** A piece marked has read, as {@link insideOpenBracket} looks at it. */
interface BracketPiece {
  /** What kind of piece it is. */
  type: string;
  /** It as written. */
  raw: string;
  /** The pieces inside it (emphasis, say). */
  tokens?: readonly BracketPiece[];
  /** Whether it's an address written out (`addressWrittenOut`). */
  writtenOut?: boolean;
  /** Whether micromark read that address, as one piece. */
  micromark?: boolean;
}

/** The pieces whose plain text inside counts for square brackets: emphasis, strong and struck-through text. */
const FORMATTING = new Set(['em', 'strong', 'del']);

/**
 * How deep in square brackets a piece leaves the text, counting its plain
 * text only (a `[` in code, in a link or escaped opens nothing), also inside
 * emphasis, strong and struck-through text. An address written out that
 * only remark's pass links (inside an open bracket, say) counts as plain
 * text too: micromark has read its square brackets as text, where an
 * escaped one is none (`www.\[`).
 *
 * @param piece - The piece.
 * @param depth - How deep the text is before it.
 * @returns How deep it is after it.
 */
function plainBracketDepth(piece: BracketPiece, depth: number): number {
  if (piece.type === 'text') {
    return bracketDepth(piece.raw, depth);
  }
  if (piece.writtenOut === true && piece.micromark !== true) {
    return bracketDepth(piece.raw.replace(ESCAPED_PUNCTUATION, '..'), depth);
  }
  if (FORMATTING.has(piece.type)) {
    return (piece.tokens ?? []).reduce((inside, child) => plainBracketDepth(child, inside), depth);
  }
  return depth;
}

/**
 * The run of text the reader reads now (the pieces read so far, which name
 * it), noted at every place: marked hands its emphasis readers no more.
 */
let runInUse: readonly BracketPiece[] | null = null;

/** Each run of text's whole text, noted at its start, so the run's links are found from it. */
const runTexts = new WeakMap<object, string>();

/**
 * For each run of pieces the reader is reading, how far they're read for
 * {@link insideOpenBracket}: how many pieces and how deep in square brackets
 * they leave it, and of the last piece, which may still grow (marked adds the
 * next text to it), which one it was, how much of it was read and how deep
 * that leaves it. So a run is read once, however often it's asked about (at
 * every mark of emphasis, at every address).
 */
const bracketsRead = new WeakMap<
  object,
  {
    read: number;
    depth: number;
    last: BracketPiece | undefined;
    lastRead: number;
    lastDepth: number;
  }
>();

/**
 * How many `[` read before this point in the same run of text are still
 * open ({@link insideOpenBracket}), read on from where the run was read to
 * before ({@link bracketsRead}).
 *
 * @param tokens - What was read before, in the same run of formatting.
 * @param depth - How many were open before the run ({@link bracketDepthBefore}).
 * @returns How many are open.
 */
function openBracketDepth(tokens: readonly BracketPiece[], depth: number): number {
  const known = bracketsRead.get(tokens);
  let read = known?.read ?? 0;
  let readTo = known?.depth ?? depth;
  let open = readTo;
  let lastRead = 0;
  for (let index = read; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token !== undefined) {
      // Text marked has added to since: only what was added is read.
      const grown = token === known?.last && token.raw.length >= known.lastRead;
      open =
        token.type === 'text' && grown
          ? bracketDepth(token.raw.slice(known.lastRead), known.lastDepth)
          : plainBracketDepth(token, open);
      if (index < tokens.length - 1) {
        read = index + 1;
        readTo = open;
      } else {
        lastRead = token.raw.length;
      }
    }
  }
  bracketsRead.set(tokens, {
    read,
    depth: readTo,
    last: tokens.at(-1),
    lastRead,
    lastDepth: open,
  });
  return open;
}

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
  return openBracketDepth(tokens, bracketDepthBefore) > 0;
}

/**
 * Where a run of text is cut so that what comes after it can be read (the
 * first group): before the next `www.`, which marked's own text reads past in
 * capitals; before a `:`, which it also reads past unless an address with a
 * scheme starts there; before an `@`, or the email address it's in
 * ({@link emailAddressEnd}); and before an `&`, which may start a character
 * reference. The search ends at the first of these, or at a character that
 * always ends marked's text (a mark of formatting, an escape, a link, code or
 * a line break), so it never looks further than the run goes.
 */
const NEXT_RUN_CUT = /([wW][wW][wW]\.|[:@&])|[\\<![`*~_\n]/;

/**
 * The `~` or backticks a run of text starts with, which marked reads in one
 * go with the text after them (`~~WWW.adiutor.dev`), and with each other, so
 * a run is also cut where one follows the other (code in ``~~`c` ``).
 */
const RUN_START_MARKS = /^(?:~+|`+)/;

/**
 * The link an address written out is read as, or nothing where the server
 * finds none.
 *
 * @param src - The text from the address on.
 * @param found - The address as the server finds it, or `null`.
 * @returns The link, or nothing.
 */
function addressToken(src: string, found: FoundAddress | null) {
  if (found === null) {
    return undefined;
  }
  const written = src.slice(0, found.end);
  return {
    type: 'link',
    raw: written,
    text: found.text,
    href: found.href,
    writtenOut: true,
    micromark: found.micromark === true,
    tokens: [{ type: 'text', raw: written, text: found.text }],
  };
}

/**
 * A character reference read as the server reads it ({@link referenceAt}),
 * handed over as numeric references ({@link asNumericReferences}), or
 * nothing where none starts.
 *
 * @param src - The text from here on.
 * @returns The reference's character, or nothing.
 */
function referenceToken(src: string) {
  const reference = referenceAt(src);
  return reference === null
    ? undefined
    : { type: 'text', raw: reference.written, text: asNumericReferences(reference.character) };
}

/** A link defined below the text, as the reader holds it. */
interface Definition {
  /** Its address, as marked read it. */
  href: string;
  /** Its title, if any. */
  title?: string | null;
}

/**
 * The whitespace CommonMark takes for part of a definition's address or
 * title (anything but a space, a tab or a line ending: a no-break space,
 * say), where marked's rule ends them.
 */
const DEFINITION_SPACES =
  '\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';

/** The first of the characters that stand in for {@link DEFINITION_SPACES} while marked reads a definition. */
const SPACE_STAND_IN = 0xe100;

/** One of {@link DEFINITION_SPACES}. */
const DEFINITION_SPACE = new RegExp(`[${DEFINITION_SPACES}]`, 'g');

/** One of the characters that stand in for them. */
const SPACE_STAND_INS = new RegExp(
  `[${String.fromCharCode(SPACE_STAND_IN)}-${String.fromCharCode(SPACE_STAND_IN + DEFINITION_SPACES.length - 1)}]`,
  'g',
);

/** Whether a text holds one of {@link DEFINITION_SPACES}. */
const HAS_DEFINITION_SPACE = new RegExp(DEFINITION_SPACE.source);

/** Whether a text holds one of the characters that stand in for them. */
const HAS_STAND_IN = new RegExp(SPACE_STAND_INS.source);

/**
 * How much of what's left to read a definition is looked for in with
 * {@link DEFINITION_SPACES} in it: far more than a label (999 characters at
 * most), an address and a title take.
 */
const DEFINITION_WINDOW = 8192;

/**
 * Puts the whitespace of {@link DEFINITION_SPACES} back in a text read with
 * stand-ins for it.
 *
 * @param text - The text.
 * @returns It with its whitespace.
 */
const withDefinitionSpaces = (text: string) =>
  text.replace(SPACE_STAND_INS, (standIn) =>
    DEFINITION_SPACES.charAt(standIn.charCodeAt(0) - SPACE_STAND_IN),
  );

/**
 * For the links defined below each text (marked's own record of them), each
 * definition the server takes ({@link definitionResource}: the first of its
 * label), by its label as compared ({@link definitionKey}): its address and
 * title as written, which marked doesn't keep, and as read. Marked keeps
 * definitions CommonMark refuses too (`[r]: (`), and the first of a label
 * even where the server takes a later one.
 */
const definitionsWritten = new WeakMap<
  object,
  Map<string, { destination: string; title: string | null; read: Definition }>
>();

/**
 * A label of a link defined below the text, as the server compares them
 * (micromark's `normalizeIdentifier`): spaces, tabs and line breaks as one
 * space, none at its ends, and letters in any case alike. A no-break space
 * is a character of its own. The reader keys its definitions so too (its
 * `def` tokenizer); marked took any whitespace for a space.
 *
 * @param label - The label, as written.
 * @returns The label as compared.
 */
const definitionKey = (label: string) =>
  label
    .replace(/[\t\n\r ]+/g, ' ')
    .replace(/^ | $/g, '')
    .toLowerCase()
    .toUpperCase();

/** The links and images a run of text writes with square brackets, as the reader keeps them. */
interface BracketRun extends ReadRun {
  /** The run's length when they were found: later places are read from the end. */
  length: number;
  /** The links defined below the text, by their label as compared ({@link definitionKey}). */
  definitions: Map<string, Definition>;
}

/**
 * For each run of text the reader reads, the links and images written with
 * square brackets in it ({@link bracketRun}).
 */
const bracketLinksRead = new WeakMap<object, BracketRun>();

/** A backslash before a square bracket, which marked takes out of a link's text. */
const ESCAPED_BRACKET = /\\([[\]])/g;

/**
 * How long an image's description may be for the reader to read its pieces
 * ({@link shownText}): far beyond any description someone writes, so that
 * images inside images, which marked never read, cost no more than the
 * text's length. A longer one shows its text as written, its references read.
 */
const DESCRIPTION_READ_LIMIT = 1000;

/** The spaces and tabs the later lines of an image as written start with, which show nothing. */
const IMAGE_LINE_INDENTS = /(?<=\n)[ \t]+/g;

/** A line break as Markdown writes one (two spaces or a backslash before the line's end). */
const HARD_BREAK = /^(?: {2,}|\\)\n/;

/** A piece of a line as the reader hands it over, for {@link shownText}. */
interface ShownPiece {
  /** What kind of piece it is. */
  type: string;
  /** It as written. */
  raw: string;
  /** Its text. */
  text?: string;
  /** The pieces inside it (emphasis, a link's text). */
  tokens?: readonly ShownPiece[];
  /** An image's description, as the server shows it. */
  description?: string;
}

/**
 * The text a piece of a line shows as an image's description, as the
 * server makes it (mdast's `toString`): its words with references and
 * escapes read, without formatting, code by its code, a link by its text, an
 * image inside by its own description, a line end as a line end and a
 * written line break as nothing. Marked handed over the description as it
 * was written, so `![a *b* [c](d)](e)` showed "a *b* [c](d)" where readers
 * see "a b c".
 *
 * @param pieces - The pieces of the description, as the reader read them.
 * @returns The text.
 */
function shownText(pieces: readonly ShownPiece[]): string {
  return pieces
    .map((piece) => {
      if (piece.description !== undefined) {
        return piece.description;
      }
      if (piece.type === 'codespan' || piece.type === 'escape') {
        return piece.text ?? '';
      }
      if (piece.type === 'br') {
        return HARD_BREAK.test(piece.raw) ? '' : '\n';
      }
      return piece.tokens ? shownText(piece.tokens) : decodeHtmlEntities(piece.text ?? '');
    })
    .join('');
}

/** A line ending at the end of a link's text, spaces after it and all. */
const LINE_END_AT_END = /\n[\t ]*$/;

/**
 * What a link's text is read with after a line ending at its end
 * ({@link readInLink}): a character for private use, which no keyboard types.
 */
const AFTER_LINE_END = '\uE004';

/**
 * Reads the text of a link or an image into its pieces, as marked reads one:
 * as inside a link, where it reads no address written out. A line ending at
 * its end is a line break, as the server reads it (the `]` comes after it),
 * where marked reads none at the end of what it reads: it's read with a
 * character after it ({@link AFTER_LINE_END}), whose piece is then left out.
 *
 * @param lexer - The reader's lexer.
 * @param lexer.state - What it's reading inside.
 * @param lexer.state.inLink - Whether it's reading a link's text.
 * @param lexer.inlineTokens - Reads a text into its pieces.
 * @param label - The text, as written.
 * @template Piece - A piece as the reader hands it over.
 * @returns Its pieces.
 */
function readInLink<Piece extends { raw: string }>(
  lexer: { state: { inLink: boolean }; inlineTokens: (text: string) => Piece[] },
  label: string,
): Piece[] {
  const { state } = lexer;
  const wasInLink = state.inLink;
  state.inLink = true;
  try {
    const lineEnd = LINE_END_AT_END.exec(label);
    // A text that's only a line ending stays one, so the link keeps a character to be on.
    if (
      lineEnd === null ||
      !label.slice(0, lineEnd.index).trim() ||
      label.includes(AFTER_LINE_END)
    ) {
      return lexer.inlineTokens(label);
    }
    const pieces = lexer.inlineTokens(`${label.slice(0, lineEnd.index)}\n${AFTER_LINE_END}`);
    return pieces.at(-1)?.raw === AFTER_LINE_END ? pieces.slice(0, -1) : lexer.inlineTokens(label);
  } finally {
    state.inLink = wasInLink;
  }
}

/**
 * How deep formatting may be nested, as deep as the server shows a text
 * formatted (`MAX_NESTING` in `tree.ts`; it shows one nested deeper as plain
 * text). Each level calls the reader again, so a text nested a thousand deep
 * would overflow the stack.
 */
const FORMATTING_NESTING_LIMIT = 100;

/** How deep in formatting the reader is. */
let formattingNesting = 0;

/**
 * Reads emphasis or strikethrough with the `[` still open where it starts
 * counted inside it ({@link bracketDepthBefore}): in `[ a ~~http://b~~`
 * micromark takes no address, as the `[` is open. How deep it's nested is
 * counted too ({@link formattingNesting}).
 *
 * @param read - Reads it.
 * @returns What it read.
 */
function withBracketsAround<Read>(read: () => Read): Read {
  const outside = bracketDepthBefore;
  const pieces = runInUse;
  formattingNesting += 1;
  bracketDepthBefore = pieces === null ? outside : openBracketDepth(pieces, outside);
  try {
    return read();
  } finally {
    bracketDepthBefore = outside;
    runInUse = pieces;
    formattingNesting -= 1;
  }
}

/**
 * The links and images a run of text writes with square brackets
 * ({@link readRun}), found once, from the run's whole text when it's
 * known ({@link runTexts}), with the links defined below the text.
 *
 * @param lexer - The reader's lexer.
 * @param lexer.state - What it's reading inside.
 * @param lexer.state.inLink - Whether it's reading a link's text, where no address is read (nor
 *   in a word read ahead for remark's pass, {@link readingAhead}).
 * @param lexer.tokens - The text's pieces so far.
 * @param lexer.tokens.links - The links defined below the text, as marked keeps them (the
 *   key to the ones the server takes, {@link definitionsWritten}).
 * @param tokens - The run's pieces read so far, which name it.
 * @param src - The text from here on, which the run is read from when its whole text isn't known.
 * @returns The run's links and images, its length when they were found, and its definitions.
 */
function bracketRun(
  lexer: { state: { inLink: boolean }; tokens: { links: Record<string, Definition> } },
  tokens: object,
  src: string,
): BracketRun {
  const known = bracketLinksRead.get(tokens);
  if (known !== undefined && known.length >= src.length) {
    return known;
  }
  const whole = runTexts.get(tokens);
  const text = whole !== undefined && whole.length >= src.length ? whole : src;
  // Only the definitions the server takes: a link to one it refuses would go elsewhere.
  const definitions = new Map<string, Definition>(
    [...(definitionsWritten.get(lexer.tokens.links) ?? [])].map(([key, { read }]) => [key, read]),
  );
  const read = readRun(
    text,
    (label) => definitions.size > 0 && definitions.has(definitionKey(label)),
    // Reading ahead, the word is one micromark reads no address in (remark's piece of text).
    lexer.state.inLink || readingAhead,
    bracketDepthBefore,
  );
  const run = { ...read, length: text.length, definitions };
  bracketLinksRead.set(tokens, run);
  return run;
}

/** For each run's links and images, where they start, in order ({@link nextLinkAt}). */
const linkStartsRead = new WeakMap<BracketRun, number[]>();

/**
 * Where the first link or image of a run starts at or after a place.
 *
 * @param run - The run's links and images.
 * @param from - The place, in the run.
 * @returns Where it starts, or `Infinity` where none does.
 */
function nextLinkAt(run: BracketRun, from: number): number {
  let starts = linkStartsRead.get(run);
  if (starts === undefined) {
    starts = [...run.links.keys()].sort((a, b) => a - b);
    linkStartsRead.set(run, starts);
  }
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if ((starts[middle] ?? Infinity) < from) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return starts[low] ?? Infinity;
}

/**
 * For each run of text, the formatting the server makes in it
 * ({@link formattingOf}), and the run's text with the marks that are none
 * hidden where there's too much to pair.
 */
const formattingRead = new WeakMap<
  object,
  { found: ReadonlyMap<number, Formatting>; masked?: undefined } | { found: null; masked: string }
>();

/**
 * The formatting the server makes in a run of text ({@link formattingIn}),
 * found once for the whole run: CommonMark reads links, code and addresses
 * before formatting, so the marks in them are hidden first
 * ({@link withMarksHidden}).
 *
 * @param lexer - The reader's lexer.
 * @param lexer.state - What it's reading inside.
 * @param lexer.state.inLink - Whether it's reading a link's text.
 * @param lexer.tokens - What it read of the whole text.
 * @param lexer.tokens.links - The links defined below the text.
 * @param tokens - The run's pieces read so far, which name it.
 * @param whole - The run's text.
 * @returns The formatting, or the text with those marks hidden where there's too much to pair.
 */
function formattingOf(
  lexer: { state: { inLink: boolean }; tokens: { links: Record<string, Definition> } },
  tokens: object,
  whole: string,
) {
  let read = formattingRead.get(tokens);
  if (read === undefined) {
    const masked = withMarksHidden(whole, bracketRun(lexer, tokens, whole).hidden);
    const found = formattingIn(whole, masked, lexer.state.inLink);
    read = found === null ? { found, masked } : { found };
    formattingRead.set(tokens, read);
  }
  return read;
}

/**
 * The formatting whose text the reader is about to read, as a run of its
 * own: where that text starts in the run around it, that run, its text, and
 * the formatting in it. Micromark pairs the marks of the whole run, so
 * what's inside isn't paired anew ({@link noteRun}).
 */
let readingInside: {
  at: number;
  run: object;
  around: string;
  found: ReadonlyMap<number, Formatting>;
} | null = null;

/**
 * For each run of text inside formatting, what comes after it in the runs
 * around it, as far as an address is read.
 */
const textAfterRun = new WeakMap<object, string>();

/**
 * Notes a run of text at its start: its whole text ({@link runTexts}), and,
 * inside formatting, the formatting the server makes in it as part of the run
 * around it and what comes after it there (its closing marks and on), which
 * tells micromark where an address at its end ends.
 *
 * @param tokens - The run's pieces, which name it.
 * @param src - Its text.
 */
function noteRun(tokens: object, src: string) {
  runTexts.set(tokens, src);
  const inside = readingInside;
  readingInside = null;
  if (inside?.around.startsWith(src, inside.at) === true) {
    const end = inside.at + src.length;
    const after = inside.around.slice(end, end + ADDRESS_SCAN_LIMIT);
    textAfterRun.set(
      tokens,
      after.length < ADDRESS_SCAN_LIMIT ? after + (textAfterRun.get(inside.run) ?? '') : after,
    );
    const found = [...inside.found.values()]
      .filter((part) => part.start >= inside.at && part.end <= end)
      .map((part) => ({ ...part, start: part.start - inside.at, end: part.end - inside.at }));
    formattingRead.set(tokens, { found: new Map(found.map((part) => [part.start, part])) });
  }
}

/**
 * Whether formatting is italics or bold.
 *
 * @param type - What it is.
 * @returns Whether it is.
 */
const isEmphasis = (type: Formatting['type']): type is 'em' | 'strong' => type !== 'del';

/**
 * Whether formatting is strikethrough.
 *
 * @param type - What it is.
 * @returns Whether it is.
 */
const isStrikethrough = (type: Formatting['type']): type is 'del' => type === 'del';

/**
 * Reads the italics, bold or struck-through text that starts here, where
 * the server makes some ({@link formattingOf}), at most
 * {@link FORMATTING_NESTING_LIMIT} deep. A text with too many marks to pair is
 * read by marked's own rule, with the same parts of it hidden.
 *
 * @param lexer - The reader's lexer.
 * @param lexer.state - What it's reading inside.
 * @param lexer.state.inLink - Whether it's reading a link's text.
 * @param lexer.tokens - What it read of the whole text.
 * @param lexer.tokens.links - The links defined below the text.
 * @param lexer.inlineTokens - Reads a text into pieces.
 * @param src - The text from here on.
 * @param isType - Whether formatting is of the kind that's read.
 * @param readByMarked - Reads it by marked's own rule, from the run's text with parts hidden.
 * @template Type - The kinds of formatting that are read.
 * @template Piece - A piece as the reader hands it over.
 * @template Read - What marked's own rule reads.
 * @returns The formatting, or nothing where none starts.
 */
function formattingToken<Type extends Formatting['type'], Piece, Read>(
  lexer: {
    state: { inLink: boolean };
    tokens: { links: Record<string, Definition> };
    inlineTokens: (text: string) => Piece[];
  },
  src: string,
  isType: (type: Formatting['type']) => type is Type,
  readByMarked: (masked: string) => Read,
) {
  const run = runInUse;
  const whole = run === null ? undefined : runTexts.get(run);
  // Every run is noted by now, at its first place.
  if (run === null || whole === undefined || formattingNesting === FORMATTING_NESTING_LIMIT) {
    return undefined;
  }
  const { found, masked } = formattingOf(lexer, run, whole);
  if (found === null) {
    return withBracketsAround(() => readByMarked(masked));
  }
  const formatting = found.get(whole.length - src.length);
  if (formatting === undefined || !isType(formatting.type)) {
    return undefined;
  }
  const { type, start, end, marks } = formatting;
  const raw = src.slice(0, end - start);
  const text = raw.slice(marks, -marks);
  return withBracketsAround(() => {
    readingInside = { at: start + marks, run, around: whole, found };
    try {
      return { type, raw, text, tokens: lexer.inlineTokens(text) };
    } finally {
      readingInside = null;
    }
  });
}

/**
 * How much of a word an address starts is the server's one piece of text,
 * where remark's pass looks for it: up to a link, an image or formatting of
 * the run ({@link bracketRun}, {@link formattingOf}, read from the whole run,
 * so one longer than the reading ahead counts too, and an address after it
 * keeps its marks), and up to what else ends it ({@link plainTextLength}).
 *
 * @param lexer - The reader's lexer.
 * @param lexer.state - What it's reading inside.
 * @param lexer.state.inLink - Whether it's reading a link's text.
 * @param lexer.tokens - What it read of the whole text.
 * @param lexer.tokens.links - The links defined below the text.
 * @param lexer.inlineTokens - Reads a text into pieces.
 * @param tokens - What was read before the address in the same run, which names the run.
 * @param src - The text from the address on.
 * @param word - The word it starts.
 * @returns The length of the word's plain text.
 */
function addressTextRun(
  lexer: {
    state: { inLink: boolean };
    tokens: { links: Record<string, Definition> };
    inlineTokens: (text: string) => { type: string; raw: string; text?: string }[];
  },
  tokens: readonly BracketPiece[],
  src: string,
  word: string,
): number {
  if (!MAY_FORMAT.test(word) && !LATER_ADDRESS.test(word.slice(1))) {
    return word.length;
  }
  const whole = runTexts.get(tokens) ?? src;
  const here = whole.length - src.length;
  const { found } = formattingOf(lexer, tokens, whole);
  const after = src.length < READ_AHEAD_LIMIT ? (textAfterRun.get(tokens) ?? '') : '';
  const outside = bracketDepthBefore;
  bracketDepthBefore = openBracketDepth(tokens, outside);
  readingInside = found && { at: here, run: tokens, around: whole + after, found };
  let plain: number;
  try {
    plain = plainTextLength(word, (ahead) => lexer.inlineTokens(ahead), src + after);
  } finally {
    bracketDepthBefore = outside;
    readingInside = null;
  }
  found?.forEach(({ start }) => {
    plain = start >= here ? Math.min(plain, start - here) : plain;
  });
  return word.slice(0, plain).includes('[')
    ? Math.min(plain, nextLinkAt(bracketRun(lexer, tokens, src), here) - here)
    : plain;
}

/** The tokenizers the editor's reader gives marked. */
type ReaderTokenizers = NonNullable<Parameters<typeof sharedMarked.use>[number]['tokenizer']>;

/** marked's tokenizer, as the editor's reader's own run on it. */
type MarkedTokenizer = ThisParameterType<NonNullable<ReaderTokenizers['list']>>;

/** marked's own lexer. */
type MarkedLexer = MarkedTokenizer['lexer'];

/** The blocks marked's lexer reads into. */
type LexedBlocks = NonNullable<Parameters<MarkedLexer['blockTokens']>[1]>;

/** A block, or a piece of a block, the Markdown reader reads. */
type ReaderBlock = ReturnType<typeof sharedMarked.lexer>[number];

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
 * character, {@link CHARACTER_SPACE}).
 */
const BREAK_BEFORE_SPACES_LINE = /^(?: *|\\)\n[ \t]*(?=[^\S\n \t])/;

/** marked's own list reader, run with the tokenizer reading a text. */
let markedList: ((this: MarkedTokenizer, src: string) => MarkedList | undefined) | null = null;

/**
 * Gives marked's tokenizer the reader's rules, once for each lexer (which
 * hands it marked's own): a list starts as CommonMark has it
 * ({@link LIST_START}), an item ends at a heading CommonMark reads
 * ({@link headingStartEndingAnItem}) and at every thematic break it reads
 * ({@link breakEndingAnItem}), marked marks no tasks ({@link NO_TASKS}), an
 * empty list item doesn't end a paragraph ({@link paragraphRule}), and a row of
 * dashes that starts a list item makes no table ({@link tableRule}).
 *
 * @param tokenizer - The tokenizer.
 */
function giveReaderRules(tokenizer: MarkedTokenizer): void {
  const { rules } = tokenizer;
  if (rules.other.headingBeginRegex === headingStartEndingAnItem) {
    return;
  }
  Object.assign(tokenizer, {
    rules: {
      ...rules,
      block: {
        ...rules.block,
        list: LIST_START,
        paragraph: paragraphRule(rules.block.paragraph, rules.block.table),
        table: tableRule(rules.block.table),
      },
      other: {
        ...rules.other,
        headingBeginRegex: headingStartEndingAnItem,
        hrRegex: breakEndingAnItem,
        listIsTask: NO_TASKS,
      },
    },
  });
}

/**
 * A list with its items' lines as marked's own list reader takes them, their
 * blocks not read yet: the reader is lent a lexer that reads none, so each
 * item's can be read from its text as written ({@link readList}).
 *
 * @param tokenizer - The tokenizer reading the text.
 * @param src - The text from the list's start.
 * @returns The list, or nothing where none starts.
 */
function linesOfList(tokenizer: MarkedTokenizer, src: string): MarkedList | undefined {
  const { lexer } = tokenizer;
  const { top } = lexer.state;
  Object.defineProperty(lexer, 'blockTokens', {
    configurable: true,
    /**
     * Reads none of an item's blocks.
     *
     * @param _text - The item's text.
     * @param blocks - Where its blocks go.
     * @returns Where its blocks go.
     */
    value: (_text: string, blocks: LexedBlocks): LexedBlocks => blocks,
  });
  try {
    markedList ??= new sharedMarked.Tokenizer().list;
    return markedList.call(tokenizer, src);
  } finally {
    Reflect.deleteProperty(lexer, 'blockTokens');
    // marked says it reads an item's blocks, and its own reader of them says so no longer.
    lexer.state.top = top;
  }
}

/**
 * Reads a list's items into their blocks. Whether blank lines stand between
 * them (a loose list) is left out: the editor holds an item's words as
 * paragraphs either way. The lexer is left reading at the level it was:
 * marked's reader of blocks ends taking what follows for the top level, so
 * words after a list inside an item were read as the text's own paragraphs,
 * which end at a tag (`- a⏎  - b⏎  # h⏎  c⏎  <div>`).
 *
 * @param lexer - The Markdown reader's lexer.
 * @param list - The list, its items' blocks not read yet, changed in place.
 * @param endsContent - Whether nothing comes after the list in what it's in.
 */
function readItems(lexer: MarkedLexer, list: MarkedList, endsContent: boolean): void {
  const { state } = lexer;
  const { top } = state;
  const followed = endsContent && container.itemFollows;
  list.items.forEach((item, index) => {
    state.top = false;
    readInContainer(index < list.items.length - 1 || followed, () =>
      lexer.blockTokens(item.text, item.tokens),
    );
  });
  state.top = top;
}

/**
 * Reads a list as the server reads it:
 *
 * - by marked's own rule for which lines are whose ({@link linesOfList}), up to
 *   a lazy line with no words to go on in, with the lazy lines it takes joined
 *   to the line above (`listTakesUpTo`, `withLazyLinesJoined`) and the no-break
 *   spaces hidden, which marked took for blank lines and trimmed off the end
 *   (`withCharacterSpacesHidden`). The text marked reads keeps its length, so
 *   the list's and its items' lines are found again as written;
 * - each item's blocks from its text as written (`withItemsAsWritten`,
 *   {@link readItems}), the lazy lines on lines of their own again once they're
 *   read (`putLazyLinesApart`);
 * - then its tasks as the server takes them (`listAsTheServerReadsIt`): a
 *   bullet list with a task in it is handed over as a list of tasks, which
 *   the editor's list of tasks reads.
 *
 * Its first item starts where the list does, so where the list breaks into
 * something ({@link ReaderPlace}), a list starting in that item does too
 * ({@link openedInterrupting}).
 *
 * @param lexer - The Markdown reader's lexer.
 * @param src - The text from the list's start.
 * @returns The list, or nothing where none starts.
 */
function readList(lexer: MarkedLexer, src: string): ReaderBlock | undefined {
  const tokenizer = defined(lexer.options.tokenizer, "the reader's tokenizer");
  giveReaderRules(tokenizer);
  const { interrupting } = place;
  const { inside } = container;
  const { end, lazyLines, lazyApart } = listTakesUpTo(src, interrupting, inside);
  const joined = withLazyLinesJoined(src, end, lazyLines);
  const list = linesOfList(tokenizer, withCharacterSpacesHidden(joined));
  if (list === undefined) {
    return undefined;
  }
  const text =
    lazyApart.size === 0
      ? joined
      : withLazyLinesJoined(
          src,
          end,
          lazyLines.filter((at) => !lazyApart.has(at)),
        );
  withItemsAsWritten(list, text, lazyApart.size > 0, interrupting, inside);
  Object.assign(list, { raw: src.slice(0, list.raw.length) });
  const queuedAt = lexer.inlineQueue.length;
  openedInterrupting = interrupting;
  readItems(lexer, list, list.raw.length === src.length);
  openedInterrupting = false;
  if (text.includes(LAZY_JOIN)) {
    putLazyLinesApart(
      list.items.flatMap((item) => item.tokens),
      lexer.inlineQueue.slice(queuedAt),
    );
  }
  return listAsTheServerReadsIt(list, () => lexer.inlineQueue.slice(queuedAt));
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
       * An address or email address written out, by marked's own rule: never
       * one, as the reader's own (`addressWrittenOut`) reads them all. Left
       * on, it took an email address the server reads none in
       * (`[x@a.dev_https://adiutor.dev`), and the address in it.
       *
       * @returns Nothing, so it's read as text.
       */
      url: () => undefined,
      /**
       * Indented code, read as the server reads it ({@link indentedCodeAt}).
       *
       * @param src - The text left to read.
       * @returns The code, or nothing where none starts.
       */
      code(src) {
        const found = indentedCodeAt(src);
        return found === null
          ? undefined
          : { type: 'code', raw: found.raw, codeBlockStyle: 'indented', text: found.code };
      },
      /**
       * A block of code with fences, read as the server reads it
       * ({@link fencedCodeAt}), its info string handed over as written for
       * the editor's block of code to read.
       *
       * @param src - The text left to read.
       * @returns The block, or nothing where none starts.
       */
      fences(src) {
        const found = fencedCodeAt(src, container.itemFollows);
        return found === null
          ? undefined
          : { type: 'code', raw: found.raw, lang: found.info, text: found.code };
      },
      /**
       * A link defined below the text, read by marked's own rule and kept by
       * its label as the server compares it ({@link definitionKey}): marked
       * compared a no-break space in a label with a space. A footnote's note
       * (`[^1]: …`) is still read as one where marked reads it so, as the
       * editor did before (read as text, it would take the lines after it
       * into its paragraph), and the definitions right under it with it: the
       * server reads them into the note, so they define nothing. A
       * footnote's label is never a link's label ({@link readRun}).
       * Only the definitions the server takes define a link
       * ({@link definitionsWritten}): one CommonMark refuses (`[r]: (`, which
       * marked takes) starts a paragraph on the server, so it and the
       * definitions right under it define nothing. They're still read as
       * definitions where marked reads them so, as before.
       *
       * @param src - The text left to read.
       * @returns The definition, or nothing where none starts.
       */
      def(src) {
        /**
         * Reads a definition by marked's own rule.
         *
         * @param from - The text to read it from.
         * @returns The definition, or nothing where none starts.
         */
        const read = (from: string) => {
          const window = from.slice(0, DEFINITION_WINDOW);
          // Marked's rule ends an address at a no-break space, CommonMark's doesn't.
          if (
            !/^ {0,3}\[/.test(from) ||
            !HAS_DEFINITION_SPACE.test(window) ||
            HAS_STAND_IN.test(window)
          ) {
            return sharedMarked.Tokenizer.prototype.def.call(this, from);
          }
          const standingIn = window.replace(DEFINITION_SPACE, (space) =>
            String.fromCharCode(SPACE_STAND_IN + DEFINITION_SPACES.indexOf(space)),
          );
          const found = sharedMarked.Tokenizer.prototype.def.call(this, standingIn);
          return found
            ? {
                ...found,
                raw: from.slice(0, found.raw.length),
                href: withDefinitionSpaces(found.href),
                title:
                  typeof found.title === 'string' ? withDefinitionSpaces(found.title) : found.title,
              }
            : found;
        };
        const definition = read(src);
        const label = DEFINITION_LABEL.exec(definition?.raw ?? '')?.[1];
        if (!definition || label === undefined) {
          return definition;
        }
        const written = definitionsWritten.get(this.lexer.tokens.links) ?? new Map();
        const resource = definitionResource(definition.raw);
        // The first definition of a label the server takes is the one that counts (none in `[r]: (`).
        if (resource !== null && !written.has(definitionKey(label))) {
          written.set(definitionKey(label), {
            ...resource,
            read: { href: definition.href, title: definition.title },
          });
          definitionsWritten.set(this.lexer.tokens.links, written);
        }
        let { raw } = definition;
        // Up to a blank line, which ends the note, or the paragraph a refused definition starts.
        for (
          let next =
            isFootnoteLabel(label) || resource === null ? read(src.slice(raw.length)) : undefined;
          next !== undefined && !/\n\s*\n$/.test(raw);
          next = read(src.slice(raw.length))
        ) {
          raw += next.raw;
        }
        return { ...definition, raw, tag: definitionKey(label) };
      },
      /**
       * Italics and bold, read as the server pairs their marks
       * ({@link formattingToken}).
       *
       * @param src - The text from here on.
       * @param _ - The run's text, as marked hides it.
       * @param prevChar - The character before.
       * @returns The italics or bold, or nothing where none starts.
       */
      emStrong(src, _, prevChar) {
        // Marked tries it at every place: only a `*` or an `_` may start it.
        return src.startsWith('*') || src.startsWith('_')
          ? formattingToken(this.lexer, src, isEmphasis, (masked) =>
              sharedMarked.Tokenizer.prototype.emStrong.call(this, src, masked, prevChar),
            )
          : undefined;
      },
      /**
       * Struck-through text, read as the server pairs its marks
       * ({@link formattingToken}).
       *
       * @param src - The text from here on.
       * @param _ - The run's text, as marked hides it.
       * @param prevChar - The character before.
       * @returns The struck-through text, or nothing where none starts.
       */
      del(src, _, prevChar) {
        // Marked tries it at every place: only a `~` may start it.
        return src.startsWith('~')
          ? formattingToken(this.lexer, src, isStrikethrough, (masked) =>
              sharedMarked.Tokenizer.prototype.del.call(this, src, masked, prevChar),
            )
          : undefined;
      },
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
       * it starts with ({@link wordsAsRead}), unless it goes on with the one
       * above, which marked joins it to. An empty list item doesn't end it
       * ({@link giveReaderRules}), and a table among its lines does
       * ({@link tableStartIn}).
       *
       * @param src - The text left to read.
       * @returns The paragraph, or nothing where none starts.
       */
      paragraph(src) {
        giveReaderRules(this);
        const found = this.rules.block.paragraph.exec(src);
        if (found === null) {
          return undefined;
        }
        const [all, lines = ''] = found;
        const table = tableStartIn(lines);
        const raw = table > 0 ? lines.slice(0, table - 1) : all;
        const text = wordsAsRead(table > 0 ? raw : lines, goesOnWith('paragraph', src));
        return { type: 'paragraph', raw, text, tokens: this.lexer.inline(text) };
      },
      /**
       * A line of a list item's words, read as marked reads one (a whole
       * line), without the spaces and tabs it starts with when it's the
       * first of them ({@link wordsAsRead}).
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
        const text = wordsAsRead(raw, goesOnWith('text', src));
        return { type: 'text', raw, text, tokens: this.lexer.inline(text) };
      },
      /**
       * A setext heading (words over a line of `=` or `-`), read as
       * CommonMark reads one ({@link SETEXT_HEADING}): marked's own rule
       * read `#tag⏎---` as words and a rule, `a⏎***⏎b⏎---` as one heading,
       * and an underline under a line shaped like a table's delimiter row
       * (`a | b⏎| - |⏎===`) as no heading, where the server shows one. Lines
       * where a table starts aren't a heading's ({@link tableStartIn}). Its
       * words are trimmed as marked trims them. marked looks at every line
       * of a list item's words, so where a look finds none, the lines it
       * looked at are skipped by the next ({@link noSetextHeading}).
       *
       * @param src - The text left to read.
       * @returns The heading, or nothing where none starts.
       */
      lheading(src) {
        const blocks = place.src === src ? place.blocks : null;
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
        if (tableStartIn(lines) !== -1) {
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
       * A list: never one here, as the reader of lists (`listAsTheServerReadsIt`)
       * has read every list that starts before marked looks for one.
       *
       * @returns Nothing.
       */
      list: () => undefined,
      /**
       * A table, read by marked's own rule where the server starts one
       * ({@link startsWithTable}, {@link tableRule}), with the spaces Markdown
       * counts as characters at its cells' edges read as references
       * ({@link withCellEdgeSpacesAsReferences}): marked trims a cell as
       * JavaScript trims, a no-break space too, where the server keeps it.
       * Those at a cell's end are read apart from its words.
       *
       * @param src - The text left to read.
       * @returns The table, or nothing where none starts.
       */
      table(src) {
        giveReaderRules(this);
        if (!startsWithTable(src)) {
          return undefined;
        }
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
      /**
       * A quotation, read as the server reads it: its lines
       * ({@link quotationLines}: a line without `>` goes on in it only as
       * more words of the paragraph it ends in, and never starts a block in
       * it), read from the text only up to where it ends, then once as blocks
       * at the top, as marked reads a quotation's, its lazy lines on lines of
       * their own again once they're read (`putLazyLinesApart`). Where it
       * breaks into something ({@link ReaderPlace}), so does a list on its
       * first line ({@link openedInterrupting}).
       *
       * @param src - The text left to read.
       * @returns The quotation, or nothing where none starts.
       */
      blockquote(src) {
        const { lexer } = this;
        const { interrupting } = place;
        const quotation = quotationLines(src, interrupting, container.inside);
        if (quotation === undefined) {
          return undefined;
        }
        const { top } = lexer.state;
        lexer.state.top = true;
        openedInterrupting = interrupting;
        const queuedAt = lexer.inlineQueue.length;
        const tokens = readInContainer(
          container.itemFollows && quotation.raw.length === src.length,
          () => lexer.blockTokens(quotation.text, []),
        );
        openedInterrupting = false;
        lexer.state.top = top;
        if (quotation.text.includes(LAZY_JOIN)) {
          putLazyLinesApart(tokens, lexer.inlineQueue.slice(queuedAt));
        }
        return { type: 'blockquote', ...quotation, tokens };
      },
    },
    extensions: [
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
        name: 'listAsTheServerReadsIt',
        level: 'block',
        /**
         * Reads a list where one starts ({@link readList}); not one that
         * breaks into something where it can't ({@link mayNotInterrupt}),
         * which is more of the words above. It runs first of the readers of
         * blocks (marked runs the last given first), and notes at every place
         * where the reader is ({@link place}), for the others.
         *
         * @param src - The text left to read.
         * @param tokens - The blocks read before it, in the same item or text.
         * @returns The list, or nothing where none starts.
         */
        tokenizer(src, tokens) {
          const interrupting = openedInterrupting || leavesOpen(tokens);
          openedInterrupting = false;
          place = { src, blocks: tokens, interrupting };
          return !LIST_START.test(src) || (interrupting && mayNotInterrupt(src))
            ? undefined
            : readList(this.lexer, src);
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
          const ownMarks = RUN_START_MARKS.exec(placeInUse)?.[0].length ?? 0;
          // In the text after the run's first character.
          const marks = Math.max(0, ownMarks - 1);
          if (ownMarks > 0 && /[`~]/.test(src.charAt(marks))) {
            return marks;
          }
          const next = NEXT_RUN_CUT.exec(src.slice(marks));
          if (next === null) {
            return -1;
          }
          const cut = marks + next.index;
          if (next[1] !== undefined) {
            // An email address may start before it, with it in its name or right after it.
            const email = emailNameStart(src, marks, cut);
            const before = src.charAt(email - 1) || placeInUse.charAt(0);
            if (emailAddressEnd(src.slice(email), before, false) > 0) {
              return email;
            }
          }
          // An address whose start is spelled with a reference or an escape starts before them.
          const spelled = spelledStartBefore(src, cut);
          if (spelled !== -1) {
            return spelled;
          }
          return next[1] === undefined ? -1 : cut;
        },
        /**
         * Reads an address written out by the server's rules: where it may
         * start ({@link autolinksAfter}) and where it ends
         * ({@link serverAddress}, micromark's literal autolinks and remark's
         * own pass), never inside a link's own text. Every address start ends
         * in a piece of its own, link or text, so the text before the next one
         * stays short to look at, also in a long word. An email address is
         * read whole, as text ({@link emailAddressEnd}), before an address
         * that starts with its name (`www.sam@adiutor.dev`).
         *
         * @param src - The text from here on.
         * @param tokens - What was read before it in the same run of formatting.
         * @returns The address's link, its start as text where it doesn't link, or nothing to
         *   leave the text to marked.
         */
        tokenizer(src, tokens) {
          const start = WRITTEN_ADDRESS_START.exec(src);
          // Taken from the run: the text read last is joined anew each time it's looked at.
          const whole = runTexts.get(tokens) ?? src;
          const written = whole.charAt(whole.length - src.length - 1);
          // Reading ahead, the first place is an address's, where no email address starts.
          const email =
            this.lexer.state.inLink || (readingAhead && tokens.length === 0)
              ? 0
              : emailAddressEnd(src, written, false);
          if (email > 0 && !insideOpenBracket(tokens)) {
            const raw = src.slice(0, email);
            // Reading ahead, it ends the piece, as an address micromark reads does.
            return readingAhead
              ? { type: 'link', raw, text: '', href: '', tokens: [] }
              : { type: 'text', raw, text: raw };
          }
          if (start !== null && readingAhead) {
            // Reading ahead for remark's piece of text, an address is text, not marked's link,
            // but one micromark reads further on ends the piece, linked or not (its text isn't text).
            const micromark =
              tokens.length === 0
                ? null
                : micromarkAddress(src, written, insideOpenBracket(tokens));
            return micromark === null
              ? { type: 'text', raw: start[0], text: start[0] }
              : { type: 'link', raw: src.slice(0, micromark.end), text: '', href: '', tokens: [] };
          }
          if (this.lexer.state.inLink || readingAhead) {
            return undefined;
          }
          const { lexer } = this;
          // What's before, as it reads: a reference before it is the character it stands for.
          const before = tokens.at(-1);
          const read = (before?.type === 'text' ? before.text : before?.raw) ?? '';
          if (start === null) {
            return spelledAddressStart(src)
              ? (addressToken(
                  src,
                  spelledAddress(src, lastCharacterRead(read), (word) =>
                    addressTextRun(lexer, tokens, src, word),
                  ),
                ) ?? referenceToken(src))
              : undefined;
          }
          const found = autolinksAfter(read, src)
            ? serverAddress(
                src,
                { written, read: lastCharacterRead(read) },
                insideOpenBracket(tokens),
                (word) => addressTextRun(lexer, tokens, src, word),
                textAfterRun.get(tokens),
              )
            : null;
          // Its start alone, so what's after it is weighed again (`xhttps://www.adiutor.dev`).
          return addressToken(src, found) ?? { type: 'text', raw: start[0], text: start[0] };
        },
      },
      {
        name: 'linkInBrackets',
        level: 'inline',
        /**
         * Reads a `[` or `![` as the server does ({@link readRun}, by
         * CommonMark's rules), in place of marked's own link readers: a link
         * or an image where the server makes one, and text everywhere else.
         * Marked took `[a](https://adiutor.dev/b(c)` for a link (an
         * unbalanced `(` makes it text), linked both `[a [b](c) d](e)` and
         * the link inside it (the outer brackets are text), and took one
         * level of square brackets in a link's text only. The run is read
         * once, at its first `[`, for every place in it. A link's text is
         * read as written (marked took the backslash out before a square
         * bracket, so `\\[b\\](c)` became a link inside it), and so is an
         * image's description, for the text it shows ({@link shownText}).
         *
         * @param src - The text from here on.
         * @param tokens - What was read before it in the same run of text, which names the run.
         * @returns The link, the image, the `[` or `![` as text, or nothing where neither starts.
         */
        tokenizer(src, tokens) {
          const image = src.startsWith('![');
          if (!image && !src.startsWith('[')) {
            return undefined;
          }
          const { lexer } = this;
          const run = bracketRun(lexer, tokens, src);
          const start = run.length - src.length;
          const link = run.links.get(start);
          if (link === undefined) {
            const text = image ? '![' : '[';
            return { type: 'text', raw: text, text };
          }
          const definition =
            link.reference === null
              ? undefined
              : run.definitions.get(definitionKey(link.reference));
          const raw = src.slice(0, link.end - start);
          const href =
            definition?.href ?? (link.destination ?? '').replace(ESCAPED_PUNCTUATION, '$1');
          const title = definition
            ? (definition.title ?? null)
            : (link.title?.replace(ESCAPED_PUNCTUATION, '$1') ?? null);
          const text = link.label.replace(ESCAPED_BRACKET, '$1');
          if (!link.image) {
            return { type: 'link', raw, href, title, text, tokens: readInLink(lexer, link.label) };
          }
          const description =
            link.label.length > DESCRIPTION_READ_LIMIT
              ? withReferencesRead(text.replace(IMAGE_LINE_INDENTS, ''))
              : shownText(readInLink(lexer, link.label));
          // An image that refers to a definition is written with its address, which isn't kept.
          const resource =
            link.reference === null
              ? undefined
              : definitionsWritten.get(lexer.tokens.links)?.get(definitionKey(link.reference));
          const writtenTitle = resource?.title?.includes('\n') ? null : resource?.title;
          return {
            type: 'image',
            raw,
            href,
            title,
            text,
            description,
            written:
              resource === undefined
                ? raw
                : `![${link.label}](${resource.destination}${writtenTitle ? ` ${writtenTitle}` : ''})`,
            tokens: [{ type: 'text', raw: text, text }],
          };
        },
      },
      {
        name: 'breakBeforeSpacesLine',
        level: 'inline',
        /**
         * Reads the line's end before a line that starts with a no-break
         * space as a line break ({@link BREAK_BEFORE_SPACES_LINE}): marked's
         * own rule takes a sentence's last lines of only such spaces for blank,
         * as JavaScript does, and kept the line's end in the words as text,
         * which the editor wrote as a line break, so a list item's words
         * (`- a⏎  ⍽`) gained one at the next save. The server breaks the line
         * there. Before other words, marked's rule gives the same break, after
         * looking through all such lines at each of them.
         *
         * @param src - The text from here on.
         * @returns The line break, or nothing anywhere else.
         */
        tokenizer(src) {
          const found = BREAK_BEFORE_SPACES_LINE.exec(src);
          return found === null ? undefined : { type: 'br', raw: found[0] };
        },
      },
      // Marked tries these from the last to the first, so this one runs first at every place.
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
         * runs at every place, so it also notes the place ({@link placeInUse}),
         * the run it's in ({@link runInUse}) and, at the run's start, the run
         * itself ({@link noteRun}).
         *
         * @param src - The text from here on.
         * @param tokens - What was read before it in the same run of text, which names the run.
         * @returns The reference's character, or nothing where no reference starts.
         */
        tokenizer(src, tokens) {
          runInUse = tokens;
          placeInUse = src;
          if (!runTexts.has(tokens)) {
            noteRun(tokens, src);
          }
          // An address spelled from here is the address reader's (`addressWrittenOut`).
          return this.lexer.state.inLink || readingAhead || !spelledAddressStart(src)
            ? referenceToken(src)
            : undefined;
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
    // The reader's own images carry the description as the server shows it (`linkInBrackets`).
    const description =
      typeof token.description === 'string'
        ? token.description
        : withReferencesRead((token.text ?? '').replace(IMAGE_LINE_INDENTS, ''));
    const href = typeof token.href === 'string' ? token.href : '';
    // The reader's own images that refer to a definition are written with its address.
    const raw = (typeof token.written === 'string' ? token.written : (token.raw ?? '')).replace(
      IMAGE_LINE_INDENTS,
      '',
    );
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
 * ({@link withUnwrittenBlanksLeftOut}).
 *
 * @param editor - The editor, with the Markdown extension.
 * @param markdown - The text.
 * @returns The document, as the editor's JSON.
 */
function parsedMarkdown(editor: Editor, markdown: string): JSONContent {
  setUpReader(editor);
  return withUnwrittenBlanksLeftOut(
    defined(editor.markdown, 'the Markdown reader').parse(markdown),
  );
}

/**
 * Where an address may be a link in an editor, and where it links by itself.
 *
 * @param editor - The editor.
 * @returns The rules, as its link has them.
 */
function addressRules(editor: Pick<Editor, 'extensionManager'>): AddressRules {
  const link = editor.extensionManager.extensions.find(({ name }) => name === WrittenLink.name);
  return defined(link, "the editor's link").options as WrittenLinkOptions;
}

/**
 * Puts a Markdown text in the editor, in place of what it holds
 * ({@link parsedMarkdown}), without blank paragraphs at its start and end,
 * which saving leaves out ({@link withoutBlankEdges}). It's where the editor
 * starts from, not something its writer did: undoing never takes it out
 * again. Its addresses are linked as the reader read them, not as typed
 * ({@link typedAddresses}, which took a text that ends in an image for one
 * typed up to a space, and linked the word before it), and those it shows as
 * text are noted to stay so ({@link withTextAddressesNoted}).
 *
 * @param editor - The editor.
 * @param markdown - The text.
 */
export function readMarkdown(editor: Editor, markdown: string) {
  if (!editor.markdown) {
    return;
  }
  const doc = withTextAddressesNoted(
    withoutBlankEdges(parsedMarkdown(editor, markdown)),
    addressRules(editor).mayLink,
  );
  // A text of only blank paragraphs leaves the editor empty, as a document holds a block at least.
  const content: JSONContent =
    (doc.content ?? []).length === 0 ? { type: 'doc', content: [{ type: 'paragraph' }] } : doc;
  editor
    .chain()
    .setMeta('addToHistory', false)
    .setMeta('preventAutolink', true)
    .setContent(content, { emitUpdate: false })
    .run();
}

/** The marks an image or a mention is held in a word for, to be written inside them. */
const HELD_IN: ReadonlySet<string> = new Set(['bold', 'italic', 'strike', 'link']);

/**
 * The Markdown of an image or a mention that's held in a word
 * ({@link withImagesHeld}).
 *
 * @param node - A node among a paragraph's words.
 * @returns Its Markdown, or `null` for one of another kind.
 */
function heldMarkdown(node: JSONContent): string | null {
  if (node.type === 'writtenImage') {
    return String(node.attrs?.raw ?? '');
  }
  return node.type === 'writtenMention'
    ? writtenMentionMarker(String(node.attrs?.name ?? ''), String(node.attrs?.key ?? ''))
    : null;
}

/**
 * A document with each image in bold, italics, strikethrough or a link's
 * text held as a word in its place (its number between {@link IMAGE_PLACE}
 * marks), with the image's marks: Tiptap writes an image (as any node that
 * isn't text) after closing every mark around it, so `[a ![b](c) d](e)` was
 * written as two links on either side of the image, and `**a ![b](c) d**`
 * with the image outside the bold. A mention in formatting is held the same
 * way: one that ended bold words was written with the `**` that follows it
 * open, which readers saw. A word keeps the marks open; the image's
 * Markdown takes its place once its paragraph is written ({@link
 * IMAGES_HELD}): it may run over lines, which an item around it indents and
 * whose starts are kept as text. In a heading or a table's cell, it does once
 * the whole text is. Not one in code, nor
 * one in a link whose description holds a link of its own, which would
 * leave the link around it text on the server (a link inside a link wins),
 * nor a mention in a link, as its marker is a link too,
 * nor any in a text that holds the mark itself: those lose their marks and
 * are written beside them, as before (Tiptap would open the marks again
 * after the image, and might leave a `[` or `**` behind). In a table's cell,
 * a `|` in the image's Markdown is escaped here ({@link withPipesEscaped}),
 * as the image takes its place once the table is written.
 *
 * @param document - The document, as the editor's JSON.
 * @param images - The Markdown of each image held, by its number; filled in.
 * @param holds - Whether images may be held (the text doesn't hold the mark).
 * @param inCell - Whether it's inside a table's cell.
 * @returns The document with the images held.
 */
function withImagesHeld(
  document: JSONContent,
  images: string[],
  holds: boolean,
  inCell = false,
): JSONContent {
  if (document.content === undefined) {
    return document;
  }
  const imagesBefore = images.length;
  const content = document.content.map((node) => {
    const marks = node.marks ?? [];
    const raw = heldMarkdown(node);
    if (raw === null || marks.length === 0) {
      return withImagesHeld(node, images, holds, inCell || TABLE_CELLS.has(node.type ?? ''));
    }
    const held =
      holds &&
      marks.every((mark) => HELD_IN.has(mark.type)) &&
      (!marks.some((mark) => mark.type === 'link') ||
        [...bracketLinks(raw, () => false).values()].every((link) => link.image));
    if (!held) {
      return { ...node, marks: [] };
    }
    images.push(inCell ? withPipesEscaped(raw) : raw);
    return { type: 'text', text: `${IMAGE_PLACE}${images.length - 1}${IMAGE_PLACE}`, marks };
  });
  const written = { ...document, content: withTextJoined(content) };
  return document.type === 'paragraph' && !inCell && images.length > imagesBefore
    ? { ...written, attrs: { ...document.attrs, [IMAGES_HELD]: images } }
    : written;
}

/** A mark Tiptap opens while it writes a text: its name and the mark itself. */
interface MarkToOpen {
  /** The mark's name. */
  type: string;
  /** The mark, as the editor's JSON. */
  mark: object;
}

/** What writing takes of Tiptap's Markdown writer: the parts it asks for each text's marks. */
interface MarkWriter {
  /** Which marks open on a text, the innermost first. */
  getMarksToOpenForSerialization?: (
    open: ReadonlyMap<string, object>,
    marks: ReadonlyMap<string, object>,
    next: unknown,
  ) => MarkToOpen[];
  /** What a mark starts with, code by its text. */
  getMarkOpening?: MarkEnd;
  /** What a mark ends with, code by its text. */
  getMarkClosing?: MarkEnd;
  /** Writes a document. */
  serialize: (content: JSONContent) => string;
}

/** Gives what a mark starts or ends with in Markdown. */
type MarkEnd = (
  type: string,
  mark: { attrs?: Record<string, unknown> },
  mode?: string,
  text?: string,
) => string;

/**
 * Writes a document whose marks are nested ({@link withMarksNested}), in
 * their order: Tiptap nests the marks that open on one text by the next text
 * only, so in `~~[*a* b](c) d~~` it opened the strikethrough inside the link,
 * which the server, reading a link's text apart, showed as `~~`. Code gets as
 * many backticks as its own piece needs, not all the code in a row, which
 * formatting may cut in pieces.
 *
 * @param editor - The editor.
 * @param document - The document, as the editor's JSON.
 * @returns The Markdown.
 */
function serializedAsNested(editor: Pick<Editor, 'markdown'>, document: JSONContent): string {
  const manager = editor.markdown as unknown as MarkWriter;
  const {
    getMarksToOpenForSerialization: toOpen,
    getMarkOpening: opening,
    getMarkClosing: closing,
  } = manager;
  if (toOpen === undefined || opening === undefined || closing === undefined) {
    return manager.serialize(document);
  }
  /**
   * What a mark starts or ends with, code by its own piece's text.
   *
   * @param own - Tiptap's way to tell.
   * @returns The same, for nested marks.
   */
  const byPiece =
    (own: MarkEnd): MarkEnd =>
    (type, mark, mode, text) =>
      own.call(manager, type, mark, mode, (mark.attrs?.code as string | undefined) ?? text);
  /**
   * The marks Tiptap opens on a text, in the order the text has them.
   *
   * @param open - The marks that are open.
   * @param marks - The text's marks by name, the outermost first.
   * @param next - What comes after the text.
   * @returns The marks to open, the innermost first.
   */
  manager.getMarksToOpenForSerialization = (open, marks, next) => {
    const order = [...marks.keys()];
    return toOpen
      .call(manager, open, marks, next)
      .sort((one, other) => order.indexOf(other.type) - order.indexOf(one.type));
  };
  manager.getMarkOpening = byPiece(opening);
  manager.getMarkClosing = byPiece(closing);
  try {
    return manager.serialize(document);
  } finally {
    manager.getMarksToOpenForSerialization = toOpen;
    manager.getMarkOpening = opening;
    manager.getMarkClosing = closing;
  }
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
 * the server doesn't read the two as one. In a list nested deep, the lines of
 * an item's words go without its indentation ({@link withDeepLinesLazy}), and
 * get their line ends back ({@link withLazyLineEnds}) once every item around
 * them is written. Writing takes time in step with the text's length, also
 * for long runs of spaces ({@link withSpaceRunsApart}). An image in a link's
 * text or in formatting is written inside it ({@link withImagesHeld}), and
 * formatting that overlaps is nested, with the letter next to a mark as a
 * reference where the server would take the mark for text
 * ({@link withMarksNested}). An address without a link is written to stay
 * text only where it was read as text or its link was taken off, and
 * otherwise so that readers get its link ({@link withAddresses}). Characters
 * nobody can see are left out, as they are once the text is saved
 * ({@link withoutHiddenText}).
 *
 * @param editor - The editor, or what writing takes of it.
 * @returns The Markdown; nothing for an editor without text.
 */
export function writeMarkdown(
  editor: Pick<Editor, 'markdown' | 'extensionManager'> & { getJSON: () => JSONContent },
): string {
  if (!editor.markdown) {
    return '';
  }
  const images: string[] = [];
  const shown = withoutBlankEdges(
    withListsApart(withBlocksOnOneLine(withoutHiddenText(editor.getJSON()))),
  );
  // Its addresses, names and images' Markdown too: a held image's place mustn't be anywhere else.
  const json = JSON.stringify(shown);
  const holds = !json.includes(IMAGE_PLACE);
  const marksAddresses = !holdsAddressMarks(json);
  const refers = !holdsReferenceMark(json);
  const document = withAddresses(shown, marksAddresses ? addressRules(editor) : null);
  const held = withImagesHeld(withDeepLinesLazy(document), images, holds);
  const serialized = withLazyLineEnds(
    serializedAsNested(editor, withMarksNested(withSpaceRunsApart(held), refers)),
  );
  const withImages = withImagesBack(serialized, images);
  const written = refers ? withReferencesWritten(withImages) : withImages;
  return withoutSurroundingSpace(marksAddresses ? withMarksWritten(written) : written);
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
 * Puts a Markdown text in at the cursor, in place of the selection, as a
 * paste of it would ({@link pasteMarkdown}): formatted, joined to the line it
 * lands in, and taken out again by one undo. In code it goes in as the
 * characters it's written with. For a text from outside the editor, such as
 * a saved reply.
 *
 * @param editor - The editor.
 * @param text - The text, in Markdown.
 * @returns Whether it was put in (not without a text, or before the editor reads Markdown).
 */
export function insertMarkdown(editor: Editor, text: string): boolean {
  if (!text || !editor.markdown) {
    return false;
  }
  if (editor.isActive('codeBlock') || editor.isActive('code')) {
    editor.view.dispatch(editor.state.tr.insertText(text).scrollIntoView());
    return true;
  }
  const pasted = editor.schema.nodeFromJSON(withPastedIndent(parsedMarkdown, editor, text));
  editor.view.dispatch(
    editor.state.tr.replaceSelection(Slice.maxOpen(pasted.content)).scrollIntoView(),
  );
  return true;
}

/**
 * Pastes plain text as the Markdown it is: formatted, at the cursor, joined
 * to the line it lands in ({@link insertMarkdown}). Text copied with its
 * formatting, and anything pasted into code, is left to the editor.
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
  return insertMarkdown(editor, text);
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
    // Before StarterKit's code, as StarterKit has them, so formatting around code is written
    // outside it (`**`c`**`).
    EditorBold,
    EditorItalic,
    EditorStrike,
    StarterKit.configure({
      // These come in their own form below; Markdown has no underline.
      bold: false,
      italic: false,
      strike: false,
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
    BulletList.configure({ HTMLAttributes: { class: markdownStyles.bulletList } }),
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
    TextAddress,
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
