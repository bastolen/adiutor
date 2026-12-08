/**
 * @file Lazy lines, as CommonMark reads them: a line that no quotation or
 * list item before it goes on in (no `>`, too little indentation) is only
 * more words of the paragraph those blocks end in, if they end in one. The
 * editor's reader of quotations (`editor-quotes.ts`) and of lists
 * (`editor-list-reading.ts`) decide from the lines alone, read once
 * ({@link wordsAtTheEnd}), whether there are words for such a line
 * ({@link isLazyLine}) to go on in. They hand it to marked joined to the line
 * above ({@link LAZY_JOIN}), so it's more of that line at every depth and
 * starts no block there, and put it on a line of its own again once its
 * blocks are read ({@link putLazyLinesApart}).
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import { DELIMITER_ROW, startsTableWith } from './editor-tables';

/**
 * What a line turned out to be: a line `fenced` as code (its closing fence
 * too, not its opening one), the row of dashes that makes a `table` of the
 * line above it, or something else.
 */
export type LineRead = 'fenced' | 'table' | 'other';

/** What a block's content, line by line, tells of whether it ends in words. */
export interface WordsAtTheEnd {
  /**
   * Takes the content's next line, without the marks or indentation of the
   * block it's in.
   *
   * @param line - The line.
   * @param from - Where in the line the content starts (past the block's indentation, where it's spaces only).
   * @returns What the line is.
   */
  push: (line: string, from?: number) => LineRead;
  /**
   * Up to where in the last line taken, which had no tab
   * ({@link withTabsAsSpaces}), its columns tell what blocks it's in: the
   * marks and indentation of the quotations and list items it goes on in or
   * starts, and up to four spaces after them that may make it code (of a line
   * fenced as code only as many as its fence is indented by, and those before
   * the fence that closes it; all of them before a lazy line's words). What's
   * after that is the line's own, also a tab in code.
   *
   * @returns The place in the line.
   */
  counted: () => number;
  /**
   * Takes a lazy line of the block, which goes on in the words its content
   * ends in, so the content still ends in them.
   *
   * @param line - The line.
   */
  goOnLazily: (line: string) => void;
  /**
   * Whether the content so far ends in words a lazy line may go on in.
   *
   * @returns Whether it does.
   */
  endsInWords: () => boolean;
}

/** A quotation's mark at a line's start, with the space or tab after it. */
const QUOTE_MARK = /^ {0,3}>[ \t]?/;

/**
 * A list item's start: up to three spaces and its marker (the first group),
 * its number (the second), and after a space or tab, the spaces and tabs
 * (the third) and the rest of the line (the fourth), or the line's end.
 */
const ITEM_START = /^( {0,3}(?:[*+-]|(\d{1,9})[.)]))(?:([ \t]+)(.*))?$/;

/** A rule: three or more `-`, `*` or `_`, spaces between them. */
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

/** A heading written with `#`. */
const HASH_HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;

/** A fence that opens or closes a block of code: its run of marks (no backtick after one of backticks). */
const FENCE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;

/** A heading's underline, under words. */
const UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/;

/** Indentation that makes a line code where no words go on: four columns. */
const CODE_INDENT = /^(?: {4}| {0,3}\t)/;

/** A line of only spaces and tabs. */
const BLANK_LINE = /^[ \t]*$/;

/**
 * The columns a tab takes from a column: up to the next stop of four.
 *
 * @param column - The column it's at.
 * @returns Its width.
 */
const tabWidth = (column: number) => 4 - (column % 4);

/** How wide a tab left in the content of a list item or a quotation counts ({@link withTabsAsSpaces}). */
const TAB_INSIDE = 4;

/** A line with its tabs as spaces, and as it's handed on ({@link withTabsAsSpaces}). */
export interface SpacedLine {
  /** The line, each tab the spaces up to its next stop of four columns. */
  spaced: string;
  /**
   * The line from a place in `spaced` on, its tabs spaces only up to another
   * place in it and as written after that (a tab across that place is spaces).
   *
   * @param from - Where it starts.
   * @param to - Up to where its tabs are spaces.
   * @returns The line.
   */
  written: (from: number, to: number) => string;
}

