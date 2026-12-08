/**
 * @file Which parts of a run of text the server shows in italics, in bold
 * and struck through, so the editor's Markdown reader reads the same ones.
 * The server pairs the runs of `*`, `_` and `~` in a text as micromark does
 * (`micromark-core-commonmark`, `lib/attention.js`, and
 * `micromark-extension-gfm-strikethrough`, `lib/syntax.js`). Marked looks for
 * each opening mark's closing one by rules of its own: it read `a*b**` as
 * italics, and `*a **b*c` as none. Loaded only with the editor
 * (`MarkdownField`'s `import()`).
 */

/** A part of a text in italics, in bold or struck through. */
export interface Formatting {
  /** What it is, by marked's name for it. */
  type: 'em' | 'strong' | 'del';
  /** Where it starts, its marks and all. */
  start: number;
  /** Where it ends, its marks and all. */
  end: number;
  /** How many marks it has on either side. */
  marks: number;
}

/** A run of the same mark, and what's left of it to pair. */
interface MarkRun {
  /** Its mark: `*`, `_` or `~`. */
  mark: string;
  /** Where the marks left to pair start: it closes with its first ones. */
  from: number;
  /** Where they end: it opens with its last ones. */
  to: number;
  /** Whether it may open formatting. */
  open: boolean;
  /** Whether it may close formatting. */
  close: boolean;
  /** Whether it's text by now: left between two runs that were paired. */
  text: boolean;
}

/** The marks of italics and bold, which micromark pairs in one go. */
const EMPHASIS = '*_';

/** The mark of strikethrough. */
const STRIKE = '~';

/** A run of `*`, of `_` or of one or two `~` (more of them are text). */
const MARK_RUN = /\*+|_+|(?<!~)~{1,2}(?!~)/g;

/**
 * How many runs of marks a text may have, as many as the server formats
 * (`MAX_EMPHASIS_RUNS` in `tree.ts`): it shows a text with more as plain
 * text. Pairing them costs up to the square of their number, so beyond it
 * marked's own reading stands.
 */
const MARK_RUNS_LIMIT = 2500;

/** Whitespace as micromark groups characters (`classifyCharacter`): Unicode whitespace or none. */
const WHITESPACE = /^$|\s/u;

/** Punctuation or a symbol as micromark groups characters (`classifyCharacter`). */
const PUNCTUATION = /[\p{P}\p{S}]/u;

/**
 * How micromark groups a character next to a run of marks: 1 for whitespace
 * (or nothing), 2 for punctuation, 0 for anything else.
 *
 * @param character - The character, or an empty string for none.
 * @returns Its group.
 */
function characterGroup(character: string): 0 | 1 | 2 {
  if (WHITESPACE.test(character)) {
    return 1;
  }
  return PUNCTUATION.test(character) ? 2 : 0;
}

/**
 * Whether a run of marks may open and may close formatting, as micromark
 * decides by the characters on either side of it (an `_` inside a word does
 * neither; a `~` next to a run of `*` or `_` counts as a mark, not as
 * punctuation).
 *
 * @param mark - The run's mark.
 * @param before - The character before the run.
 * @param after - The character after it.
 * @returns Whether it may open and whether it may close.
 */
export function runSides(
  mark: string,
  before: string,
  after: string,
): { open: boolean; close: boolean } {
  const groupBefore = characterGroup(before);
  const groupAfter = characterGroup(after);
  const open =
    groupAfter === 0 ||
    (groupAfter === 2 && groupBefore !== 0) ||
    (mark !== STRIKE && after === STRIKE);
  const close =
    groupBefore === 0 ||
    (groupBefore === 2 && groupAfter !== 0) ||
    (mark !== STRIKE && before === STRIKE);
  return mark === '_'
    ? { open: open && (groupBefore !== 0 || !close), close: close && (groupAfter !== 0 || !open) }
    : { open, close };
}

