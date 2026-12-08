/**
 * @file Lists read as the server reads them, from what marked's own list
 * reader made of them (the editor's Markdown reader runs it for every list,
 * `setUpReader` in `editor-extensions.ts`):
 *
 * - **Tasks** by the server's rule ({@link taskOf}): an item is a task when
 *   its first block is words that start with a box (`[ ]`, `[x]`), then a
 *   line's end, or spaces and more words. Tiptap read lists of tasks by
 *   indentation alone, so it took code (`    - [ ] a`), a box after a
 *   no-break space or in code (`-     [x] a`), and the underlined heading
 *   `- [ ] a⏎  ---` for tasks; read a line under a task with one space more
 *   as a nested task; ended a task at a line that goes on in its words
 *   (`- [ ] a⏎b`); and read two lists of tasks with different markers as one.
 *   A list with a task is handed over as a list of tasks
 *   ({@link listAsTheServerReadsIt}), its other items as they are.
 * - **Lazy lines**: a line of an item's words written without the item's
 *   indentation goes on in the item only right under words: marked kept it
 *   after a quotation that ends in a heading (`- a⏎  > # b⏎c`), a table or
 *   code too, where the server ends the list. A list is read only up to such
 *   a line ({@link listTakesUpTo}), from its lines, each looked at once. And
 *   the lazy lines it takes are handed to marked joined to the line above
 *   ({@link withLazyLinesJoined}), and put on lines of their own again once
 *   it has read them (`putLazyLinesApart`): marked left the item at one under
 *   a line indented four columns more than the item's content
 *   (`- a⏎      b⏎c`), and made a heading's underline or a table's row of
 *   dashes of one (`- a⏎===`), where CommonMark reads more words.
 * - **Spaces**: marked looks for lines of only spaces, and trims a list's
 *   end, as JavaScript does, a no-break space too, so it ended an item at a
 *   line of one, or cut it off the last item and read it as a paragraph of
 *   its own; and it turned an item's tabs into spaces. It's handed the lines
 *   with their no-break spaces hidden ({@link withCharacterSpacesHidden}), to
 *   decide which lines are whose, and each item's blocks are read from its
 *   lines as written ({@link itemTextAsWritten}).
 *
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import {
  asLazyWords,
  definitionsIn,
  indentationOf,
  isLazyLine,
  joinedLazyLine,
  type LazyBlock,
  type QueuedText,
  type SpacedLine,
  withTabsAsSpaces,
  wordsAtTheEnd,
} from './editor-lazy-lines';

/** An item of a list marked has read. */
export interface ListItemRead<B extends LazyBlock> {
  /** What kind of item it is (`list_item`). */
  type: string;
  /** It as written, its marker and its lines. */
  raw: string;
  /** Its lines, without its marker and indentation, as marked reads its blocks from them. */
  text: string;
  /** Its blocks. */
  tokens: B[];
}

/** A list marked has read. */
export interface ListRead<B extends LazyBlock> {
  /** What kind of block it is (`list`). */
  type: string;
  /** It as written. */
  raw: string;
  /** Whether it's numbered. */
  ordered: boolean;
  /** Its items. */
  items: ListItemRead<B>[];
}

/** A task, as the editor's reader of a list of tasks takes it (Tiptap's task item reads it). */
export interface TaskRead<B extends LazyBlock> {
  /** What kind of item it is. */
  type: 'taskItem';
  /** It as written. */
  raw: string;
  /** Whether its box is ticked. */
  checked: boolean;
  /** Its words, after the box. */
  text: string;
  /** The pieces of its words, read once the whole text is. */
  tokens: LazyBlock[];
  /** Its blocks after its words. */
  nestedTokens: B[];
}

/** A list with tasks, which the editor's list of tasks reads: its tasks, and its other items as they are. */
export interface TaskListRead<B extends LazyBlock> {
  /** What kind of block it is. */
  type: 'taskList';
  /** It as written. */
  raw: string;
  /** Its items. */
  items: (TaskRead<B> | ListItemRead<B>)[];
}

/**
 * The start of a task's words, as the server reads one: a box (`[ ]`, a tab
 * in it, `[x]` or `[X]`) at the start of an item's first words, then the
 * line's end, or spaces or tabs and something after them. A box with nothing
 * after it, or anything else right after it (a no-break space too), is text.
 */
const TASK_START = /^\[([ \txX])\](?=\n|[ \t]+[^ \t])/;

