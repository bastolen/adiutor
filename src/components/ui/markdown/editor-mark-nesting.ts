/**
 * @file The formatting of a text handed to Tiptap's Markdown writer so that
 * what it writes is the formatting the server shows. In the editor marks may
 * overlap ("one two" in bold, "two three" in italics); in Markdown they can
 * only nest. Tiptap wrote what it couldn't nest as HTML tags, which readers
 * saw (`**one *two*** <em>three</em>`), closed two marks before a line break
 * in the wrong order (`**~~a**~~`) and wrote code next to bold code as one
 * piece of code. Before a text is written, its marks are nested here: each
 * mark that can't go on inside another closes with it and opens again after
 * it (`**one *two*** *three*`). And where the server would take a mark for
 * text, by the characters on either side of it, the letter next to the mark
 * is written as a character reference (`**Price:**&#x35;0`, which shows "50"),
 * as a reference counts as punctuation there.
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import type { JSONContent } from '@tiptap/react';

import { defined } from '@/lib/defined';
import { referencedCharacter } from '@/lib/requests';

import { ADDRESS_START } from './editor-address-ends';
import { runSides } from './editor-emphasis';

/** A mark on a text, as the editor's JSON. */
type Mark = NonNullable<JSONContent['marks']>[number];

/**
 * What a mark gets in its attributes while a text is written: which opening
 * of a mark it belongs to, so Tiptap closes one opening and starts the next,
 * and for code its whole text, which says how many backticks it needs.
 */
interface NestedAttributes {
  /** The opening's number in its paragraph. */
  opening: number;
  /** The text of the piece of code it opens; only for code. */
  code?: string;
}

/** A mark while it's open. */
interface OpenMark {
  /** The mark, as the text has it. */
  mark: Mark;
  /** The same as it's handed to the writer, with {@link NestedAttributes}. */
  nested: Mark;
}

/** Marks in a row between two texts that the server reads as one: of the same character. */
interface MarksBetween {
  /** Their characters. */
  marks: string;
  /** Whether formatting closes with them. */
  closes: boolean;
  /** Whether formatting opens with them. */
  opens: boolean;
}

/** The place between two texts where marks close or open. */
interface Edge {
  /** The text before it, by its place in the paragraph. */
  before: number;
  /** What's written between the two. */
  between: readonly MarksBetween[];
}

/**
 * The character put before a letter that's written as a reference, until the
 * text is written ({@link withReferencesWritten}): for private use, which no
 * keyboard types, and none of those that stand for something else then
 * (`KEPT_OPEN`, `IMAGE_PLACE`).
 */
const AS_REFERENCE = '\uE008';

/** A letter to write as a reference, with the mark before it. */
const LETTER_AS_REFERENCE = new RegExp(`${AS_REFERENCE}(.)`, 'gu');

/** The characters a mark starts and ends with in Markdown; nothing for a mark it hasn't. */
const WRITTEN_MARKS: Readonly<Record<string, readonly [string, string]>> = {
  bold: ['**', '**'],
  italic: ['*', '*'],
  strike: ['~~', '~~'],
  link: ['[', ')'],
  code: ['`', '`'],
};

/** The characters of formatting, whose neighbours decide whether the server takes them for it. */
const FORMATTING = /[*~]/;

/**
 * A character that stands for something in Markdown while a text is written
 * (a held image, a kept address): all of them are written as punctuation.
 */
const STAND_IN = /[\uE000\uE005-\uE007]/;

/** A space, as micromark counts one next to a mark. */
const SPACE = /\s/u;

/** A text of only spaces. */
const ONLY_SPACES = /^\s+$/u;

/**
 * The last character of a text, whole: an emoji takes two places in JavaScript.
 *
 * @param text - The text.
 * @returns Its last character.
 */
function lastCharacter(text: string): string {
  const pair = text.slice(-2);
  return [...pair].length === 1 ? pair : text.slice(-1);
}

