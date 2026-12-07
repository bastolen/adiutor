/**
 * @file Lists written so the server reads them as the editor holds them:
 * two bullet lists or two numbered lists, one right after the other, would
 * be read as one list, its numbers running on. Markdown starts a new list
 * where its marker changes, so a list right after another of its kind is
 * marked to be written with the other marker (`*` for `-`, `1)` for `1.`),
 * which the list items' writers in `editor-extensions.ts` follow. An item whose first line
 * shows nothing after its marker is written with a no-break space as its
 * words where a reader would otherwise take it for something else: a task
 * (`- [x] ` is the text "[x]"), or an item that a paragraph follows (an item
 * that starts with two empty lines ends there), and read back as an item
 * without words. What marked trims off a list's last item (a no-break space
 * at its end) is put back where the server keeps it ({@link putBackTrimmed}),
 * and an item's tabs after its indentation are read as written
 * ({@link itemTextAsWritten}). Loaded only with the editor (`MarkdownField`'s
 * `import()`).
 */
import type { JSONContent } from '@tiptap/react';

import { isBlank } from './editor-blank-lines';

/**
 * The lists that are written apart, by their marker. A list of things to
 * do isn't: the editor reads two of them with different markers as one,
 * and holds a list that mixes tasks and bullets (which the server reads as
 * one) as two, which are better kept one on the server.
 */
const LIST_MARKERS: Readonly<Record<string, 'bullet' | 'number'>> = {
  bulletList: 'bullet',
  orderedList: 'number',
};

/**
 * A document with each list that follows a list of the same kind marked
 * `apart`, to be written with the other marker, so the server reads two
 * lists where the editor has two. Only every other list of a run is marked,
 * so the markers alternate. Any other block between two lists keeps them
 * apart by itself, a blank paragraph too (it's written as a no-break space,
 * `editor-blank-lines.ts`).
 *
 * @param node - The document, or a block in it.
 * @returns The same, its lists marked.
 */
export function withListsApart(node: JSONContent): JSONContent {
  if (node.content === undefined) {
    return node;
  }
  let previous: { marker: 'bullet' | 'number'; apart: boolean } | null = null;
  const content = node.content.map((child) => {
    const block = withListsApart(child);
    const marker = child.type === undefined ? undefined : LIST_MARKERS[child.type];
    if (marker === undefined) {
      previous = null;
      return block;
    }
    const apart = previous?.marker === marker && !previous.apart;
    previous = { marker, apart };
    return apart ? { ...block, attrs: { ...block.attrs, apart: true } } : block;
  });
  return { ...node, content };
}

/**
 * Whether the list an item is in is to be written with the other marker
 * ({@link withListsApart}).
 *
 * @param list - The list's attributes, as the writer hands them to its items.
 * @returns Whether it is.
 */
export function isListApart(list: unknown): boolean {
  return typeof list === 'object' && list !== null && 'apart' in list && list.apart === true;
}

/**
 * A list item as written, with the other marker: `*` for `-`, and `)` after
 * a number in place of `.`.
 *
 * @param item - The item as Tiptap wrote it.
 * @returns The item with the other marker.
 */
export function withOtherMarker(item: string): string {
  if (item.startsWith('-')) {
    return `*${item.slice(1)}`;
  }
  return item.replace(/^(\d+)\./, '$1)');
}

/** The words an item without words is written with: a no-break space, as Tiptap writes a nested one. */
export const NO_WORDS = '&nbsp;';

/**
 * The blocks that may follow an item's marker on the next line when its
 * first line has nothing after the marker (`1.⏎   - b`), which every reader
 * keeps in the item: a list, a quote, code and a rule (written `***` in an
 * item, which is never a heading's underline). A paragraph or a table is
 * written after a blank line, and an item that starts with two empty lines
 * ends there; and the editor's reader took a heading there for the item's
 * words.
 */
const KEPT_AFTER_A_BARE_MARKER: ReadonlySet<string> = new Set([
  'bulletList',
  'orderedList',
  'taskList',
  'blockquote',
  'codeBlock',
  'horizontalRule',
]);