/**
 * A task's box as it's taken off its words: the spaces after it, and a
 * line's end and the spaces after that (its words start on the next line,
 * which CommonMark reads without its indentation).
 */
const TASK_BOX = /^\[[ \txX]\][ \t]*(?:\n[ \t]*)?/;

/**
 * An item's lines that start with a box at their very start: on the line
 * after the marker, one that's indented further than the item's content is
 * text (`-⏎   [x] a`).
 */
const STARTS_AT_A_BOX = /^(?:[ \t]*\n)?\[/;

/**
 * An item's first line with only spaces after its marker: micromark then
 * takes no box on the next line for a task's (`- ⏎  [x] a`), where it does
 * after the marker alone (`-⏎  [x] a`).
 */
const SPACES_AFTER_THE_MARKER = /^ {0,3}[-+*][ \t]+(?:\n|$)/;

/**
 * What Tiptap takes for a task in a list it reads (`isTaskItem`), from the
 * item as written: a list that holds one is read by the editor's list of
 * tasks, never split by Tiptap, which would make a task of `- [x] ` (text to
 * the server) or of `-     [x] a` (code).
 */
const TASK_TO_TIPTAP = /^(\s*)[-+*]\s+\[([ xX])\]\s+/;

/**
 * Whether an item is a task to the server, and if so, its box: the item's
 * first block (after the empty lines marked reads first when its words start
 * on the line after its marker) is words that start with a box
 * ({@link TASK_START}, {@link STARTS_AT_A_BOX}), and its first line isn't only
 * spaces after the marker ({@link SPACES_AFTER_THE_MARKER}).
 *
 * @param item - The item as read.
 * @returns The task's words block, its place among the item's blocks, its
 *   words as the server reads them and whether it's ticked; `null` when it's
 *   no task.
 */
export function taskOf<B extends LazyBlock>(
  item: ListItemRead<B>,
): { block: B; at: number; words: string; checked: boolean } | null {
  const at = item.tokens.findIndex((block) => block.type !== 'space');
  const block = item.tokens[at];
  if (
    block === undefined ||
    (block.type !== 'text' && block.type !== 'paragraph') ||
    !STARTS_AT_A_BOX.test(item.text) ||
    SPACES_AFTER_THE_MARKER.test(item.raw)
  ) {
    return null;
  }
  const words = block.text ?? '';
  const box = TASK_START.exec(words);
  return box === null
    ? null
    : {
        block,
        at,
        words: words.replace(TASK_BOX, ''),
        checked: box[1] === 'x' || box[1] === 'X',
      };
}

/**
 * A list as the server reads it, from what marked read: a bullet list with a
 * task in it ({@link taskOf}), or an item Tiptap would take for one
 * ({@link TASK_TO_TIPTAP}), as a list of tasks: each task with its box taken
 * off its words (the text queued for its pieces changed before they're
 * read), the other items as they are.
 *
 * @param list - The list as read.
 * @param queuedTexts - Gives the texts the list's reading queued for their
 *   pieces, which a task's words are taken from (the box off).
 * @returns The list, or the list of tasks.
 */
export function listAsTheServerReadsIt<B extends LazyBlock>(
  list: ListRead<B>,
  queuedTexts: () => readonly QueuedText[],
): ListRead<B> | TaskListRead<B> {
  const tasks = list.ordered ? [] : list.items.map(taskOf);
  if (
    !tasks.some((task) => task !== null) &&
    !list.items.some(({ raw }) => TASK_TO_TIPTAP.test(raw))
  ) {
    return list;
  }
  const queued = new Map(queuedTexts().map((text) => [text.tokens, text]));
  const items = list.items.map((item, index): TaskRead<B> | ListItemRead<B> => {
    const task = tasks[index];
    if (task === null || task === undefined) {
      return item;
    }
    const pieces = task.block.tokens ?? [];
    const text = queued.get(pieces);
    if (text !== undefined) {
      text.src = task.words;
    }
    return {
      type: 'taskItem',
      raw: item.raw,
      checked: task.checked,
      text: task.words,
      tokens: pieces,
      nestedTokens: item.tokens.slice(task.at + 1),
    };
  });
  return { type: 'taskList', raw: list.raw, items };
}

/**
 * The start of a list item, as marked's list reader finds one: up to three
 * spaces and the marker (the first group), and the rest of the line after a
 * space or tab, or nothing (the second).
 */
const ITEM_START = /^( {0,3}(?:[*+-]|\d{1,9}[.)]))((?:[ \t][^\n]*)?)$/;

