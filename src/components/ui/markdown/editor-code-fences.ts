/**
 * @file A block of code as the editor reads and writes it, so a block is kept
 * as the server reads it:
 *
 * - **Its fences** start and end where micromark starts and ends them: a
 *   fence may be indented by up to three spaces (Tiptap dropped such a
 *   block, and saving deleted it), and its code loses the fence's indentation
 *   as CommonMark takes it off; a closing fence is the same mark, as long or
 *   longer, followed by nothing but spaces and tabs (marked also took one
 *   followed by other marks of a fence, and not one followed by a tab); a
 *   fence on a paragraph's last line starts a block (marked took it for more
 *   of the paragraph's words).
 * - **Indented code** loses four columns of indentation, a tab counted to
 *   its stop (marked took off the spaces before a tab and kept the tab).
 * - **Its language** is what the server takes from the info string after
 *   the opening fence: its first word, with its character references and
 *   escapes read (`js {1-3}` is in `js`, `c&plus;&plus;` in `c++`). The info
 *   string is kept as written and written back, so nothing after the
 *   language is lost.
 * - **It's written** with a fence longer than any run of its marks that
 *   starts a line of its code, so it doesn't end early.
 *
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import { decodeString } from 'micromark-util-decode-string';

import { cleanMultilineText } from '@/lib/requests';

/** A line that may open a block: its indentation, its run of fence marks and what follows them. */
const OPENING_LINE = /^([ \t]*)(`{3,}|~{3,})(.*)$/;

/**
 * A run of backticks that starts a line, after up to three spaces or tabs
 * (in a list item, a tab may reach its stop a column on): what could close a
 * fence.
 */
const BACKTICK_RUN = /^[ \t]{0,3}(`+)/gm;

/** A run of tildes that starts a line, after up to three spaces or tabs: what could close a tilde fence. */
const TILDE_RUN = /^[ \t]{0,3}(~+)/gm;

/** How far indented code is indented: four columns, so a fence may be by fewer. */
const CODE_INDENT = 4;

/**
 * A fence that breaks into a paragraph or ends a table, as marked's rules for
 * them write it: only when a line break follows it.
 */
export const FENCE_BEFORE_LINE_BREAK = ' {0,3}(?:`{3,}(?=[^`\\n]*\\n)|~{3,})[^\\n]*\\n';

/**
 * The same fence, as CommonMark reads it: also on the text's last line, so a
 * paragraph whose last line is three backticks is a paragraph and an empty
 * block of code, where marked read one paragraph.
 */
export const FENCE_BEFORE_LINE_END = ' {0,3}(?:`{3,}(?=[^`\\n]*(?:\\n|$))|~{3,})[^\\n]*(?:\\n|$)';

/** A block of code's opening fence, as {@link fenceOpening} reads it. */
interface Fence {
  /** Its mark: a backtick or a tilde. */
  mark: string;
  /** How many of them. */
  length: number;
  /** How many columns it's indented by. */
  columns: number;
  /** The info string after it, as written, with the spaces around it. */
  info: string;
}

/**
 * How far a line is indented, as CommonMark counts it: a space one column, a
 * tab up to the next stop of four.
 *
 * @param line - The line.
 * @returns Where its indentation ends, and the columns it takes.
 */
function indentationOf(line: string): { index: number; columns: number } {
  let columns = 0;
  let index = 0;
  for (; index < line.length; index += 1) {
    const character = line.charAt(index);
    if (character === '\t') {
      columns += 4 - (columns % 4);
    } else if (character === ' ') {
      columns += 1;
    } else {
      break;
    }
  }
  return { index, columns };
}

/**
 * A line of code without up to so many columns of indentation, as CommonMark
 * takes them off: spaces one column each, a tab up to the next stop of four
 * (what's left of a tab beyond them stays as spaces), and nothing else (a
 * no-break space is code).
 *
 * @param line - The line.
 * @param columns - How many columns to take off.
 * @returns The line.
 */
function withoutColumns(line: string, columns: number): string {
  let column = 0;
  let index = 0;
  while (column < columns && index < line.length) {
    const character = line.charAt(index);
    if (character === ' ') {
      column += 1;
    } else if (character === '\t') {
      const width = 4 - (column % 4);
      if (column + width > columns) {
        return ' '.repeat(column + width - columns) + line.slice(index + 1);
      }
      column += width;
    } else {
      break;
    }
    index += 1;
  }
  return line.slice(index);
}

/**
 * The fence a line opens, as micromark reads one: three or more backticks or
 * tildes, indented by fewer than four columns, and no backtick after a fence
 * of backticks.
 *
 * @param line - The line.
 * @returns The fence, or `null` where the line opens none.
 */
