/**
 * @file The addresses in a text that stay text (`www.adiutor.dev` without a
 * link) once it's saved, and the others, which readers get as links.
 *
 * An address stays text only where somebody or the server meant it to:
 *
 * - one in a text that was read, where the server shows it as text
 *   ({@link withTextAddressesNoted});
 * - one whose link was taken off in the editor ({@link linksTakenOff}).
 *
 * Both are noted in the document itself, with a mark that looks like nothing
 * ({@link TextAddress}), so undoing, redoing, splitting and joining carry the
 * note along. It names the address it's about and counts only while that
 * address is there as it was: edited, it's as if it was typed. Any other
 * address without a link was typed or put in and isn't linked yet (a space
 * after it does that): it's written so that readers get the link the same
 * text has for them written plainly.
 *
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import type { MarkType, Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { RemoveMarkStep, StepMap } from '@tiptap/pm/transform';
import { type JSONContent, Mark } from '@tiptap/react';

import { autolinksAfter, withoutHiddenCharacters } from '@/lib/requests';

import {
  ADDRESS_SCAN_LIMIT,
  ADDRESS_START,
  addressesKeptAsText,
  KEPT_CLOSE,
  KEPT_ESCAPE,
  KEPT_OPEN,
  type KeptAsText,
  serverAddresses,
} from './editor-address-ends';
import { headingWordsSpan } from './editor-line-starts';

/** The name of the mark on an address that stays text. */
const TEXT_ADDRESS = 'textAddress';

/**
 * The mark on an address that stays text: it shows nothing, isn't written or
 * copied, and text typed beside it is outside it. It holds the address, as
 * it counts only while the text it's on is that address still
 * ({@link notedPlaces}).
 */
export const TextAddress = Mark.create({
  name: TEXT_ADDRESS,
  inclusive: false,
  keepOnSplit: false,
  /**
   * The mark's attributes.
   *
   * @returns The address it's on, which isn't rendered.
   */
  addAttributes() {
    return { address: { default: '', rendered: false } };
  },
  /**
   * How it's rendered: as an element without a look.
   *
   * @returns The element.
   */
  renderHTML() {
    return ['span', 0];
  },
});

/** What decides where an address may be a link. */
export interface AddressRules {
  /**
   * Whether an address may be a link here.
   *
   * @param address - The address.
   * @returns Whether it may.
   */
  mayLink: (address: string) => boolean;
  /**
   * Whether an address written out links by itself here.
   *
   * @param written - The address as it was written.
   * @returns Whether it does.
   */
  shouldAutoLink: (written: string) => boolean;
}

/** A place in a block's words, counted as the editor does: a mention, an image or a line break is one. */
interface Place {
  /** Where it starts. */
  start: number;
  /** Where it ends. */
  end: number;
}

/**
 * Looks places up in a list, going through both once.
 *
 * @param places - The places, in order, none over another.
 * @returns Tells whether one of them is at a place, or between it and an end; each place asked
 *   about comes after the last.
 */
function passing(places: readonly Place[]): (start: number, end?: number) => boolean {
  let next = 0;
  return (start, end = start + 1) => {
    while ((places[next]?.end ?? Infinity) <= start) {
      next += 1;
    }
    return (places[next]?.start ?? Infinity) < end;
  };
}

/** The marks of text the writer doesn't write as words: in code or in a link. */
const NOT_WORDS: ReadonlySet<string> = new Set(['code', 'link']);

/**
 * Whether a piece of a block is words: text that isn't in code or in a link.
 *
 * @param node - The piece, as the editor's JSON.
 * @returns Whether it is.
 */
const isWords = (node: JSONContent) =>
  node.type === 'text' && !(node.marks ?? []).some((mark) => NOT_WORDS.has(mark.type));

/** Stands for what isn't words in a block's text ({@link textOf}), which ends an address. */
const LEAF = '\uFFFC';