/**
 * Whether two marks are the same one going on: of the same kind, and a link
 * to the same address.
 *
 * @param one - A mark.
 * @param other - Another.
 * @returns Whether they are.
 */
const isSameMark = (one: Mark, other: Mark) =>
  one.type === other.type && JSON.stringify(one.attrs ?? {}) === JSON.stringify(other.attrs ?? {});

/**
 * Which piece of code a text belongs to: code next to code in other
 * formatting is a piece of its own.
 *
 * @param node - A node of a paragraph whose marks are nested.
 * @returns The number of the code's opening, or nothing for a text that isn't code.
 */
export function codePiece(node: JSONContent | undefined): unknown {
  const mark = node?.marks?.find(({ type }) => type === 'code');
  return mark === undefined ? undefined : (mark.attrs?.opening ?? 0);
}

/**
 * Whether a node of a paragraph's words is a text of only spaces; code of
 * only spaces shows its box, so it isn't.
 *
 * @param node - The node.
 * @returns Whether it is.
 */
const isOnlySpaces = (node: JSONContent) =>
  node.type === 'text' && ONLY_SPACES.test(node.text ?? '') && codePiece(node) === undefined;

/**
 * A paragraph's words with each text of only spaces, code aside, in the
 * formatting of the words on both sides of it only: formatting can't start
 * or end with a space in Markdown, so it's written outside the formatting
 * that does, and the words around it nest as they will once they're read
 * back.
 *
 * @param content - The paragraph's words.
 * @returns The same, the formatting at the edge of words without spaces.
 */
function withSpacesOutside(content: readonly JSONContent[]): JSONContent[] {
  /**
   * For each node, the marks that go on to it from the last words before it,
   * through every text of only spaces between.
   *
   * @param nodes - The nodes, in either order.
   * @returns The marks; none after something that isn't text.
   */
  const marksUpTo = (nodes: readonly JSONContent[]) => {
    let going: readonly Mark[] = [];
    return nodes.map((node) => {
      const marks = node.type === 'text' ? (node.marks ?? []) : [];
      going = isOnlySpaces(node)
        ? going.filter((mark) => marks.some((own) => isSameMark(own, mark)))
        : marks;
      return going;
    });
  };
  const before = marksUpTo(content);
  const after = marksUpTo([...content].reverse()).reverse();
  return content.map((node, index) =>
    isOnlySpaces(node)
      ? {
          ...node,
          marks: (before[index] ?? []).filter((mark) =>
            after[index]?.some((own) => isSameMark(own, mark)),
          ),
        }
      : node,
  );
}

/**
 * For each text of a paragraph, how many texts in a row each of its marks
 * goes on from there, by the mark's kind. Read from the last to the first,
 * so it takes time in step with their number.
 *
 * @param content - The paragraph's words.
 * @returns How long each text's marks last.
 */
function markLengths(content: readonly JSONContent[]): ReadonlyMap<string, number>[] {
  const lengths: Map<string, number>[] = content.map(() => new Map());
  for (let index = content.length - 1; index >= 0; index -= 1) {
    const next = content[index + 1];
    (content[index]?.marks ?? []).forEach((mark) => {
      const goesOn = next?.type === 'text' && next.marks?.some((own) => isSameMark(own, mark));
      const after = goesOn ? (lengths[index + 1]?.get(mark.type) ?? 0) : 0;
      lengths[index]?.set(mark.type, after + 1);
    });
  }
  return lengths;
}

/**
 * What's written between two texts, the marks the server reads as one run
 * together: those that close, the last opened first, then those that open.
 *
 * @param closed - The marks that close there, the last opened first.
 * @param opened - The marks that open there, the outermost first.
 * @returns The marks, in the order they're written.
 */