/**
 * A line with its tabs as CommonMark counts them: each takes the columns up
 * to its next stop of four, in the line as written. A reader of a list item or
 * a quotation hands the line on without the marks and indentation before its
 * content, so the stops move: the tabs the blocks inside are told by are
 * handed on as the spaces they take, the others as written. One that's left
 * before a line's words is therefore code, and counts as four columns in the
 * blocks inside, so it never stands before a fence that closes the code (one
 * that does was handed on as spaces).
 *
 * @param line - The line.
 * @param column - The column it starts at.
 * @param inside - Whether the line is one of a list item's or a quotation's content.
 * @returns The line as spaces, and what's handed on of it.
 */
export function withTabsAsSpaces(line: string, column = 0, inside = false): SpacedLine {
  if (!line.includes('\t')) {
    return {
      spaced: line,
      /**
       * The line from a place on: it has no tabs.
       *
       * @param from - Where it starts.
       * @returns The line.
       */
      written: (from) => line.slice(from),
    };
  }
  /**
   * How many columns a tab takes.
   *
   * @param at - Where it stands in the line as spaces.
   * @returns Its width.
   */
  const width = (at: number) => (inside ? TAB_INSIDE : tabWidth(column + at));
  let spaced = '';
  for (const character of line) {
    spaced += character === '\t' ? ' '.repeat(width(spaced.length)) : character;
  }
  return {
    spaced,
    /**
     * The line from a place on, its tabs spaces only up to another place.
     *
     * @param from - Where it starts.
     * @param to - Up to where its tabs are spaces.
     * @returns The line.
     */
    written: (from, to) => {
      let at = 0;
      let taken = 0;
      while (taken < to && at < line.length) {
        taken += line.charAt(at) === '\t' ? width(taken) : 1;
        at += 1;
      }
      return spaced.slice(from, taken) + line.slice(at);
    },
  };
}

/**
 * The columns a run of spaces and tabs takes from a column, a tab to the
 * next stop of four.
 *
 * @param spaces - The run.
 * @param column - The column it starts at.
 * @returns Its width.
 */
function columnsOf(spaces: string, column: number): number {
  let at = column;
  for (const character of spaces) {
    at += character === '\t' ? tabWidth(at) : 1;
  }
  return at - column;
}

/**
 * A place in a line as {@link wordsAtTheEnd} reads it through the blocks
 * it's in: the columns of a tab partly taken that are left as spaces, and
 * where the rest of the line starts. Each block takes its marks or
 * indentation off from there, without copying the line, so a line nested
 * forty deep costs its own length, not forty.
 */
interface LinePlace {
  /** Spaces left of a tab partly taken off, before the rest. */
  spaces: number;
  /** Where the rest of the line starts. */
  at: number;
}

/**
 * A place in a line past as many columns of indentation as a list item's
 * content takes, as CommonMark takes them off (a tab counts to the next stop
 * of four, and what's left of it stays as spaces).
 *
 * @param line - The line.
 * @param place - Where the line is read from.
 * @param columns - The item's indentation.
 * @returns The place past them, or `null` where it's less indented.
 */
function pastColumns(line: string, place: LinePlace, columns: number): LinePlace | null {
  if (place.spaces >= columns) {
    return { spaces: place.spaces - columns, at: place.at };
  }
  let column = place.spaces;
  let { at } = place;
  while (column < columns) {
    const character = line.charAt(at);
    if (character === ' ') {
      column += 1;
    } else if (character === '\t') {
      column += tabWidth(column);
    } else {
      return null;
    }
    at += 1;
  }
  return { spaces: column - columns, at };
}