/**
 * How long a piece of a block is, as the editor counts.
 *
 * @param node - The piece, as the editor's JSON.
 * @returns A text's length, and one for a mention, an image or a line break.
 */
const lengthOf = (node: JSONContent) => (node.type === 'text' ? (node.text ?? '').length : 1);

/**
 * A block's words as one text, with a line break as one, and anything else
 * in it (code, a link, a mention) as as many {@link LEAF}s as it's long.
 *
 * @param content - The block's content, as the editor's JSON.
 * @returns The text.
 */
const textOf = (content: readonly JSONContent[]) =>
  content
    .map((node) => {
      if (node.type === 'hardBreak') {
        return '\n';
      }
      return isWords(node) ? (node.text ?? '') : LEAF.repeat(lengthOf(node));
    })
    .join('');

/** What ends the word an address is in. */
const WORD_END = /[\s\uFFFC]/;

/** Punctuation the server may leave out at an address's end, so typing it after one changes no address. */
const ADDRESS_TRAIL = new Set('!"&\'()*,.:;<>?[]_`{}|~\\');

/** How an address starts: `www.`, `http://` or `https://`. */
const ADDRESS_PREFIX = /^(?:www\.|https?:\/\/)/i;

/**
 * Where an address ends that's noted as text: at the end of its word,
 * without the punctuation there. What's typed after it changes the address
 * when it moves this end. Read no further than the server's addresses are
 * ({@link ADDRESS_SCAN_LIMIT}).
 *
 * @param text - The block's text.
 * @param start - Where the address starts.
 * @returns Where it ends.
 */
function addressEnd(text: string, start: number): number {
  const limit = Math.min(text.length, start + ADDRESS_SCAN_LIMIT);
  const prefix = ADDRESS_PREFIX.exec(text.slice(start, start + 8))?.[0] ?? '';
  let end = start;
  while (end < limit && !WORD_END.test(text.charAt(end))) {
    end += 1;
  }
  while (end > start + prefix.length && ADDRESS_TRAIL.has(text.charAt(end - 1))) {
    end -= 1;
  }
  return end;
}

/**
 * The address a piece of text is noted as, if any.
 *
 * @param node - The text, as the editor's JSON.
 * @returns The address, or `null`.
 */
function notedAddress(node: JSONContent | undefined): string | null {
  const note = node?.marks?.find((mark) => mark.type === TEXT_ADDRESS);
  return note === undefined ? null : String(note.attrs?.address ?? '');
}

/**
 * The places noted as text ({@link TextAddress}) that still are the address
 * they were noted for: the text with the note is that address (in as many
 * pieces as its formatting makes), and nothing typed after it goes on with
 * it ({@link addressEnd}).
 *
 * @param content - The block's words, as the editor's JSON.
 * @returns The places, in order.
 */
function notedPlaces(content: readonly JSONContent[]): Place[] {
  const runs: (Place & { address: string })[] = [];
  let at = 0;
  content.forEach((node) => {
    const address = notedAddress(node);
    const last = runs.at(-1);
    const end = at + lengthOf(node);
    if (address !== null && last?.address === address && last.end === at) {
      last.end = end;
    } else if (address !== null) {
      runs.push({ address, start: at, end });
    }
    at = end;
  });
  const text = runs.length === 0 ? '' : textOf(content);
  return runs
    .filter(
      ({ address, start, end }) =>
        text.slice(start, end) === address && addressEnd(text, start) === end,
    )
    .map(({ start, end }) => ({ start, end }));
}

/**
 * Content with each text right after another text with the same marks joined
 * to it, as the editor keeps its own: an image held as a word
 * (`withImagesHeld`) and an address noted as text ({@link TextAddress}) are
 * texts of their own next to the words around them. Tiptap decides how to
 * nest the marks it opens by the text after only, so `_[![a](b) c](d) e_` was
 * written with the italics inside the link, and the server, which reads a
 * link's text apart, showed the `*` marks.
 *
 * @param content - The content.
 * @returns The content with such texts joined.
 */