/**
 * Whether a block is a numbered list that starts at another number than 1
 * (0 too), which Markdown doesn't let start right under a paragraph (`99. x`
 * there is more of the paragraph's words), so it needs a blank line before it.
 *
 * @param block - The block.
 * @returns Whether it is.
 */
export function startsAtOtherNumber(block: JSONContent): boolean {
  const start: unknown = block.attrs?.start;
  return block.type === 'orderedList' && typeof start === 'number' && start !== 1;
}

/**
 * Whether a block stays in a list item after the item's marker alone, on
 * the next line: one of {@link KEPT_AFTER_A_BARE_MARKER}, but not a numbered
 * list that's written after a blank line ({@link startsAtOtherNumber}).
 *
 * @param block - The block after the item's first paragraph.
 * @returns Whether it stays.
 */
function staysAfterABareMarker(block: JSONContent): boolean {
  return KEPT_AFTER_A_BARE_MARKER.has(block.type ?? '') && !startsAtOtherNumber(block);
}

/**
 * A list item's first line as written when it shows nothing after the
 * marker: a first paragraph that's empty, only spaces, tabs or line breaks,
 * or a no-break space typed alone is written as nothing after it
 * (`itemHelpers` in `editor-extensions.ts`).
 */
const BARE_ITEM_LINE = /^([-*+]|\d{1,9}[.)]) (?=\n|$)/;

/** A task's first line as written when it shows nothing after the box, as {@link BARE_ITEM_LINE}. */
const BARE_TASK_LINE = /^(- \[[ x]\] )(?=\n|$)/;

/**
 * A list item as written, its first line decided by what it shows: when
 * nothing follows the marker on it ({@link BARE_ITEM_LINE}), the marker alone
 * (`1.⏎   - b`), which every reader takes for an item; or {@link NO_WORDS}
 * after it where a reader would otherwise lose what follows: in a nested
 * list, which starts right under the words above, where an empty item can't
 * start a list, and before a block that wouldn't stay in the item
 * ({@link staysAfterABareMarker}), such as a paragraph after a blank line
 * (an item that starts with two empty lines ends there).
 *
 * @param written - The item as Tiptap wrote it.
 * @param item - The item, as the editor's JSON.
 * @param nested - Whether its list is inside another.
 * @returns The item, its first line kept.
 */
export function withItemsFirstLine(written: string, item: JSONContent, nested: boolean): string {
  const next = item.content?.[1];
  const needsWords = nested || (next !== undefined && !staysAfterABareMarker(next));
  return written.replace(BARE_ITEM_LINE, needsWords ? `$1 ${NO_WORDS}` : '$1');
}

/**
 * A task as written, with {@link NO_WORDS} as its words when nothing
 * follows its box on its first line ({@link BARE_TASK_LINE}): the server
 * takes a box with nothing after it (`- [x] `) for the text "[x]".
 *
 * @param written - The task as Tiptap wrote it.
 * @returns The task, with words after its box.
 */
export function withTasksFirstLine(written: string): string {
  return written.replace(BARE_TASK_LINE, `$1${NO_WORDS}`);
}

/**
 * A list item or a task as read, its first paragraph empty when it shows
 * nothing, as Tiptap reads a paragraph of only a no-break space: what an
 * item without words is written with ({@link NO_WORDS}), and a space no one
 * sees. A first paragraph of blank lines (`&nbsp;  \n&nbsp;`, as a blank
 * paragraph is written) keeps only its line breaks. So an item written
 * without words reads back without words, and saving it again writes the
 * same text.
 *
 * @param item - The item, as the editor's JSON.
 * @returns The same, its first paragraph without words if it showed nothing.
 */
export function withNoWordsRead(item: JSONContent): JSONContent {
  const [first, ...rest] = item.content ?? [];
  const words = first?.type === 'paragraph' ? first.content : undefined;
  if (words === undefined || words.length === 0 || !isBlank(words)) {
    return item;
  }
  const lineBreaks = words.filter((node) => node.type === 'hardBreak');
  return { ...item, content: [{ ...first, content: lineBreaks }, ...rest] };
}