function fenceOpening(line: string): Fence | null {
  const [, indentation = '', marks = '', info = ''] = OPENING_LINE.exec(line) ?? [];
  const mark = marks.charAt(0);
  const { columns } = indentationOf(indentation);
  return mark === '' || columns >= CODE_INDENT || (mark === '`' && info.includes('`'))
    ? null
    : { mark, length: marks.length, columns, info };
}

/**
 * Whether a line closes a block, as micromark reads it: the same mark, as
 * many or more, indented by fewer than four columns and followed by nothing
 * but spaces and tabs.
 *
 * @param line - The line.
 * @param fence - The fence that's open.
 * @returns Whether it closes it.
 */
function closesFence(line: string, fence: Fence): boolean {
  const { index, columns } = indentationOf(line);
  let end = index;
  while (line.charAt(end) === fence.mark) {
    end += 1;
  }
  return (
    columns < CODE_INDENT &&
    end - index >= fence.length &&
    indentationOf(line.slice(end)).index === line.length - end
  );
}

/** A block of code with fences, as {@link fencedCodeAt} reads it. */
export interface FencedCode {
  /** The block as it was written, up to the end of its closing fence (or of the text). */
  raw: string;
  /** Its info string, as written: what follows the opening fence, without the spaces around it. */
  info: string;
  /** Its code. */
  code: string;
}

/**
 * A text without the spaces and tabs around it (a no-break space stays),
 * looked at once: a regular expression for the spaces at its end would look
 * at a long run of them again from each of its characters.
 *
 * @param text - The text.
 * @returns The text.
 */
function withoutSpaceAround(text: string): string {
  let from = 0;
  let to = text.length;
  while (from < to && (text.charAt(from) === ' ' || text.charAt(from) === '\t')) {
    from += 1;
  }
  while (to > from && (text.charAt(to - 1) === ' ' || text.charAt(to - 1) === '\t')) {
    to -= 1;
  }
  return text.slice(from, to);
}

/**
 * Reads a block of code with fences at the start of a text, as micromark
 * reads one: from a line that opens a fence ({@link fenceOpening}) to a line
 * that closes it ({@link closesFence}), or else to the text's end. Each line
 * of the code loses up to as many columns of indentation as the opening
 * fence has ({@link withoutColumns}).
 *
 * @param src - The text, from where the block may start.
 * @param itemFollows - Whether the text is a list item's with another after it, so a line break
 *   at its end is an empty line of the code; at any other end, it only ends the last line.
 * @returns The block, or `null` where none starts.
 */
export function fencedCodeAt(src: string, itemFollows = false): FencedCode | null {
  const firstLineEnd = src.indexOf('\n');
  const line = firstLineEnd === -1 ? src : src.slice(0, firstLineEnd);
  const fence = fenceOpening(line);
  if (fence === null) {
    return null;
  }
  const info = withoutSpaceAround(fence.info);
  const last = !itemFollows && src.endsWith('\n') ? src.length - 1 : src.length;
  const code: string[] = [];
  // Each line from where the last one ended, read one at a time so the text is looked at once.
  for (let end = line.length; end < last;) {
    const next = src.indexOf('\n', end + 1);
    const lineEnd = next === -1 ? src.length : next;
    const codeLine = src.slice(end + 1, lineEnd);
    if (closesFence(codeLine, fence)) {
      return { raw: src.slice(0, lineEnd), info, code: code.join('\n') };
    }
    code.push(withoutColumns(codeLine, fence.columns));
    end = lineEnd;
  }
  return { raw: src, info, code: code.join('\n') };
}

/** Indented code, as {@link indentedCodeAt} reads it. */
export interface IndentedCode {
  /** The block as it was written, with the blank lines after it. */
  raw: string;
  /** Its code. */
  code: string;
}

/**
 * Reads indented code at the start of a text, as the server reads it: lines
 * indented by four columns or more and the blank lines between them. Each
 * line loses four columns of indentation ({@link withoutColumns}; marked took
 * off the spaces before a tab and kept the tab). The code ends with its last
 * line indented that far, also a blank one, without the line end before an
 * empty one. The block takes the blank lines after it, as marked's did.
 *
 * @param src - The text, from where the block may start.
 * @returns The block, or `null` where none starts.
 */