/**
 * A place in a line past a quotation's mark ({@link QUOTE_MARK}): up to
 * three spaces, `>`, and a space or tab after it.
 *
 * @param line - The line.
 * @param place - Where the line is read from.
 * @returns The place past it, or `null` where there's none.
 */
function pastQuoteMark(line: string, place: LinePlace): LinePlace | null {
  let { spaces, at } = place;
  while (line.charAt(at) === ' ' && spaces < 4) {
    spaces += 1;
    at += 1;
  }
  if (spaces > 3 || line.charAt(at) !== '>') {
    return null;
  }
  at += 1;
  return { spaces: 0, at: line.charAt(at) === ' ' || line.charAt(at) === '\t' ? at + 1 : at };
}

/** A list item that starts on a line: how far its content is indented, its first line, and whether it may break into words. */
interface ItemStart {
  /** The columns its content is indented by. */
  indent: number;
  /** Its first line's content. */
  content: string;
  /** Whether it may start right under words: not empty, and a bullet or the number `1` (not `01`). */
  interrupts: boolean;
}

/**
 * The list item a line starts, as CommonMark reads it: its content starts
 * one to four columns after the marker, or one after it where it's empty or
 * starts with code (five or more).
 *
 * @param line - The line.
 * @returns The item, or `null` where the line starts none.
 */
function itemStartOf(line: string): ItemStart | null {
  const start = ITEM_START.exec(line);
  if (start === null) {
    return null;
  }
  const [, marker = '', number, spaces = '', rest = ''] = start;
  if (rest === '') {
    return { indent: marker.length + 1, content: '', interrupts: false };
  }
  const width = columnsOf(spaces, marker.length);
  const interrupts = number === undefined || number === '1';
  return width > 4
    ? { indent: marker.length + 1, content: ' '.repeat(width - 1) + rest, interrupts }
    : { indent: marker.length + width, content: rest, interrupts };
}

/**
 * Whether a line, outside some of the blocks open before it, goes on in
 * the words they end in as a lazy line: it starts no quotation, heading, rule
 * or fence, nor a list item of any kind (one no block before goes on in may
 * start any, from any number and empty too: only a line inside every block
 * before it can't break into a paragraph's words with one, as micromark sets
 * `interrupt` only then), and isn't empty. A tag is words, as the server
 * shows it. Whether there are words for it to go on in is for
 * {@link wordsAtTheEnd}.
 *
 * @param line - The line, without the marks of the blocks it's inside.
 * @returns Whether it does.
 */
export function isLazyLine(line: string): boolean {
  return !(
    BLANK_LINE.test(line) ||
    QUOTE_MARK.test(line) ||
    ITEM_START.test(line) ||
    HASH_HEADING.test(line) ||
    RULE.test(line) ||
    FENCE.test(line)
  );
}

/**
 * How many spaces a line starts with.
 *
 * @param line - The line.
 * @returns Their number.
 */
export function indentationOf(line: string): number {
  let spaces = 0;
  while (line.charAt(spaces) === ' ') {
    spaces += 1;
  }
  return spaces;
}

/** An open quotation, among the blocks a content's lines are in (a list item is its content's indentation). */
const QUOTATION = 'quotation';

/**
 * Follows a block's content line by line to tell whether it ends in words
 * (a paragraph, also one in a quotation or list item inside it), as
 * CommonMark reads the lines: not after an empty line, a heading (also an
 * underlined one), a rule, a table or code (fenced, or indented where no
 * words go on). It keeps the quotations and list items open inside the
 * content, so a line is read inside them: `- a⏎⏎    b` is words in the item,
 * indented two columns there, not code. Each line is read once, and only as
 * deep as the blocks it's in.
 *
 * @param breaksIntoWords - Whether the block starts where it breaks into
 *   words or something else open above it, where a list can't start on its
 *   first line unless it may break in too (`a⏎- 2. # b`: "2. # b" is words).
 * @returns The follower, for a content with no lines yet.
 */
