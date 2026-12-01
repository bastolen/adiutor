/**
 * @file Character references in a text's words, shared by the tests of the
 * server's renderer and of the editor: both show each text the same way.
 */

/** One text: what it holds, the Markdown and the words a reader sees. */
export type ReferenceCase = readonly [what: string, markdown: string, shown: string];

/** Texts with character references, and how each is shown. */
const REFERENCE_CASES: readonly ReferenceCase[] = [
  ['named references', 'Caf&eacute; &copy; Adiutor', 'Café © Adiutor'],
  ['a no-break space', 'Adiutor&nbsp;Alpha', 'Adiutor Alpha'],
  ['numeric references', 'Ren&#233;e and &#x40;sam', 'Renée and @sam'],
  ['a number HTML reads otherwise', 'Price &#128;5', 'Price �5'],
  ['an escaped reference', 'Caf&amp;eacute;', 'Caf&eacute;'],
  ['an ampersand on its own', 'AT&T and A & B', 'AT&T and A & B'],
  ['a name HTML doesn’t have', 'See &adiutor; now', 'See &adiutor; now'],
  ['a reference in emphasis', '*Caf&eacute;*', 'Café'],
];

export default REFERENCE_CASES;