export function indentedCodeAt(src: string): IndentedCode | null {
  const code: string[] = [];
  let lines = 0;
  let end = -1;
  for (let at = 0; at <= src.length;) {
    const next = src.indexOf('\n', at);
    const line = src.slice(at, next === -1 ? src.length : next);
    const { index, columns } = indentationOf(line);
    // A block never starts with a blank line: marked's reader takes those first.
    if ((index === line.length && end === -1) || (index < line.length && columns < CODE_INDENT)) {
      break;
    }
    code.push(withoutColumns(line, CODE_INDENT));
    lines = columns < CODE_INDENT ? lines : code.length;
    end = next === -1 ? src.length : next + 1;
    if (next === -1) {
      break;
    }
    at = end;
  }
  return end === -1
    ? null
    : { raw: src.slice(0, end), code: code.slice(0, lines).join('\n').replace(/\n$/, '') };
}

/**
 * The language of a block of code, as the server takes it from the info
 * string: its first word (up to a space or a tab), with its character
 * references and escapes read, up to any whitespace they stand for
 * (`js&#x20;ts` is in `js`, as is `js` and a no-break space and more).
 *
 * @param info - The info string, as written, or `null` for a block without one.
 * @returns The language, or `null` where it names none.
 */
export function codeLanguageOf(info: string | null): string | null {
  const word = /^[^ \t]*/.exec(info ?? '')?.[0] ?? '';
  return decodeString(word).split(/\s/)[0] || null;
}

/**
 * A part of a text as saving leaves it ({@link cleanMultilineText}, which
 * also trims a text's ends): without the characters that hide text, and with
 * a line break for each separator of lines. What could end a fence, or make
 * it longer, is looked for in that.
 *
 * @param part - The part.
 * @returns The same, as it will be read.
 */
const asSaved = (part: string) => cleanMultilineText(`.${part}.`).slice(1, -1);

/**
 * A language written as an info string's first word, so it reads back as
 * itself: a backslash and an `&` escaped (either could start an escape or a
 * character reference), and only up to any space or line break in it, which
 * would end the word (or the line, and with it the fence).
 *
 * @param language - The language.
 * @returns The language as Markdown.
 */
function writtenLanguage(language: string): string {
  return (asSaved(language).split(/\s/)[0] ?? '').replace(/[\\&]/g, (character) =>
    character === '&' ? '&amp;' : `\\${character}`,
  );
}

/**
 * The info string a block of code is written with: as it was written, while
 * it still names the block's language, so what follows the language is kept;
 * after the language was changed, the new language and what followed the old
 * one; nothing for a block whose language was taken off. One that saving
 * would change, or with a line break ({@link asSaved}), didn't come from a
 * saved text and is never written: what's after the break would be read as
 * more of the text. Pasted HTML can hold one (ProseMirror takes the
 * attributes of a block around a copied part from it as they are).
 *
 * @param language - The block's language, or `null`.
 * @param written - The info string the block was read with, or `null`.
 * @returns The info string.
 */
function writtenInfo(language: string | null, written: string | null): string {
  const info =
    written === null || written.includes('\n') || asSaved(written) !== written ? null : written;
  if (info !== null && codeLanguageOf(info) === language) {
    return info;
  }
  if (language === null) {
    return '';
  }
  const rest = /^[^ \t]*[ \t]+(.*)$/.exec(info ?? '')?.[1];
  return rest ? `${writtenLanguage(language)} ${rest}` : writtenLanguage(language);
}

/**
 * The fence for a block of code: one mark more than the longest run of them
 * that starts a line of the code, and at least three, so no line of the code
 * ends the block (a Markdown example holding a fence of its own), also once
 * it's saved ({@link asSaved}).
 *
 * @param code - The code.
 * @param mark - The fence's mark: a backtick, or a tilde.
 * @returns The fence.
 */
export function codeFence(code: string, mark: '`' | '~' = '`'): string {
  let longest = 2;
  [...asSaved(code).matchAll(mark === '`' ? BACKTICK_RUN : TILDE_RUN)].forEach((match) => {
    longest = Math.max(longest, match[1]?.length ?? 0);
  });
  return mark.repeat(longest + 1);
}

/**
 * A block of code as Markdown: its fence ({@link codeFence}), its info string
 * after it ({@link writtenInfo}), the code and the fence again. The fence is
 * of backticks, or of tildes when the info string holds a backtick, which a
 * backtick fence's can't; an info string that starts with the fence's mark
 * is written after a space, or it would lengthen the fence.
 *
 * @param code - The code, as Tiptap writes it.
 * @param language - The block's language, if it has one.
 * @param info - The info string the block was read with, if it was.
 * @returns The block as Markdown.
 */
export function writtenCodeBlock(
  code: string,
  language: string | null,
  info: string | null = null,
): string {
  const written = writtenInfo(language, info);
  const fence = codeFence(code, written.includes('`') ? '~' : '`');
  const space = written.startsWith(fence.charAt(0)) ? ' ' : '';
  return `${fence}${space}${written}\n${code}\n${fence}`;
}