/**
 * What the reader notes on a list it makes, of the list it came from in the
 * text, so lists it made of one list there are joined again
 * ({@link withBoxListsJoined}).
 */
export interface ListSource {
  /** The list as written, the same for every list made of it. */
  listSource?: string;
  /** The marker its items are written with (`-`, `*` or `+`). */
  listMarker?: string;
  /**
   * The marker of the list it goes on in, when it's the last of the lists
   * made of a list of tasks and a bullet list with that marker may follow
   * it: the same list in the text.
   */
  joinsNextWith?: string;
}

/**
 * Whether a list the reader made goes on in the bullet list after it, as
 * one list in the text: both made of the same list there, or the one
 * before ends a list of tasks that the next goes on (same marker).
 *
 * @param previous - The list before.
 * @param next - The list after it.
 * @returns Whether they're one list.
 */
function goesOnIn(previous: JSONContent & ListSource, next: JSONContent & ListSource): boolean {
  if (previous.type !== 'bulletList' || next.type !== 'bulletList') {
    return false;
  }
  return (
    (previous.listSource !== undefined && previous.listSource === next.listSource) ||
    (previous.joinsNextWith !== undefined && previous.joinsNextWith === next.listMarker)
  );
}

/**
 * A node as the reader made it, without the notes it took of where its
 * lists came from ({@link ListSource}).
 *
 * @param node - The node.
 * @returns The same, without them.
 */
function withoutListSource(node: JSONContent & ListSource): JSONContent {
  const rest: JSONContent & ListSource = { ...node };
  delete rest.listSource;
  delete rest.listMarker;
  delete rest.joinsNextWith;
  return rest;
}

/**
 * Blocks with the bullet lists among them that are one list in the text
 * joined, and so inside each of them, the notes on the blocks themselves
 * kept for their own joining ({@link withBoxListsJoined}).
 *
 * @param blocks - The blocks, as the reader made them.
 * @returns The same, their lists joined.
 */
function joinedLists(blocks: readonly (JSONContent & ListSource)[]): (JSONContent & ListSource)[] {
  const joined: (JSONContent & ListSource)[] = [];
  blocks.forEach((block) => {
    const previous = joined.at(-1);
    const read =
      block.content === undefined
        ? block
        : { ...block, content: joinedLists(block.content).map(withoutListSource) };
    if (previous !== undefined && goesOnIn(previous, read)) {
      joined[joined.length - 1] = {
        ...previous,
        content: [...(previous.content ?? []), ...(read.content ?? [])],
        listSource: read.listSource,
        joinsNextWith: read.joinsNextWith,
      };
    } else {
      joined.push(read);
    }
  });
  return joined;
}

/**
 * A document as the reader made it, with the bullet lists it made of one
 * list in the text joined again: a box with no words is a bullet list's
 * item (text to the server), which the reader of a list of tasks, or Tiptap
 * splitting a list that mixes tasks and bullets, makes a list of its own,
 * though it stands among bullet items in one list (`- [x] ⏎- a`). Kept
 * apart, the editor would show two lists, and write them apart (`* a`,
 * {@link withListsApart}). Lists of tasks stay lists of their own, as the
 * editor can't mix kinds of item. The notes are taken off.
 *
 * @param node - The document, or a node in it.
 * @returns The same, its lists joined.
 */
export function withBoxListsJoined(node: JSONContent): JSONContent {
  return node.content === undefined
    ? withoutListSource(node)
    : { ...withoutListSource(node), content: joinedLists(node.content).map(withoutListSource) };
}

/** A line that's blank to Markdown: only spaces and tabs, which ends a list. */
const MARKDOWN_BLANK = /^[ \t\r]*$/;

/**
 * What marked's list reader trimmed off a list's last item and left to read
 * again. It trims the end of a list as JavaScript trims, so a no-break space
 * (or another space Markdown counts as a character) at the end of the last
 * item, or a line of only such spaces under it, was cut off the item, and
 * read again as a paragraph of its own, though the server keeps it in the
 * item. It's the spaces the text goes on with, up to the end of the last
 * line among them that holds such a space, and never past a blank line,
 * which ends the list.
 *
 * @param src - The text left to read, right after the list as marked read it.
 * @returns What was trimmed off the item, or nothing when no such space was.
 */