function marksBetween(closed: readonly OpenMark[], opened: readonly OpenMark[]): MarksBetween[] {
  const written = [
    ...closed.map(({ mark }) => ({ marks: WRITTEN_MARKS[mark.type]?.[1] ?? '', closes: true })),
    ...opened.map(({ mark }) => ({ marks: WRITTEN_MARKS[mark.type]?.[0] ?? '', closes: false })),
  ];
  return written.reduce<MarksBetween[]>((runs, { marks, closes }) => {
    const last = runs.at(-1);
    if (last === undefined || !FORMATTING.test(marks) || last.marks.at(-1) !== marks.charAt(0)) {
      return [...runs, { marks, closes, opens: !closes }];
    }
    const joined = {
      marks: last.marks + marks,
      closes: last.closes || closes,
      opens: last.opens || !closes,
    };
    return [...runs.slice(0, -1), joined];
  }, []);
}

/**
 * The open marks that stay open on the next text: those up to the first one
 * that ends there, as what opened inside it closes with it. Code closes too
 * where other formatting opens, as nothing in code is formatting.
 *
 * @param open - The open marks, the outermost first.
 * @param marks - The next text's marks.
 * @returns The marks that stay, the outermost first.
 */
function marksStaying(open: readonly OpenMark[], marks: readonly Mark[]): readonly OpenMark[] {
  const ended = open.findIndex(({ mark }) => !marks.some((own) => isSameMark(own, mark)));
  const kept = ended === -1 ? open : open.slice(0, ended);
  const formattingOpens = marks.some(
    (mark) => mark.type !== 'code' && !kept.some((own) => isSameMark(own.mark, mark)),
  );
  return formattingOpens ? kept.filter(({ mark }) => mark.type !== 'code') : kept;
}

/**
 * The words of a paragraph with their marks nested: of each text, the marks
 * in the order they open, the outermost first, numbered by their opening
 * ({@link NestedAttributes}). Marks that open together nest by how long they
 * last, the longest outside and code always innermost. Where a mark ends,
 * those opened inside it close too ({@link marksStaying}), and open again
 * when they go on, at the next words that aren't only spaces: no mark may
 * open before a space. Everything that isn't text (a line break, a mention
 * without formatting) closes every mark.
 *
 * @param content - The paragraph's words.
 * @returns The words, and the places between two texts where marks close or open.
 */
function nested(content: readonly JSONContent[]): { words: JSONContent[]; edges: Edge[] } {
  const lengths = markLengths(content);
  const edges: Edge[] = [];
  let open: readonly OpenMark[] = [];
  let openings = 0;
  const words = content.map((node, index) => {
    const marks = node.type === 'text' ? (node.marks ?? []) : [];
    const staying = marksStaying(open, marks);
    const closed = open.slice(staying.length).reverse();
    const room = Math.min(...staying.map(({ mark }) => lengths[index]?.get(mark.type) ?? 0));
    /**
     * How far out a mark opens.
     *
     * @param mark - The mark.
     * @returns How long it lasts inside the marks around it, nothing for code.
     */
    const reach = (mark: Mark) =>
      mark.type === 'code' ? 0 : Math.min(lengths[index]?.get(mark.type) ?? 0, room);
    const opened = (isOnlySpaces(node) ? [] : marks)
      .filter((mark) => !staying.some((own) => isSameMark(own.mark, mark)))
      .sort((one, other) => reach(other) - reach(one))
      .map((mark) => {
        openings += 1;
        const attributes: NestedAttributes = { opening: openings };
        return { mark, nested: { type: mark.type, attrs: { ...mark.attrs, ...attributes } } };
      });
    open = [...staying, ...opened];
    if (node.type !== 'text') {
      return node;
    }
    const code = open.find(({ mark }) => mark.type === 'code')?.nested;
    if (code !== undefined) {
      code.attrs = { ...code.attrs, code: `${String(code.attrs?.code ?? '')}${node.text ?? ''}` };
    }
    if (content[index - 1]?.type === 'text' && closed.length + opened.length > 0) {
      edges.push({ before: index - 1, between: marksBetween(closed, opened) });
    }
    return { ...node, marks: open.map((own) => own.nested) };
  });
  return { words, edges };
}