/** A rule, which marked's list reader takes for no item, also where it starts like one (`- - -`). */
const RULE = /^ {0,3}(?:(?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})$/;

/** A line of only spaces and tabs. */
const BLANK = /^[ \t]*$/;

/**
 * How far a line is indented, as marked's list reader counts it (a tab as
 * four spaces), read in place.
 *
 * @param src - The text.
 * @param at - Where the line starts.
 * @param end - Where it ends.
 * @returns The columns before its first character that isn't a space or tab, or -1 for an empty line.
 */
function indentationAt(src: string, at: number, end: number): number {
  let columns = 0;
  for (let place = at; place < end; place += 1) {
    const character = src.charAt(place);
    if (character === ' ') {
      columns += 1;
    } else if (character === '\t') {
      columns += 4;
    } else {
      return columns;
    }
  }
  return -1;
}

/**
 * An item's start as marked's list reader reads it: its marker, how far its
 * content is indented (past the marker and the spaces after it, or one space
 * past the marker when it's alone, or when five or more follow and the words
 * are code), and its first line's content, its tabs as spaces.
 *
 * @param start - The line, matched by {@link ITEM_START}.
 * @param inside - Whether the list is in another item or a quotation.
 * @returns What it holds.
 */
function itemStartOf(
  start: RegExpExecArray,
  inside: boolean,
): { marker: string; indent: number; content: string } {
  const lead = start[1] ?? '';
  const line = withTabsAsSpaces(start[2] ?? '', lead.length, inside).spaced;
  const marker = lead.trim();
  if (BLANK.test(line)) {
    return { marker, indent: lead.length + 1, content: '' };
  }
  let indent = line.search(/[^ ]/);
  indent = indent > 4 ? 1 : indent;
  return { marker, indent: indent + lead.length, content: line.slice(indent) };
}

/**
 * Whether two items' markers are of one list to marked: the same bullet, or
 * numbers with the same mark after them.
 *
 * @param first - The list's first item's marker.
 * @param next - Another item's marker.
 * @returns Whether they are.
 */
function sameList(first: string, next: string): boolean {
  const numbered = /^\d/;
  return numbered.test(first)
    ? numbered.test(next) && first.slice(-1) === next.slice(-1)
    : first === next;
}

/** How much of a text from a list's start the list takes, as the server reads it ({@link listTakesUpTo}). */
export interface ListExtent {
  /** Where the list ends: the start of the first line it doesn't take, or the text's end. */
  end: number;
  /**
   * Where each lazy line it takes starts, in order: written without its
   * item's indentation, it goes on in the item's words.
   */
  lazyLines: number[];
  /**
   * The ones of them that stay on a line of their own when their item is
   * read: after a link's definition ({@link definitionsIn}), or above a row of
   * dashes of the item's own, which makes it a table's header.
   */
  lazyApart: ReadonlySet<number>;
}

/**
 * How much of a text from a list's start the list takes, as the server reads
 * it: all of it marked's list reader would, but no lazy line (written
 * without its item's indentation) where the item's content up to it ends in
 * no words ({@link wordsAtTheEnd}): `- > # a⏎b`, `- [ ] a⏎    # h⏎b` and
 * `- -⏎--` end the list before `b` and `--` on the server, where marked kept
 * them. It follows marked's own rules for where an item and the list end,
 * from the lines alone, each looked at once, so the list is read once, up to
 * there (a line of only a no-break space is words, as to CommonMark), and
 * notes the lazy lines it takes, which marked doesn't always
 * ({@link withLazyLinesJoined}).
 *
 * @param src - The text from the list's start.
 * @param breaksIn - Whether the list breaks into words or something else open above it.
 * @param inside - Whether the list is in another item or a quotation.
 * @returns Where the list ends, and its lazy lines.
 */