export function trimmedOffAList(src: string): string | null {
  const spaces = /^\s*/.exec(src)?.[0] ?? '';
  const lines = spaces.split('\n');
  let end = -1;
  let offset = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (index > 0 && MARKDOWN_BLANK.test(line)) {
      break;
    }
    if (!MARKDOWN_BLANK.test(line)) {
      end = offset + line.length;
    }
    offset += line.length + 1;
  }
  return end < 0 ? null : spaces.slice(0, end);
}

/**
 * A block marked has read, as far as {@link putBackTrimmed} looks at it: a
 * list, its item, a quote, a paragraph (`text` in a list item whose words
 * aren't apart), code or another block.
 */
export interface ReadBlock {
  /** Its kind. */
  type: string;
  /** It as written. */
  raw: string;
  /** Its words as read, or an item's content without its marker and indentation. */
  text?: string;
  /** The pieces of a paragraph's words, or the blocks of an item or a quote. */
  tokens?: ReadBlock[];
  /** A list's items. */
  items?: ReadBlock[];
  /** Whether an item is a task. */
  task?: boolean;
  /** Whether a list's items stand apart, their words paragraphs. */
  loose?: boolean;
}

/** How marked reads again what {@link putBackTrimmed} puts back. */
export interface ListReaders {
  /**
   * Reads words into their pieces (marked fills them in once the whole text
   * is read), after those already in `into` when it's given.
   */
  words: (text: string, into?: ReadBlock[]) => ReadBlock[];
  /** Reads a list item's content into its blocks. */
  blocks: (text: string) => ReadBlock[];
}

/**
 * A list item's first line as marked's list reader takes it apart: up to
 * three spaces and the marker (the first group), and the rest of the line.
 */
const ITEM_FIRST_LINE = /^( {0,3}(?:[*+-]|\d{1,9}[.)]))([^\n]*)/;

/** The first character of a line that isn't a space or a tab. */
const LINE_WORDS = /[^ \t]/;

/**
 * A line with each tab as the spaces up to its tab stop, from the column the
 * line starts at, as marked spaces an item's first line.
 *
 * @param line - The line.
 * @param column - The column it starts at.
 * @returns The line, spaced.
 */
function withTabStops(line: string, column: number): string {
  let at = column;
  let spaced = '';
  for (const character of line) {
    if (character === '\t') {
      const width = 4 - (at % 4);
      spaced += ' '.repeat(width);
      at += width;
    } else {
      spaced += character;
      at += 1;
    }
  }
  return spaced;
}

/**
 * A line of an item as marked's list reader made it, with everything from
 * its first character that isn't a space or a tab as written: its
 * indentation as marked counted it, and every tab after it kept.
 *
 * @param spaced - The line as marked made it (tabs as spaces).
 * @param written - The line as written.
 * @returns The line.
 */
function withWordsAsWritten(spaced: string, written: string): string {
  const words = LINE_WORDS.exec(written);
  return words === null
    ? spaced
    : spaced.slice(0, spaced.search(/[^ ]/)) + written.slice(words.index);
}

/**
 * How far an item's content is indented, as marked counts it from its first
 * line: past the marker and the spaces after it, or one space past the
 * marker when four or more follow (the words are code) or none of its own.
 *
 * @param marker - The marker, with the spaces before it.
 * @param spaced - The rest of the first line, its tabs as spaces ({@link withTabStops}).
 * @returns How many columns its lines are indented.
 */
function contentIndent(marker: string, spaced: string): number {
  if (spaced.trim() === '') {
    return marker.length + 1;
  }
  const words = spaced.search(/[^ ]/);
  return marker.length + (words > 4 ? 1 : words);
}

/**
 * A line shaped like a setext heading's underline (`=` or `-`, spaces and
 * tabs after it). As a list item's lazy line it goes on with the words
 * above it ({@link itemTextAsWritten}).
 */
