/**
 * @file Long runs of spaces handed to Tiptap's Markdown writer so it writes
 * them in time with their length. Its writer looks for the spaces at the end
 * of a formatted text with a regular expression that tries again from every
 * space of a run that doesn't end the text, so a run of 40,000 spaces and
 * tabs inside bold words took seconds. Before the text is written, a
 * formatted text is cut after each such long run that more words follow, so
 * the run ends a text of its own. Only long runs, as each piece costs some
 * time of its own. A link cut in two in bold words stays inside the bold, as
 * the writer nests formatting by how long it lasts
 * (`serializedInLastingOrder`). (A table is written by the editor's own
 * writer, `writtenTable`.)
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import type { JSONContent } from '@tiptap/react';

/** A space as Tiptap's writer looks for one: any whitespace, a line's end and a no-break space too. */
const SPACE = /\s/;

/** How many spaces make a run long enough to cut after: looking through a shorter one costs little. */
const LONG_RUN = 100;

/**
 * A formatted text cut after each long run ({@link LONG_RUN}) of spaces
 * ({@link SPACE}) that more words follow, into texts with the same
 * formatting. One pass over the text.
 *
 * @param node - The text, as the editor's JSON.
 * @returns The texts it's cut into, or the text itself.
 */
function cutAfterRuns(node: JSONContent): JSONContent[] {
  const text = node.text ?? '';
  const pieces: JSONContent[] = [];
  let start = 0;
  let run = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (SPACE.test(text.charAt(index))) {
      run += 1;
    } else {
      if (run >= LONG_RUN) {
        pieces.push({ ...node, text: text.slice(start, index) });
        start = index;
      }
      run = 0;
    }
  }
  if (pieces.length === 0) {
    return [node];
  }
  return [...pieces, { ...node, text: text.slice(start) }];
}

/**
 * A document as Tiptap's writer is to get it, so it writes long runs of
 * spaces in time with their length: each formatted text cut after its long
 * runs ({@link cutAfterRuns}).
 *
 * @param node - The document, or a node in it.
 * @returns The same, ready to write.
 */
export default function withSpaceRunsApart(node: JSONContent): JSONContent {
  if (node.content === undefined) {
    return node;
  }
  const content = node.content.flatMap((child) => {
    if (child.type !== 'text') {
      return [withSpaceRunsApart(child)];
    }
    return (child.marks ?? []).length > 0 ? cutAfterRuns(child) : [child];
  });
  return { ...node, content };
}