export function listTakesUpTo(src: string, breaksIn = false, inside = false): ListExtent {
  const lazyLines: number[] = [];
  const lazyApart = new Set<number>();
  /**
   * Where the line that starts at a place in the text ends, so a list near
   * a long text's start costs no more than its own lines.
   *
   * @param at - Where it starts.
   * @returns Where it ends.
   */
  const lineEnd = (at: number) => {
    const end = src.indexOf('\n', at);
    return end === -1 ? src.length : end;
  };
  const firstLine = src.slice(0, lineEnd(0));
  const first = ITEM_START.exec(firstLine);
  if (first === null || RULE.test(firstLine)) {
    // No list: a rule of dashes starts like one (`- --`).
    return { end: src.length, lazyLines, lazyApart };
  }
  let item = itemStartOf(first, inside);
  const { marker } = item;
  let content = wordsAtTheEnd(breaksIn);
  content.push(item.content);
  let definitions = definitionsIn();
  definitions.push(item.content);
  // The item's lines not yet followed: only a lazy line needs to know what its content ends in.
  let unread: number[] = [];
  /**
   * Follows the item's lines up to here.
   *
   * @returns Whether the last one makes a table of the line above it.
   */
  const follow = (): boolean => {
    let table = false;
    for (const at of unread) {
      const line = withTabsAsSpaces(src.slice(at, lineEnd(at)), 0, inside).spaced;
      table = content.push(line, Math.min(item.indent, indentationOf(line))) === 'table';
      definitions.push(line);
    }
    unread = [];
    return table;
  };
  // The line above, when it's a lazy one joined to what's above it.
  let joinedAbove: number | null = null;
  let afterBlankLine = item.content === '';
  for (let offset = firstLine.length + 1; offset < src.length;) {
    const end = lineEnd(offset);
    const indentation = indentationAt(src, offset, end);
    if (indentation === -1 || indentation >= item.indent) {
      // Content of the item, or an empty line in it.
      unread.push(offset);
      if (joinedAbove !== null && follow()) {
        lazyApart.add(joinedAbove);
      }
      joinedAbove = null;
      afterBlankLine = indentation === -1;
    } else {
      const line = src.slice(offset, end);
      const start = ITEM_START.exec(line);
      if (start !== null && !RULE.test(line) && sameList(marker, start[1]?.trim() ?? '')) {
        item = itemStartOf(start, inside);
        content = wordsAtTheEnd();
        content.push(item.content);
        definitions = definitionsIn();
        definitions.push(item.content);
        unread = [];
        joinedAbove = null;
        afterBlankLine = item.content === '';
      } else if (afterBlankLine || !isLazyLine(line)) {
        // The list ends here by marked's own rules too.
        return { end: offset, lazyLines, lazyApart };
      } else {
        follow();
        if (!content.endsInWords()) {
          return { end: offset, lazyLines, lazyApart };
        }
        lazyLines.push(offset);
        if (definitions.mayHold()) {
          lazyApart.add(offset);
          joinedAbove = null;
        } else {
          joinedAbove = offset;
        }
        content.goOnLazily(line);
        definitions.push(line, true);
      }
    }
    offset = end + 1;
  }
  return { end: src.length, lazyLines, lazyApart };
}

/**
 * A text from a list's start up to the list's end ({@link listTakesUpTo})
 * with lazy lines the list takes joined to the line above each: the line
 * end before it and the spaces and tabs it starts with each written as a
 * character that stands for it (`LAZY_JOIN`), so the text keeps its
 * length and every place in it stays where it was. marked's list reader then
 * takes it into its item as part of the line above, at every depth, and
 * reads it once: it left the item at a lazy line under a line indented four
 * columns more than the item's content (`- a⏎      b⏎c`, more words of the
 * item to CommonMark, as an indented line can't start code under words), and
 * made a heading's underline or a table's row of dashes of one (`- a⏎===`),
 * where CommonMark reads more words. A list nested forty deep with a thousand
 * lazy lines in its last item reads them as one line at each depth, not a
 * thousand. `putLazyLinesApart` puts the line ends back once it's read.
 *
 * @param src - The text from the list's start.
 * @param end - Where the list ends.
 * @param lazyLines - Where the lazy lines to join start, in order.
 * @returns The text, up to the list's end.
 */
export function withLazyLinesJoined(
  src: string,
  end: number,
  lazyLines: readonly number[],
): string {
  let text = '';
  let from = 0;
  lazyLines.forEach((at) => {
    const found = src.indexOf('\n', at);
    const lineEnd = found === -1 ? src.length : found;
    text += src.slice(from, at - 1) + joinedLazyLine(src.slice(at, lineEnd));
    from = lineEnd;
  });
  return text + src.slice(from, end);
}

/** The spaces Markdown counts as characters (a no-break space) and JavaScript as spaces. */
const CHARACTER_SPACES = /[^\S\n\r \t]/g;

/** What stands for such a space while marked decides which lines are whose: a control character, no space to it. */
const HIDDEN_SPACE = '\u0003';