const LAZY_UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/;

/** A line that starts or ends a block of code, after the markers of lists and quotes it's in. */
const FENCE_LINE = /^(?:[ \t>]|(?:[*+-]|\d{1,9}[.)])[ \t])*(?:`{3,}[^`]*|~{3,}.*)$/;

/** A later line of an item shaped like a setext heading's underline ({@link LAZY_UNDERLINE}). */
const UNDERLINE_LATER = /\n {0,3}(?:=+|-+)[ \t]*(?=\n|$)/;

/**
 * A list item's text with the tabs after each line's indentation as
 * written, as CommonMark keeps them: marked's list reader turns every tab of
 * an item's first line into spaces up to its tab stop, and every tab of its
 * later lines into four spaces, so a tab between words, in code or in a
 * table's cell was read as spaces, where the server keeps it. Which lines
 * are the item's and how far they're indented stay as marked decided (by
 * its own rules, from the item as written), but a lazy line (one less
 * indented, which goes on with the words above it) shaped like a setext
 * heading's underline gets a backslash, which keeps it words
 * ({@link LAZY_UNDERLINE}), also in a list inside the item: CommonMark never
 * reads a lazy line as an underline. Not inside a block of code, which marked
 * takes such a line into, where the backslash would show. Nothing for an item marked read so
 * already, or a task, whose box marked reads from the spaces after it.
 *
 * @param item - The item, as marked read it.
 * @param last - Whether it's its list's last item, whose end marked trims.
 * @returns Its text, or nothing where marked's stands.
 */
export function itemTextAsWritten(item: ReadBlock, last: boolean): string | null {
  if (item.task === true || (!item.raw.includes('\t') && !UNDERLINE_LATER.test(item.raw))) {
    return null;
  }
  const lines = item.raw.split('\n');
  if (lines.at(-1) === '') {
    lines.pop();
  }
  const [first = '', ...later] = lines;
  const start = ITEM_FIRST_LINE.exec(first);
  if (start === null) {
    return null;
  }
  const [, marker = '', rest = ''] = start;
  const spaced = withTabStops(rest, marker.length);
  const indent = contentIndent(marker, spaced);
  const text: string[] = [];
  /** Which lines are lazy ones shaped like an underline. */
  const lazy = new Set<number>();
  if (spaced.trim() === '') {
    // An empty item that a blank line ends holds nothing, as marked reads it.
    if (later[0] !== undefined && MARKDOWN_BLANK.test(later[0])) {
      return null;
    }
    text.push('');
  } else {
    text.push(withWordsAsWritten(spaced.slice(indent - marker.length), rest));
  }
  later.forEach((line) => {
    const fourSpaced = line.replace(/\t/g, '    ');
    if (line.trim() === '') {
      // Blank to marked (JavaScript's spaces): only what's past the indentation, as marked keeps it.
      text.push(fourSpaced.slice(indent));
    } else {
      const inItem = fourSpaced.search(/[^ ]/) >= indent;
      if (!inItem && LAZY_UNDERLINE.test(line)) {
        lazy.add(text.length);
      }
      text.push(inItem ? withWordsAsWritten(fourSpaced.slice(indent), line) : line);
    }
  });
  let inCode = false;
  text.forEach((line, index) => {
    if (FENCE_LINE.test(line)) {
      inCode = !inCode;
    } else if (!inCode && lazy.has(index)) {
      text[index] = line.replace(/[=-]/, '\\$&');
    }
  });
  const joined = text.join('\n');
  const read = last ? joined.trimEnd() : joined;
  return read === item.text ? null : read;
}

/** The spaces and tabs a line starts with, which a paragraph's later line drops. */
const LINE_START_SPACES = /^[ \t]+/;

/**
 * A text with its spaces that Markdown counts as characters (a no-break
 * space) as references (`&#xa0;`), which marked reads as words: it reads no
 * line break before a line of only such spaces, and trims them as
 * JavaScript does. Never right after words, where a backslash before it
 * would escape its `&` and an address written out would run on into it.
 *
 * @param text - The text.
 * @returns The same, those spaces as references.
 */