export function withTextJoined(content: readonly JSONContent[]): JSONContent[] {
  const joined: JSONContent[] = [];
  content.forEach((node) => {
    const last = joined.at(-1);
    if (
      last?.type === 'text' &&
      node.type === 'text' &&
      JSON.stringify(last.marks ?? []) === JSON.stringify(node.marks ?? [])
    ) {
      joined[joined.length - 1] = { ...last, text: `${last.text ?? ''}${node.text ?? ''}` };
    } else {
      joined.push(node);
    }
  });
  return joined;
}

/**
 * A block's words without the notes on them, the texts they cut joined again.
 *
 * @param content - The words, as the editor's JSON.
 * @returns The words.
 */
function withoutNotes(content: readonly JSONContent[]): JSONContent[] {
  return withTextJoined(
    content.map((node) =>
      notedAddress(node) === null
        ? node
        : { ...node, marks: node.marks?.filter((mark) => mark.type !== TEXT_ADDRESS) },
    ),
  );
}

/**
 * Whether a text has formatting the piece beside it doesn't, so a mark opens
 * or closes between the two.
 *
 * @param node - The text, as the editor's JSON.
 * @param beside - The piece before or after it, if any.
 * @returns Whether it has.
 */
const formattingEndsAt = (node: JSONContent, beside: JSONContent | undefined) =>
  (node.marks ?? []).some((mark) => !(beside?.marks ?? []).some((own) => own.type === mark.type));

/** The words of one text as they're written, and the addresses in them to keep as text. */
interface WeighedText {
  /** Where the words start in the block. */
  start: number;
  /** The words. */
  words: string;
  /** The addresses the server would link once the words are written as they are. */
  addresses: KeptAsText[];
}

/**
 * The addresses in each text of a block that the server would link once it's
 * written as it is ({@link addressesKeptAsText}). Not in code or a link's
 * text, where the server links no address. An address is weighed as it will
 * be written: without the spaces at the edge of formatting, which Tiptap
 * writes outside it, as a no-break space right beside an address can decide
 * whether the server links it.
 *
 * @param words - The block's words, as the editor's JSON.
 * @param mayLink - Whether an address may be a link.
 * @param span - Where the words that are written start and end, when not all are.
 * @returns For each text, its words and addresses; `null` for any other piece.
 */
function weighedTexts(
  words: readonly JSONContent[],
  mayLink: (address: string) => boolean,
  span: readonly [start: number, end: number] = [0, Infinity],
): (WeighedText | null)[] {
  const [first, last] = span;
  let at = 0;
  return words.map((node, index) => {
    const from = at;
    const text = node.text ?? '';
    at += lengthOf(node);
    if (!isWords(node)) {
      return null;
    }
    const opens = formattingEndsAt(node, words[index - 1]);
    const closes = formattingEndsAt(node, words[index + 1]);
    const start = Math.max(first - from, opens ? text.length - text.trimStart().length : 0);
    const end = Math.min(last - from, closes ? text.trimEnd().length : text.length);
    const written = text.slice(start, Math.max(start, end));
    return {
      start: from + start,
      words: written,
      addresses: addressesKeptAsText(written, mayLink),
    };
  });
}

/**
 * The places of the addresses a block shows as text that the server would
 * link once they're written as they are: where a note goes.
 *
 * @param content - The block's words, as the editor's JSON.
 * @param type - The kind of block.
 * @param mayLink - Whether an address may be a link.
 * @returns The places, in order.
 */
