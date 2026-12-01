/**
 * @file A block of code's fences as the editor reads and writes them, so a
 * block is kept as the server reads it: a fence may be indented by up to
 * three spaces (Tiptap dropped such a block, and saving deleted it), its
 * code loses the fence's indentation as CommonMark takes it off, and a
 * block is written with a fence longer than any run of its marks that
 * starts a line of its code, so it doesn't end early.
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */

/** A block's opening fence, with the spaces before it. */
const OPENING_FENCE = /^( {0,3})(`{3,}|~{3,})/;

/** A run of backticks that starts a line, after up to three spaces: what would close a fence. */
const BACKTICK_RUN = /^ {0,3}(`+)/gm;

/** A run of tildes that starts a line, after up to three spaces: what would close a tilde fence. */
const TILDE_RUN = /^ {0,3}(~+)/gm;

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
 * A block of code's text as the server reads it. For a fence indented by N
 * spaces, CommonMark takes up to N columns of indentation off each line of
 * the code, so it's read again from the block as written: marked did it only
 * for a backtick fence, and only for lines indented as far as the fence (a
 * line indented less, or with a tab, kept its spaces; a no-break space was
 * taken). The block ends where marked ended it.
 *
 * @param raw - The block as it was written, fences and all.
 * @param text - The code as marked read it.
 * @returns The code.
 */
export function codeAsRead(raw: string, text: string): string {
  const opening = OPENING_FENCE.exec(raw);
  const indent = opening?.[1]?.length ?? 0;
  const fence = opening?.[2];
  if (fence === undefined || indent === 0) {
    return text;
  }
  const lines = raw.replace(/\n$/, '').split('\n').slice(1);
  // marked's end of a fence: the same fence, then more fence marks or spaces.
  const closing = new RegExp(`^ {0,3}${fence}[~\`]* *$`);
  const last = lines.at(-1);
  const code = last !== undefined && closing.test(last) ? lines.slice(0, -1) : lines;
  return code.map((line) => withoutColumns(line, indent)).join('\n');
}

/**
 * The fence for a block of code: one mark more than the longest run of them
 * that starts a line of the code, and at least three, so no line of the code
 * ends the block (a Markdown example holding a fence of its own).
 *
 * @param code - The code.
 * @param mark - The fence's mark: a backtick, or a tilde.
 * @returns The fence.
 */
export function codeFence(code: string, mark: '`' | '~' = '`'): string {
  let longest = 2;
  [...code.matchAll(mark === '`' ? BACKTICK_RUN : TILDE_RUN)].forEach((match) => {
    longest = Math.max(longest, match[1]?.length ?? 0);
  });
  return mark.repeat(longest + 1);
}

/**
 * A block of code as Markdown: its fence ({@link codeFence}), its language
 * after it, the code and the fence again. The fence is of backticks, or of
 * tildes when the language holds a backtick, which a backtick fence's
 * language can't.
 *
 * @param code - The code, as Tiptap writes it.
 * @param language - The block's language, if it has one.
 * @returns The block as Markdown.
 */
export function writtenCodeBlock(code: string, language: string | null): string {
  const fence = codeFence(code, language?.includes('`') === true ? '~' : '`');
  return `${fence}${language ?? ''}\n${code}\n${fence}`;
}