const withCharacterSpacesAsReferences = (text: string) =>
  text.replace(/[^\S\n\r \t]/g, (space) => `&#x${space.charCodeAt(0).toString(16)};`);

/**
 * A list item's last block, found inside its last list or quote where it
 * ends with one, and whether the editor reads its words from their pieces:
 * a paragraph, or the words an item starts with (the editor reads any other
 * `text` in an item as it was written). Nothing for a task, whose box marked
 * reads its own way.
 *
 * @param item - The item.
 * @returns The block, or nothing.
 */
function lastBlockOf(item: ReadBlock): { block: ReadBlock; readsWords: boolean } | null {
  let blocks = item.tokens ?? [];
  let inItem = true;
  for (;;) {
    const index = blocks.findLastIndex((block) => block.type !== 'space');
    const block = blocks[index];
    if (block === undefined) {
      return null;
    }
    if (block.type === 'list') {
      const last = block.items?.at(-1);
      if (last === undefined || last.task === true) {
        return null;
      }
      blocks = last.tokens ?? [];
      inItem = true;
    } else if (block.type === 'blockquote') {
      blocks = block.tokens ?? [];
      inItem = false;
    } else {
      const firstWords =
        block.type === 'text' &&
        inItem &&
        index === 0 &&
        !blocks.some((other) => other.type === 'paragraph');
      return { block, readsWords: block.type === 'paragraph' || firstWords };
    }
  }
}

/**
 * The lines under a list item's last block that CommonMark keeps in the
 * item: those indented at least as far as its content, up to the first that
 * isn't, without that indentation (their tabs as spaces). They're read with
 * the item's blocks as written, so marked decides what they are: more of
 * its code (indented four more), a paragraph, or more of a list inside it.
 *
 * @param item - The item, as marked read it.
 * @param under - The lines under it, as written.
 * @returns The lines that are the item's, unindented.
 */
function linesInItem(item: ReadBlock, under: readonly string[]): string[] {
  const start = ITEM_FIRST_LINE.exec(item.raw);
  if (start === null) {
    return [];
  }
  const [, marker = '', rest = ''] = start;
  const indent = contentIndent(marker, withTabStops(rest, marker.length));
  const lines: string[] = [];
  for (const line of under) {
    const spaced = withTabStops(line, 0);
    if (spaced.search(/[^ ]/) < indent) {
      break;
    }
    lines.push(spaced.slice(indent));
  }
  return lines;
}

/**
 * Reads the references a heading's words end with apart from the words
 * ({@link withCharacterSpacesAsReferences}), as the spaces they stand for
 * are: read with them, a backslash before them would escape the first `&`
 * and an address written out would run on into them, where the server
 * reads the space after the backslash or the address.
 *
 * @param heading - The heading as marked read it again, changed in place.
 * @param end - The references its words end with.
 * @param read - How marked reads words.
 */
function withEndReadApart(heading: ReadBlock | undefined, end: string, read: ListReaders): void {
  const words = heading?.text ?? '';
  if (heading?.type !== 'heading' || end === '' || !words.endsWith(end)) {
    return;
  }
  const tokens = read.words(words.slice(0, words.length - end.length));
  read.words(end, tokens);
  Object.assign(heading, { tokens });
}

/**
 * An item's blocks, read again, as paragraphs where its list is loose, as
 * marked's list reader makes them.
 *
 * @param blocks - The blocks.
 * @param list - The item's list.
 * @returns The blocks.
 */
function asItemBlocks(blocks: ReadBlock[], list: ReadBlock): ReadBlock[] {
  return list.loose === true
    ? blocks.map((block) => (block.type === 'text' ? { ...block, type: 'paragraph' } : block))
    : blocks;
}

/**
 * The blocks that take back what marked trimmed as it was written
 * ({@link putBackTrimmed}): code, where a reference would show as written
 * and grow with every save, and a table and a list of tasks, whose own
 * readers keep a no-break space.
 */
const READ_AS_WRITTEN: ReadonlySet<string> = new Set(['code', 'table', 'taskList']);