export function wordsAtTheEnd(breaksIntoWords = false): WordsAtTheEnd {
  let startsBreakingIn = breaksIntoWords;
  /** The quotations and list items open inside the content, the outermost first. */
  const open: (typeof QUOTATION | number)[] = [];
  let words = false;
  /** The fence of the code that's open, and the spaces it's indented by. */
  let fence: { marks: string; indent: number } | null = null;
  let table = false;
  /** The line of words above, which may be a table's first row. */
  let above = '';
  /** Up to where the last line's columns tell what blocks it's in. */
  let counted = 0;
  /** Ends the blocks inside the content's last open ones, and what they held. */
  const closeFrom = (depth: number) => {
    open.length = depth;
    words = false;
    fence = null;
    table = false;
    above = '';
  };
  /**
   * The line inside the blocks it starts, each opened: quotations and list
   * items (not one that can't break into what's above, nor in code).
   *
   * @param line - The line inside the blocks open before it.
   * @returns The line's content.
   */
  const opened = (line: string): string => {
    let content = line;
    // micromark lets every block opened on a line that breaks into something break in, to the line's end.
    const breaksIn = words || startsBreakingIn;
    startsBreakingIn = false;
    while (!CODE_INDENT.test(content) && !RULE.test(content)) {
      const mark = QUOTE_MARK.exec(content);
      const item = mark === null ? itemStartOf(content) : null;
      if (mark !== null) {
        content = content.slice(mark[0].length);
        closeFrom(open.length);
        open.push(QUOTATION);
      } else if (item !== null && (item.interrupts || !breaksIn)) {
        content = item.content;
        closeFrom(open.length);
        open.push(item.indent);
      } else {
        break;
      }
    }
    return content;
  };
  return {
    /**
     * Takes the content's next line.
     *
     * @param line - The line.
     * @param from - Where in the line the content starts.
     * @returns What the line is.
     */
    push: (line, from = 0) => {
      let place: LinePlace = { spaces: 0, at: Math.min(from, line.length) };
      let depth = 0;
      // Where the line's last character that isn't a space or tab is: past it, the line is empty.
      let lastShown = line.length - 1;
      while (line.charAt(lastShown) === ' ' || line.charAt(lastShown) === '\t') {
        lastShown -= 1;
      }
      for (const block of open) {
        let inside: LinePlace | null;
        if (block === QUOTATION) {
          inside = pastQuoteMark(line, place);
        } else {
          // An empty line goes on in a list item; another needs the item's indentation.
          inside = lastShown < place.at ? place : pastColumns(line, place, block);
        }
        if (inside === null) {
          break;
        }
        place = inside;
        depth += 1;
      }
      let content = ' '.repeat(place.spaces) + line.slice(place.at);
      counted = lastShown < place.at ? line.length : line.length - content.length;
      if (depth < open.length) {
        if (words && isLazyLine(content)) {
          counted += indentationOf(content);
          // More words of the paragraph inside the blocks this line isn't in.
          above = content;
          return 'other';
        }
        closeFrom(depth);
      }
      if (fence === null) {
        content = opened(content);
        counted = line.length - content.length + Math.min(4, indentationOf(content));
      }
      const wordsBefore = words;
      words = false;
      if (fence !== null) {
        const closing = FENCE.exec(content)?.[1];
        const closes =
          closing?.startsWith(fence.marks) === true && BLANK_LINE.test(content.replace(FENCE, ''));
        const indentation = indentationOf(content);
        if (lastShown >= place.at) {
          counted += closes ? indentation : Math.min(fence.indent, indentation);
        }
        if (closes) {
          fence = null;
        }
        return 'fenced';
      }
      if (BLANK_LINE.test(content)) {
        table = false;
        return 'other';
      }
      const opening = FENCE.exec(content)?.[1];
      if (opening !== undefined) {
        fence = { marks: opening, indent: indentationOf(content) };
        table = false;
        return 'other';
      }
      if (HASH_HEADING.test(content) || RULE.test(content)) {
        table = false;
        return 'other';
      }
      const startsTable = !table && wordsBefore && startsTableWith(above, content);
      if (table || startsTable) {
        // A row of cells and a row of dashes under it: a table, whose every line is a row, but code.
        table = !CODE_INDENT.test(content);
        return startsTable ? 'table' : 'other';
      }
      if (wordsBefore && UNDERLINE.test(content)) {
        return 'other';
      }
      if (!wordsBefore && CODE_INDENT.test(content)) {
        return 'other';
      }
      words = true;
      above = content;
      return 'other';
    },
    /**
     * Up to where in the last line taken its columns tell what blocks it's in.
     *
     * @returns The place in the line.
     */
    counted: () => counted,
    /**
     * Takes a lazy line, which goes on in the words.
     *
     * @param lazy - The line.
     */
    goOnLazily: (lazy) => {
      above = lazy;
    },
    /**
     * Whether the content so far ends in words.
     *
     * @returns Whether it does.
     */
    endsInWords: () => words,
  };
}