/**
 * Whether a run may be closed by a later one of the same mark, by what's
 * left of both: for `~` when they're as long, for `*` and `_` where
 * CommonMark's rule of three allows it (where one of them may both open and
 * close, their lengths may add up to a multiple of three only when the
 * closing one's is one: `a*b**` is no italics).
 *
 * @param opening - The earlier run.
 * @param closing - The later run, which may close.
 * @returns Whether they may be paired.
 */
function mayPair(opening: MarkRun, closing: MarkRun): boolean {
  const opened = opening.to - opening.from;
  const closed = closing.to - closing.from;
  if (opening.mark !== closing.mark || opening.text || !opening.open || opened === 0) {
    return false;
  }
  if (closing.mark === STRIKE) {
    return opened === closed;
  }
  return !((opening.close || closing.open) && closed % 3 !== 0 && (opened + closed) % 3 === 0);
}

/**
 * Pairs the runs of some marks as micromark does (`resolveAllAttention`,
 * `resolveAllStrikethrough`): each run that may close, from the first on,
 * closes the nearest run before it that it may, as long as any of it is
 * left. The other marks between the two are paired among themselves then,
 * and what's left between them is text from then on.
 *
 * @param runs - The runs, in order; what's left of them is kept on them.
 * @param marks - The marks to pair ({@link EMPHASIS} or {@link STRIKE}).
 * @returns The formatting they make.
 */
function pairRuns(runs: readonly MarkRun[], marks: string): Formatting[] {
  const found: Formatting[] = [];
  for (const [closer, closing] of runs.entries()) {
    let pairs = closing.close && marks.includes(closing.mark);
    while (pairs && !closing.text && closing.to > closing.from) {
      let opener = closer - 1;
      let opening = runs[opener];
      while (opening !== undefined && !mayPair(opening, closing)) {
        opener -= 1;
        opening = runs[opener];
      }
      if (opening === undefined) {
        pairs = false;
      } else {
        const used = Math.min(opening.to - opening.from, closing.to - closing.from, 2);
        opening.to -= used;
        closing.from += used;
        const bold = used === 2 ? 'strong' : 'em';
        found.push({
          type: closing.mark === STRIKE ? 'del' : bold,
          start: opening.to,
          end: closing.from,
          marks: used,
        });
        const between = runs.slice(opener + 1, closer);
        found.push(...pairRuns(between, marks === STRIKE ? EMPHASIS : STRIKE));
        for (const run of between) {
          run.text = true;
        }
      }
    }
  }
  return found;
}

/**
 * The formatting the server makes in a run of text. Micromark pairs the
 * marks it met first before the others, so those win where the two would
 * cross (`*a ~~b* c~~` is italics, `~~a *b~~ c*` struck through), and in a
 * link's text always those of strikethrough.
 *
 * @param text - The text.
 * @param masked - The same text, of the same length, with everything hidden in it whose marks
 *   aren't any: escapes, code, links, and addresses written out.
 * @param inLink - Whether it's a link's text, which has a square bracket on either side.
 * @returns The formatting, by where it starts, or `null` in a text with more marks than
 *   {@link MARK_RUNS_LIMIT}.
 */
export function formattingIn(
  text: string,
  masked: string,
  inLink = false,
): ReadonlyMap<number, Formatting> | null {
  const runs: MarkRun[] = [];
  for (const match of masked.matchAll(MARK_RUN)) {
    if (runs.length === MARK_RUNS_LIMIT) {
      return null;
    }
    const from = match.index;
    const to = from + match[0].length;
    const mark = match[0].charAt(0);
    const before = text.charAt(from - 1) || (inLink ? '[' : '');
    const after = text.charAt(to) || (inLink ? ']' : '');
    runs.push({ mark, from, to, ...runSides(mark, before, after), text: false });
  }
  const first = inLink || runs[0]?.mark === STRIKE ? STRIKE : EMPHASIS;
  const found = [...pairRuns(runs, first), ...pairRuns(runs, first === STRIKE ? EMPHASIS : STRIKE)];
  return new Map(found.map((formatting) => [formatting.start, formatting]));
}