/**
 * Puts what marked trimmed off a list's last item ({@link trimmedOffAList})
 * back where the server keeps it, reading it once, so a long run of lines
 * costs no more than its length:
 *
 * - When the item holds nothing (`2. ⍽`, its line blank to marked), or ends
 *   with such an item, the rest of its line goes back as references, and its
 *   blocks are read again: an item inside then holds it, and a number or
 *   bullet right before it is words (`- 1.⍽`), as only a space or tab makes
 *   it an item's marker. The spaces and tabs after the item's own marker
 *   stay out, or they'd make it code (`1.⇥⍽`).
 * - When the item ends with words the editor reads (a paragraph, also in a
 *   list or quote inside it), all of it goes on with them, each line under
 *   them a later line of theirs, as CommonMark reads a line under a
 *   paragraph: without the spaces and tabs it starts with, its no-break
 *   spaces as references ({@link withCharacterSpacesAsReferences}). The
 *   rest of the words' own line goes on as written, which marked keeps.
 * - When it ends with code or another block, only the rest of its last line
 *   goes back, as written into some ({@link READ_AS_WRITTEN}), as
 *   references into others (read apart from a heading's words,
 *   {@link withEndReadApart}), and the item's blocks are
 *   read again with it. The lines under it are left to be read after the
 *   list: CommonMark goes on with nothing but a paragraph on a line that
 *   isn't indented.
 * - When it ends with words the editor reads as written (after a list in
 *   the item, `- a⏎  - b⏎  c⍽`), the spaces are dropped, as the editor
 *   can't read references there: read after the list, they made a
 *   paragraph there that readers don't see.
 * - A task's box is read marked's way, so its words lose the spaces.
 *
 * @param list - The list as marked read it, changed in place.
 * @param trimmed - What was trimmed off its last item.
 * @param read - How marked reads words and an item's blocks again.
 * @returns How much of what was trimmed went back, from its start.
 */
export function putBackTrimmed(list: ReadBlock, trimmed: string, read: ListReaders): number {
  const item = list.items?.at(-1);
  if (item === undefined || item.task === true) {
    return trimmed.length;
  }
  const last = lastBlockOf(item);
  const [rest = '', ...under] = trimmed.split('\n');
  if (last?.readsWords === true) {
    const added = [
      rest,
      ...under.map((line) => withCharacterSpacesAsReferences(line.replace(LINE_START_SPACES, ''))),
    ].join('\n');
    const words = last.block;
    words.text = `${words.text ?? ''}${added}`;
    words.tokens = read.words(words.text);
    words.raw += trimmed;
    item.text = `${item.text ?? ''}${added}`;
    item.raw += trimmed;
    Object.assign(list, { raw: `${list.raw}${trimmed}` });
    return trimmed.length;
  }
  if (last === null && rest !== '') {
    const line = `${item.text ?? ''}${withCharacterSpacesAsReferences(rest)}`;
    const text = line.replace(LINE_START_SPACES, '');
    item.tokens = asItemBlocks(read.blocks(text), list);
    item.text = text;
    item.raw += rest;
    Object.assign(list, { raw: `${list.raw}${rest}` });
    return rest.length;
  }
  if (last === null) {
    return 0;
  }
  if (last.block.type === 'text') {
    return trimmed.length;
  }
  const kept = READ_AS_WRITTEN.has(last.block.type) ? rest : withCharacterSpacesAsReferences(rest);
  const inItem = linesInItem(item, under);
  if (kept === '' && inItem.length === 0) {
    return 0;
  }
  const at = (item.tokens ?? []).indexOf(last.block);
  const text = [`${item.text ?? ''}${kept}`, ...inItem].join('\n');
  const blocks = read.blocks(text);
  if (last.block.type === 'heading') {
    withEndReadApart(blocks[at], kept.replace(/[ \t]+$/, ''), read);
  }
  item.tokens = asItemBlocks(blocks, list);
  item.text = text;
  const back = [rest, ...under.slice(0, inItem.length)].join('\n');
  item.raw += back;
  Object.assign(list, { raw: `${list.raw}${back}` });
  return back.length;
}