function textAddressPlaces(
  content: readonly JSONContent[],
  type: string | undefined,
  mayLink: (address: string) => boolean,
): Place[] {
  const words = withoutNotes(content);
  const text = textOf(words);
  const places: Place[] = [];
  // The spaces around a heading's words aren't written, nor do they count then.
  const span = type === 'heading' ? headingWordsSpan(words) : undefined;
  weighedTexts(words, mayLink, span).forEach((weighed) => {
    weighed?.addresses.forEach((address) => {
      const start = weighed.start + address.start;
      // One more start in the same word is the same address.
      if (start >= (places.at(-1)?.end ?? 0)) {
        places.push({ start, end: addressEnd(text, start) });
      }
    });
  });
  return places;
}

/** A place in a block's words, and the mark to put on them. */
interface MarkedPlace extends Place {
  /** The mark. */
  mark: NonNullable<JSONContent['marks']>[number];
}

/**
 * A block's words with a mark on the text at some places, each in as many
 * pieces as its formatting makes. The mark comes first, as a link does in
 * the editor: marks that last as long are written in their order, so an
 * address is written the same before and after it's linked.
 *
 * @param words - The words, as the editor's JSON.
 * @param places - The places, in order, none over another.
 * @returns The words.
 */
function withMarksAt(
  words: readonly JSONContent[],
  places: readonly MarkedPlace[],
): readonly JSONContent[] {
  if (places.length === 0) {
    return words;
  }
  let next = 0;
  let at = 0;
  return words.flatMap((node) => {
    const own = node.text ?? '';
    const from = at;
    at += lengthOf(node);
    const pieces: JSONContent[] = [];
    let copied = 0;
    for (let place = places[next]; place !== undefined && place.start < at; place = places[next]) {
      const start = Math.max(place.start - from, 0);
      const end = Math.min(place.end - from, own.length);
      pieces.push(
        { ...node, text: own.slice(copied, start) },
        { ...node, text: own.slice(start, end), marks: [place.mark, ...(node.marks ?? [])] },
      );
      copied = end;
      // The rest of it is in the next piece, in other formatting.
      if (place.end > at) {
        break;
      }
      next += 1;
    }
    return pieces.length === 0
      ? [node]
      : [...pieces, { ...node, text: own.slice(copied) }].filter((piece) => piece.text !== '');
  });
}

/**
 * A document that was read with each address it shows as text noted
 * ({@link TextAddress}), so it stays text once it's saved: the reader links
 * what the server links, so the server shows these as text too (inside a `[`
 * that's still open, say, or in a link to nothing).
 *
 * @param document - The document, as the editor's JSON.
 * @param mayLink - Whether an address may be a link.
 * @returns The document with the notes.
 */
export function withTextAddressesNoted(
  document: JSONContent,
  mayLink: (address: string) => boolean,
): JSONContent {
  if (document.content === undefined || document.type === 'codeBlock') {
    return document;
  }
  if (!document.content.some((node) => node.type === 'text')) {
    return {
      ...document,
      content: document.content.map((node) => withTextAddressesNoted(node, mayLink)),
    };
  }
  const words = withTextJoined(document.content);
  const places = textAddressPlaces(words, document.type, mayLink);
  if (places.length === 0) {
    return document;
  }
  const text = textOf(words);
  const notes = places.map(({ start, end }) => ({
    start,
    end,
    mark: { type: TEXT_ADDRESS, attrs: { address: text.slice(start, end) } },
  }));
  return { ...document, content: [...withMarksAt(words, notes)] };
}

/**
 * Whether an address in the document is noted as text and still the one it
 * was noted for, so a space typed after it doesn't link it again.
 *
 * @param doc - The document.
 * @param at - Where the address starts.
 * @returns Whether it is.
 */
export function isNotedAsText(doc: ProseMirrorNode, at: number): boolean {
  const note = doc.nodeAt(at)?.marks.find((mark) => mark.type.name === TEXT_ADDRESS);
  if (note === undefined) {
    return false;
  }
  const place = doc.resolve(at);
  const offset = place.parentOffset;
  const content = (place.parent.toJSON() as JSONContent).content ?? [];
  return notedPlaces(content).some(({ start }) => start === offset);
}