/** A mark that would start a block at a line's start: a quotation, a heading, a list item, a rule or a fence. */
const STARTS_A_BLOCK = /^(?:>|#{1,6}(?:[ \t]|$)|[*+-](?:[ \t]|$)|```|~~~)/;

/** A number that would start a numbered list: the mark after it is escaped. */
const NUMBER_START = /^(\d{1,9})([.)])(?=[ \t]|$)/;

/** Spaces and tabs at a line's start. */
const LEADING_SPACE = /^[ \t]+/;

/**
 * A lazy line that stays on a line of its own (after what may be a link's
 * definition, {@link definitionsIn}, or as a table's header), as words that
 * start no block wherever the reader meets them: without the spaces before it
 * (CommonMark takes them off a paragraph's line), and with a backslash before
 * a mark that would start a quotation, a heading, a list item, a rule, a
 * fence, a heading's underline or a table's row of dashes (`> b` read in a
 * list item inside a quotation was a quotation of its own). An escaped mark
 * shows as itself, so the words read as the server shows them.
 *
 * @param line - The line.
 * @returns The words.
 */
export function asLazyWords(line: string): string {
  const words = line.replace(LEADING_SPACE, '');
  if (NUMBER_START.test(words)) {
    return words.replace(NUMBER_START, '$1\\$2');
  }
  return STARTS_A_BLOCK.test(words) ||
    RULE.test(words) ||
    UNDERLINE.test(words) ||
    DELIMITER_ROW.test(words)
    ? `\\${words}`
    : words;
}

/** A line whose words start with a `[`, after the marks of the blocks it starts: a link's definition may. */
const NAME_START = /^[ \t>*+\-\d.)]*\[/;

/** The end of a link's name in a definition. */
const NAME_END = /(?<!\\)\]:/;

/**
 * Follows a block's lines to tell whether its words so far may hold a link's
 * definition (`[x]: https://adiutor.dev`, its name may go over lines): a lazy
 * line under one mustn't be joined to it, as marked would read it as more of
 * the definition's address.
 *
 * @returns The follower: what takes each line (and whether it's a lazy one),
 *   and what tells whether the words so far may hold one.
 */
export function definitionsIn(): {
  push: (line: string, lazy?: boolean) => void;
  mayHold: () => boolean;
} {
  let started = false;
  let held = false;
  return {
    /**
     * Takes the next line.
     *
     * @param line - The line.
     * @param lazy - Whether it's a lazy one, which goes on in the words and starts none.
     */
    push: (line, lazy = false) => {
      if (BLANK_LINE.test(line)) {
        started = false;
        held = false;
        return;
      }
      started ||= !lazy && NAME_START.test(line);
      held ||= started && NAME_END.test(line);
    },
    /**
     * Whether the words so far may hold a definition.
     *
     * @returns Whether they may.
     */
    mayHold: () => held,
  };
}

/**
 * What stands for the line end before a lazy line while marked reads the
 * blocks it's in ({@link joinedLazyLine}): a control character, which no
 * saved text holds (`cleanMultilineText` takes them out), as the two below.
 */