/**
 * Which characters of a paragraph's words belong to an address written out,
 * with the rest of the word after it and the character before it, unless a
 * mark stands between: a reference there would become part of the address,
 * or decide whether the server links it. A link's text is no such address, as it's written between
 * brackets, with where it goes after it, and neither is code.
 *
 * @param words - The paragraph's words.
 * @param texts - Their texts, in order.
 * @param marked - The places in them where marks close or open.
 * @returns For each character, whether it does.
 */
function charactersInAddresses(
  words: readonly JSONContent[],
  texts: readonly string[],
  marked: ReadonlySet<number>,
): readonly boolean[] {
  const whole = texts
    .map((text, index) =>
      words[index]?.marks?.some(({ type }) => type === 'link' || type === 'code')
        ? ' '.repeat(text.length)
        : text,
    )
    .join('');
  const inAddress = new Array<boolean>(whole.length).fill(false);
  [...whole.matchAll(/\S+/g)].forEach(({ 0: word, index }) => {
    const start = word.search(ADDRESS_START);
    if (start !== -1) {
      const from = index + start;
      inAddress.fill(true, marked.has(from) ? from : Math.max(from - 1, 0), index + word.length);
    }
  });
  return inAddress;
}

/** The places in a paragraph's words of the texts with a letter to write as a reference. */
interface LetterReferences {
  /** The texts whose first character is written so. */
  first: ReadonlySet<number>;
  /** The texts whose last one is. */
  last: ReadonlySet<number>;
}

/**
 * The letters to write as references: those next to marks that the server
 * would take for text otherwise ({@link runSides}). Formatting opens before
 * punctuation only where a space or punctuation comes before it too, and
 * closes after punctuation only where one comes after it, and a reference is
 * punctuation at both its ends (`&` and `;`). A text of one character has an
 * edge on either side of it, so the other one is looked at again once the
 * character is a reference. A space next to marks is written outside them,
 * where it lets them open and close.
 *
 * @param words - The paragraph's words, their marks nested.
 * @param edges - The places where marks close or open.
 * @returns The texts whose first or last character is written so.
 */
function letterReferences(words: readonly JSONContent[], edges: readonly Edge[]): LetterReferences {
  const texts = words.map((node) => (node.type === 'text' ? (node.text ?? '') : '\n'));
  const starts = [0];
  texts.forEach((text, index) => starts.push((starts[index] ?? 0) + text.length));
  const marked = new Set(edges.map(({ before }) => starts[before + 1] ?? 0));
  const inAddress = marked.size === 0 ? [] : charactersInAddresses(words, texts, marked);
  const referred = { first: new Set<number>(), last: new Set<number>() };
  /**
   * Whether a text is a single character.
   *
   * @param index - Its place.
   * @returns Whether it is.
   */
  const isOneCharacter = (index: number) => lastCharacter(texts[index] ?? '') === texts[index];
  /**
   * The character a text starts or ends with, as the server sees it.
   *
   * @param index - The text's place.
   * @param side - Which of the two.
   * @returns The character; a reference, code, what stands for Markdown and a `~` with the backslash it gets
   *   as other punctuation.
   */
  const characterAt = (index: number, side: 'first' | 'last') => {
    const text = texts[index] ?? '';
    const character = text.at(side === 'first' ? 0 : -1) ?? '';
    const isReference =
      referred[side].has(index) ||
      (isOneCharacter(index) && (referred.first.has(index) || referred.last.has(index)));
    const isOther = STAND_IN.test(character) || (side === 'first' && character === '~');
    return isReference || isOther || codePiece(words[index]) !== undefined ? ';' : character;
  };
  const toCheck = edges.map((_edge, at) => at);
  /**
   * Has a letter written as a reference, unless it's in an address or the
   * server reads no reference as it (a character Unicode gives no meaning).
   *
   * @param index - The place of its text.
   * @param side - Whether it's the text's first character or its last.
   * @param at - The edge on the other side of the text, for a text of one character.
   */
  const refer = (index: number, side: 'first' | 'last', at: number) => {
    const text = texts[index] ?? '';
    const code = (side === 'first' ? text : lastCharacter(text)).codePointAt(0) ?? 0;
    const place = side === 'first' ? starts[index] : (starts[index + 1] ?? 0) - 1;
    if (
      referred[side].has(index) ||
      inAddress[place ?? 0] === true ||
      referencedCharacter(code) !== String.fromCodePoint(code)
    ) {
      return;
    }
    referred[side].add(index);
    if (isOneCharacter(index) && edges[at] !== undefined) {
      toCheck.push(at);
    }
  };
  while (toCheck.length > 0) {
    const at = toCheck.pop() ?? 0;
    const { before, between } = defined(edges[at], 'the edge');
    const left = characterAt(before, 'last');
    const right = characterAt(before + 1, 'first');
    if (!SPACE.test(left) && !SPACE.test(right)) {
      between.forEach(({ marks, closes, opens }, index) => {
        const sides = runSides(
          marks.charAt(0),
          between[index - 1]?.marks.at(-1) ?? left,
          between[index + 1]?.marks.at(0) ?? right,
        );
        if (FORMATTING.test(marks) && opens && !sides.open && index === 0) {
          refer(before, 'last', at - 1);
        }
        if (FORMATTING.test(marks) && closes && !sides.close && index === between.length - 1) {
          refer(before + 1, 'first', at + 1);
        }
      });
    }
  }
  return referred;
}