/**
 * An editor plugin that notes an address as text ({@link TextAddress}) where
 * a step takes its link off (with the Link button, or by undoing the link it
 * got as it was typed), in the same step, so readers get no link either.
 *
 * @param link - The link's mark.
 * @param note - The note's mark.
 * @param mayLink - Whether an address may be a link.
 * @returns The plugin.
 */
export function linksTakenOff(
  link: MarkType,
  note: MarkType,
  mayLink: (address: string) => boolean,
): Plugin {
  return new Plugin({
    key: new PluginKey('linksTakenOff'),
    /**
     * Notes the addresses whose link was just taken off.
     *
     * @param transactions - The changes just made.
     * @param _before - The editor's state before them.
     * @param state - Its state after them.
     * @returns The step that notes them, or nothing when there are none.
     */
    appendTransaction: (transactions, _before, state) => {
      let ranges: { from: number; to: number; text: string }[] = [];
      transactions.forEach((transaction) => {
        // The editor takes off a link to no whole address itself: nobody meant its text to be text.
        const byEditor = transaction.getMeta('appendedTransaction') !== undefined;
        transaction.steps.forEach((step, index) => {
          const map = step.getMap();
          if (map !== StepMap.empty && ranges.length > 0) {
            ranges = ranges.map(({ from, to, text }) => ({
              from: map.map(from, 1),
              to: map.map(to, -1),
              text,
            }));
          }
          if (!byEditor && step instanceof RemoveMarkStep && step.mark.type === link) {
            const { from, to } = step;
            const text = transaction.docs[index]?.textBetween(from, to, LEAF, LEAF) ?? '';
            ranges.push({ from, to, text });
          }
        });
      });
      // Undoing what was typed takes its link off too, with a part of the address or all of it:
      // what's left of it was typed still.
      ranges = ranges.filter(
        ({ from, to, text }) => from < to && state.doc.textBetween(from, to, LEAF, LEAF) === text,
      );
      const { tr } = state;
      const blocks = new Set<number>();
      ranges.forEach(({ from, to }) => {
        state.doc.nodesBetween(from, to, (node, position) => {
          if (!node.isTextblock) {
            return true;
          }
          if (node.type.allowsMarkType(note)) {
            blocks.add(position);
          }
          return false;
        });
      });
      blocks.forEach((position) => {
        const block = state.doc.nodeAt(position);
        const { content = [] } = (block?.toJSON() ?? {}) as JSONContent;
        const text = textOf(content);
        textAddressPlaces(content, block?.type.name, mayLink).forEach(({ start, end }) => {
          const from = position + 1 + start;
          const to = position + 1 + end;
          if (ranges.some((range) => range.from < to && range.to > from)) {
            tr.addMark(from, to, note.create({ address: text.slice(start, end) }));
          }
        });
      });
      return tr.docChanged ? tr.setMeta('preventAutolink', true) : null;
    },
  });
}

/** Any of the characters of {@link KEPT_OPEN}. */
const KEPT_MARKS = new RegExp(`[${KEPT_OPEN}${KEPT_CLOSE}${KEPT_ESCAPE}]`);

/** What each of them is written as. */
const KEPT_WRITTEN: Readonly<Record<string, string>> = {
  [KEPT_OPEN]: '[',
  [KEPT_CLOSE]: ']()',
  [KEPT_ESCAPE]: '\\',
};

/**
 * Words with the addresses in them that stay text marked to
 * ({@link KEPT_OPEN}): a backslash before its `.` or `:` where micromark
 * would link it, or the text of a link to nothing where remark's pass would
 * (with a backslash before a `!` in front, which would make it an image).
 *
 * @param words - The words.
 * @param addresses - The addresses, in order.
 * @returns The words with the marks.
 */