/**
 * A list's text as marked's list reader gets it, with the spaces Markdown
 * counts as characters hidden ({@link CHARACTER_SPACES}), each as one
 * character, so every place in the text stays: marked took a line of only a
 * no-break space for an empty one, which ends an item's words, and trimmed it
 * off a list's last item, then read it as a paragraph after the list. It
 * decides only which lines are whose: each item is read from its lines as
 * written ({@link itemTextAsWritten}).
 *
 * @param text - The text.
 * @returns The same, those spaces hidden.
 */
export const withCharacterSpacesHidden = (text: string) =>
  text.replace(CHARACTER_SPACES, HIDDEN_SPACE);

/**
 * The text a list item's blocks are read from: its lines without its marker
 * and their indentation, as marked's list reader makes it, but with the tabs
 * as CommonMark has them: one that tells what blocks inside the item the line
 * is in ({@link wordsAtTheEnd}) is the spaces it takes in the line as written,
 * and one in a line's words or code stays. marked turned each tab of an
 * item's first line into spaces up to its tab stop, and each of its later
 * lines into four spaces, so a tab between words, in code or in a table's
 * cell was read as spaces, and one after a nested item's marker could make
 * code of its words. A lazy line that stays on a line of its own
 * ({@link ListExtent}) is words that start no block ({@link asLazyWords}).
 *
 * @param raw - The item as written, its marker and its lines.
 * @param breaksIn - Whether the item starts where its list breaks into words
 *   or something else open above it.
 * @param inside - Whether its list is in another item or a quotation.
 * @returns Its text.
 */
export function itemTextAsWritten(raw: string, breaksIn = false, inside = false): string {
  const lines = raw.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  const [first = '', ...later] = lines;
  const start = ITEM_START.exec(first);
  if (start === null) {
    return raw;
  }
  const { indent, content } = itemStartOf(start, inside);
  if (content === '' && BLANK.test(later[0] ?? '')) {
    // An empty item that a blank line ends holds nothing, as marked reads it.
    return '';
  }
  const read = wordsAtTheEnd(breaksIn);
  /**
   * A line of the item's content, its words or code as written.
   *
   * @param line - The line.
   * @param line.spaced - The line as spaces.
   * @param line.written - What's handed on of it.
   * @param from - Where its content starts in it as spaces.
   * @returns Its content.
   */
  const inItem = ({ spaced, written }: SpacedLine, from: number) => {
    read.push(spaced, from);
    return written(from, read.counted());
  };
  const lead = start[1] ?? '';
  return [
    content === ''
      ? ''
      : inItem(withTabsAsSpaces(start[2] ?? '', lead.length, inside), indent - lead.length),
    ...later.map((lineAsWritten) => {
      const indentation = indentationAt(lineAsWritten, 0, lineAsWritten.length);
      if (indentation !== -1 && indentation < indent) {
        return asLazyWords(lineAsWritten);
      }
      // No further than its words: marked takes every tab for four columns, so it may give the item one indented less.
      const line = withTabsAsSpaces(lineAsWritten, 0, inside);
      return inItem(line, Math.min(indent, indentationOf(line.spaced)));
    }),
  ].join('\n');
}

/** What a list item holds that marked's own text of it changes: a tab, or a space it takes for a blank one. */
const CHANGED_BY_MARKED = /[^\S\n\r ]/;

/**
 * Gives each item of a list marked read the lines it has as written, and the
 * text its blocks are read from ({@link itemTextAsWritten}) where marked's
 * own differs: one that holds a tab or a no-break space, or a lazy line on a
 * line of its own. marked's items stand one after the other in the text.
 *
 * @param list - The list as marked read it from the text with its no-break spaces hidden.
 * @param text - The text as written, its lazy lines joined but those that stay apart.
 * @param lazyApart - Whether the list takes a lazy line that stays apart.
 * @param breaksIn - Whether the list breaks into words or something else open
 *   above it, where its first item starts.
 * @param inside - Whether the list is in another item or a quotation.
 */
export function withItemsAsWritten<B extends LazyBlock>(
  list: ListRead<B>,
  text: string,
  lazyApart: boolean,
  breaksIn: boolean,
  inside: boolean,
): void {
  let at = 0;
  list.items.forEach((item, index) => {
    const raw = text.slice(at, at + item.raw.length);
    at += item.raw.length;
    Object.assign(item, {
      raw,
      text:
        lazyApart || CHANGED_BY_MARKED.test(raw)
          ? itemTextAsWritten(raw, breaksIn && index === 0, inside)
          : item.text,
    });
  });
}