/**
 * A text with its first or last character marked to be written as a
 * reference ({@link AS_REFERENCE}).
 *
 * @param text - The text.
 * @param first - Whether its first character is.
 * @param last - Whether its last one is.
 * @returns The text, marked.
 */
function withLettersMarked(text: string, first: boolean, last: boolean): string {
  const letter = lastCharacter(text);
  const ending = last ? `${text.slice(0, -letter.length)}${AS_REFERENCE}${letter}` : text;
  return first && !ending.startsWith(AS_REFERENCE) ? `${AS_REFERENCE}${ending}` : ending;
}

/**
 * A document as Tiptap's writer is to get it: the marks of its words nested
 * ({@link nested}), and the letters next to marks that the server would take
 * for text marked to be written as references ({@link letterReferences}).
 * The writer opens a text's marks in the order they're in, and what it wrote
 * goes through {@link withReferencesWritten}.
 *
 * @param node - The document, or a node in it.
 * @param refers - Whether letters may be written as references: not in a text that holds the mark for it itself.
 * @returns The same, ready to write.
 */
export default function withMarksNested(node: JSONContent, refers: boolean): JSONContent {
  if (node.content === undefined) {
    return node;
  }
  if (!node.content.some((child) => child.type === 'text')) {
    return { ...node, content: node.content.map((child) => withMarksNested(child, refers)) };
  }
  const { words, edges } = nested(withSpacesOutside(node.content));
  const { first, last } = letterReferences(words, refers ? edges : []);
  const content = words.map((word, index) =>
    first.has(index) || last.has(index)
      ? { ...word, text: withLettersMarked(word.text ?? '', first.has(index), last.has(index)) }
      : word,
  );
  return { ...node, content };
}

/**
 * Whether a text holds the character that marks a letter to write as a
 * reference ({@link AS_REFERENCE}).
 *
 * @param text - The text.
 * @returns Whether it does.
 */
export const holdsReferenceMark = (text: string) => text.includes(AS_REFERENCE);

/**
 * A written text with the letters marked by {@link withMarksNested} written
 * as character references.
 *
 * @param markdown - The text as written.
 * @returns The Markdown.
 */
export const withReferencesWritten = (markdown: string) =>
  markdown.replace(
    LETTER_AS_REFERENCE,
    (_marked, letter: string) => `&#x${(letter.codePointAt(0) ?? 0).toString(16)};`,
  );