function withAddressesMarked(words: string, addresses: readonly KeptAsText[]): string {
  let marked = '';
  let copied = 0;
  addresses.forEach(({ start, end, escapeAt }) => {
    if (escapeAt === null) {
      const bang = words.charAt(start - 1) === '!' && start - 1 >= copied;
      marked += `${words.slice(copied, bang ? start - 1 : start)}${bang ? `${KEPT_ESCAPE}!` : ''}${KEPT_OPEN}${words.slice(start, end)}${KEPT_CLOSE}`;
    } else {
      marked += `${words.slice(copied, escapeAt)}${KEPT_ESCAPE}${words.slice(escapeAt, end)}`;
    }
    copied = end;
  });
  return marked + words.slice(copied);
}

/** The character the editor writes last where a mark ends (`**b**`, `~~b~~`, `` `c` ``, `[l](u)`), by its name. */
const MARK_ENDS: Readonly<Record<string, string>> = {
  bold: '*',
  italic: '*',
  strike: '~',
  code: '`',
  link: ')',
};

/** The character the editor writes last where a mark of formatting starts, by its name. */
const MARK_STARTS: Readonly<Record<string, string>> = { bold: '*', italic: '*', strike: '~' };

/**
 * The marks on a piece of a block that another doesn't have, or has with
 * other attributes (another link), without the note on an address.
 *
 * @param node - The piece, as the editor's JSON, if any.
 * @param other - The other piece, if any.
 * @returns The marks' names, in their order.
 */
function marksOnlyOn(node: JSONContent | undefined, other: JSONContent | undefined): string[] {
  const others = (other?.marks ?? []).map((mark) => JSON.stringify(mark));
  return (node?.marks ?? [])
    .filter((mark) => mark.type !== TEXT_ADDRESS && !others.includes(JSON.stringify(mark)))
    .map((mark) => mark.type);
}

/**
 * The character the editor writes between two pieces of a block where marks
 * start or end (`**b**www.intranet`, `` `c`www.intranet ``): the one the
 * server reads before an address that starts there, in place of the
 * character typed before it. Marks are written in their order, the first
 * outermost, so the last character is that of the innermost mark that starts
 * there, or else of the outermost that ends there.
 *
 * @param before - The piece before, as the editor's JSON, if any.
 * @param after - The piece after.
 * @returns The character, or nothing where no mark starts or ends (or one the editor writes
 *   otherwise).
 */
export function markWrittenBetween(
  before: JSONContent | undefined,
  after: JSONContent | undefined,
): string | undefined {
  const ending = marksOnlyOn(before, after);
  const starting = marksOnlyOn(after, before);
  if (![...ending, ...starting].every((mark) => mark in MARK_ENDS)) {
    return undefined;
  }
  const innermost = starting.at(-1);
  return innermost === undefined ? MARK_ENDS[ending[0] ?? ''] : MARK_STARTS[innermost];
}