export const LAZY_JOIN = '\u0000';

/** What stands for each space a lazy line starts with ({@link LAZY_JOIN}). */
const LAZY_SPACE = '\u0001';

/** What stands for each tab a lazy line starts with ({@link LAZY_JOIN}). */
const LAZY_TAB = '\u0002';

/** What {@link joinedLazyLine} wrote for a lazy line's start. */
const LAZY_START = new RegExp(`[${LAZY_JOIN}${LAZY_SPACE}${LAZY_TAB}]`, 'g');

/**
 * A lazy line as it's joined to the line above it: the line end before it and
 * the spaces and tabs it starts with each written as a character that stands
 * for it ({@link LAZY_JOIN}), so the text keeps its length. marked then takes
 * it as part of that line: it can start nothing (a heading's underline, a
 * table's row of dashes, code), and is read once, at every depth.
 *
 * @param line - The line.
 * @returns What goes after the line above, its end left out.
 */
export function joinedLazyLine(line: string): string {
  const indent = LEADING_SPACE.exec(line)?.[0] ?? '';
  return (
    LAZY_JOIN +
    indent.replace(/ /g, LAZY_SPACE).replace(/\t/g, LAZY_TAB) +
    line.slice(indent.length)
  );
}

/**
 * A text read from one with its lazy lines joined ({@link joinedLazyLine})
 * with each lazy line on a line of its own again, as it was written: the
 * reader takes the spaces before it off with the line break, where code that
 * runs on over it keeps them.
 *
 * @param text - The text.
 * @returns The text, its lazy lines apart.
 */
export function withLazyLinesApart(text: string): string {
  return text.includes(LAZY_JOIN)
    ? text.replace(LAZY_START, (start) => {
        if (start === LAZY_JOIN) {
          return '\n';
        }
        return start === LAZY_SPACE ? ' ' : '\t';
      })
    : text;
}

/** A block marked has read, as {@link putLazyLinesApart} looks at it. */
export interface LazyBlock {
  /** What kind of block it is. */
  type: string;
  /** It as written. */
  raw: string;
  /** Its words, as written (a paragraph's). */
  text?: string;
  /** Its pieces (a paragraph's, read once the whole text is), or its blocks. */
  tokens?: LazyBlock[];
}

/** A text waiting for its pieces to be read, as marked queues a paragraph's. */
export interface QueuedText {
  /** The text. */
  src: string;
  /** Where its pieces go. */
  tokens: unknown;
}

/** The blocks that put the lazy lines inside them apart themselves, as they're read. */
const PUTS_ITS_OWN_APART: ReadonlySet<string> = new Set(['list', 'taskList', 'blockquote']);

/**
 * Puts the lazy lines of a list item or a quotation on lines of their own
 * again ({@link withLazyLinesApart}) once its blocks are read from its text
 * with them joined: in the texts queued for their pieces, and in the blocks
 * (the rule that tells a task looks for a line's end in an item's first
 * words). A list or quotation inside it did so as it was read.
 *
 * @param blocks - The blocks.
 * @param queued - The texts their reading queued for their pieces.
 */
export function putLazyLinesApart(
  blocks: readonly LazyBlock[],
  queued: readonly QueuedText[],
): void {
  queued.forEach((entry) => {
    Object.assign(entry, { src: withLazyLinesApart(entry.src) });
  });
  /**
   * Puts the line ends back in a block, and in the blocks inside it.
   *
   * @param block - The block.
   */
  const apart = (block: LazyBlock) => {
    if (PUTS_ITS_OWN_APART.has(block.type)) {
      return;
    }
    Object.assign(block, { raw: withLazyLinesApart(block.raw) });
    if (block.text !== undefined) {
      Object.assign(block, { text: withLazyLinesApart(block.text) });
    }
    block.tokens?.forEach(apart);
  };
  blocks.forEach(apart);
}