/** A character the writer writes with a backslash or as a reference, which an address written out would take in. */
const WRITTEN_OTHERWISE = /[\\`*_[\]~&<>\uFFFC]/;

/**
 * A character after which the server takes formatting's end for text when an
 * address comes right after it, written out (`**See:**https://adiutor.dev`):
 * punctuation, and a mention or an image.
 */
const NO_END_BEFORE_ADDRESS = /[^\s\p{L}\p{N}]/u;

/** What ends the word of an address that's written out, as the server reads it. */
const WRITTEN_WORD_END = /[\t\n\r ]/;

/** The addresses in a block without a link on them that readers get as links. */
interface TypedAddresses {
  /** Those that are written as they are. */
  asTyped: Place[];
  /** Those that are written as a link. */
  asLink: MarkedPlace[];
}

/**
 * The addresses in a block that were typed or put in and aren't linked yet:
 * those the typing would link with a space after them (`typedAddresses`),
 * where the server would read one once they're written, but for the ones
 * noted as text. They're written as they are, or as a link
 * (`[https://adiutor.dev/a\_b](https://adiutor.dev/a_b)`, as one that's
 * linked is) where the word holds what the writer writes otherwise
 * ({@link WRITTEN_OTHERWISE}) or goes on in other formatting: written out,
 * `https://adiutor.dev/a\_b` links to an address with the backslash in it.
 * So is one right after formatting that couldn't end there otherwise
 * ({@link NO_END_BEFORE_ADDRESS}): a link starts with a bracket.
 *
 * @param words - The block's words without the notes, as the editor's JSON.
 * @param noted - The places noted as text.
 * @param starts - Where the server would read an address once the words are written as they are.
 * @param shouldAutoLink - Whether an address written out links by itself.
 * @returns The addresses.
 */
function typedAddressesIn(
  words: readonly JSONContent[],
  noted: readonly Place[],
  starts: ReadonlySet<number>,
  shouldAutoLink: (written: string) => boolean,
): TypedAddresses {
  const text = textOf(words);
  /** Where each piece but the first starts, with the mark written there. */
  const edges = new Map<number, string | undefined>();
  let at = 0;
  words.forEach((node, index) => {
    if (index > 0) {
      edges.set(at, markWrittenBetween(words[index - 1], node));
    }
    at += lengthOf(node);
  });
  const isNoted = passing(noted);
  const crossesEdge = passing([...edges.keys()].map((edge) => ({ start: edge, end: edge })));
  const found: TypedAddresses = { asTyped: [], asLink: [] };
  // The word last looked at, and where the last character in it is that's written otherwise.
  let wordEnd = 0;
  let otherwiseAt = -1;
  serverAddresses(text, autolinksAfter, (place) => edges.get(place)).forEach((address) => {
    const { start } = address;
    if (!isNoted(start) && starts.has(start)) {
      const end = start + address.end;
      // A word may hold many addresses: it's gone through once.
      for (wordEnd = Math.max(wordEnd, start); wordEnd < text.length; wordEnd += 1) {
        const character = text.charAt(wordEnd);
        if (WRITTEN_WORD_END.test(character)) {
          break;
        }
        otherwiseAt = WRITTEN_OTHERWISE.test(character) ? wordEnd : otherwiseAt;
      }
      const links = shouldAutoLink(address.href);
      const endsFormatting = edges.has(start) && NO_END_BEFORE_ADDRESS.test(text.charAt(start - 1));
      if (!crossesEdge(start, wordEnd) && otherwiseAt < start && !(links && endsFormatting)) {
        found.asTyped.push({ start, end });
      } else if (links) {
        const mark = { type: 'link', attrs: { href: address.href } };
        found.asLink.push({ start, end, mark });
      }
    }
  });
  return found;
}

/**
 * A block's words as they're handed to Tiptap's writer, for the addresses
 * that have no link on them: one that was typed and isn't linked yet is
 * written so that readers get its link ({@link typedAddressesIn}), and any
 * other the server would link stays text ({@link withAddressesMarked}): one
 * noted as text ({@link notedPlaces}), and what the server would link only
 * as it's written, not as it was typed.
 *
 * @param content - The words, as the editor's JSON.
 * @param rules - Where an address may be a link.
 * @returns The words.
 */
function withAddressesWritten(
  content: readonly JSONContent[],
  rules: AddressRules,
): readonly JSONContent[] {
  const words = withoutNotes(content);
  if (!ADDRESS_START.test(textOf(words))) {
    return words;
  }
  const unlinked = weighedTexts(words, rules.mayLink);
  const { asTyped, asLink } = typedAddressesIn(
    words,
    notedPlaces(content),
    new Set(
      unlinked.flatMap((own) => own?.addresses.map((address) => own.start + address.start) ?? []),
    ),
    rules.shouldAutoLink,
  );
  const written = withMarksAt(words, asLink);
  const weighed = asLink.length === 0 ? unlinked : weighedTexts(written, rules.mayLink);
  const isTyped = passing(asTyped);
  let at = 0;
  return written.map((node, index) => {
    const from = at;
    at += lengthOf(node);
    const own = weighed[index] ?? null;
    const kept = own?.addresses.filter((address) => !isTyped(own.start + address.start)) ?? [];
    if (own === null || kept.length === 0) {
      return node;
    }
    const text = node.text ?? '';
    const before = text.slice(0, own.start - from);
    const after = text.slice(own.start - from + own.words.length);
    return { ...node, text: `${before}${withAddressesMarked(own.words, kept)}${after}` };
  });
}

/**
 * A heading's words without the spaces around them, which aren't written
 * ({@link headingWordsSpan}).
 *
 * @param content - The words, as the editor's JSON.
 * @returns The words without those spaces.
 */
function headingWords(content: readonly JSONContent[]): JSONContent[] {
  const [first, last] = headingWordsSpan(content);
  let at = 0;
  return content.flatMap((node) => {
    const from = at;
    at += lengthOf(node);
    if (node.type !== 'text') {
      return [node];
    }
    const text = (node.text ?? '').slice(Math.max(first - from, 0), Math.max(last - from, 0));
    return text === '' ? [] : [{ ...node, text }];
  });
}

/**
 * A document as it's handed to Tiptap's writer, its addresses without a link
 * written so that they stay text or link as they should
 * ({@link withAddressesWritten}), without the notes on them. The marks put
 * in the words ({@link KEPT_OPEN}) are written as what they stand for once
 * the text is written ({@link withMarksWritten}).
 *
 * @param document - The document, as the editor's JSON.
 * @param rules - Where an address may be a link, or nothing when the text holds one of those
 *   marks itself: then its words are written as they are.
 * @returns The document.
 */
export function withAddresses(document: JSONContent, rules: AddressRules | null): JSONContent {
  if (document.content === undefined || document.type === 'codeBlock') {
    return document;
  }
  if (!document.content.some((node) => node.type === 'text')) {
    return { ...document, content: document.content.map((node) => withAddresses(node, rules)) };
  }
  const words = document.type === 'heading' ? headingWords(document.content) : document.content;
  return {
    ...document,
    content: [...(rules === null ? withoutNotes(words) : withAddressesWritten(words, rules))],
  };
}

/**
 * A document without the characters nobody can see, which are dropped once
 * the text is saved ({@link withoutHiddenCharacters}): what stands next to
 * formatting decides how it's written, and a reference would keep one. The
 * notes on addresses go without them too ({@link TextAddress}), so an address
 * that stays text is still the one it was noted for.
 *
 * @param node - The document, or a node in it.
 * @returns The same, without them.
 */
export function withoutHiddenText(node: JSONContent): JSONContent {
  if (node.type !== 'text') {
    return node.content === undefined
      ? node
      : {
          ...node,
          content: node.content.map(withoutHiddenText).filter((child) => child.text !== ''),
        };
  }
  const address = notedAddress(node);
  const words = { ...node, text: withoutHiddenCharacters(node.text ?? '') };
  if (address === null) {
    return words;
  }
  const note = { type: TEXT_ADDRESS, attrs: { address: withoutHiddenCharacters(address) } };
  return {
    ...words,
    marks: node.marks?.map((mark) => (mark.type === TEXT_ADDRESS ? note : mark)),
  };
}

/**
 * Whether a text holds one of the marks {@link withAddresses} puts in words.
 *
 * @param text - The text.
 * @returns Whether it does.
 */
export const holdsAddressMarks = (text: string) => KEPT_MARKS.test(text);

/**
 * A written text with the marks {@link withAddresses} put in it written as
 * what they stand for.
 *
 * @param markdown - The text as written.
 * @returns The Markdown.
 */
export const withMarksWritten = (markdown: string) =>
  markdown.replace(new RegExp(KEPT_MARKS.source, 'g'), (mark) => KEPT_WRITTEN[mark] ?? '');
