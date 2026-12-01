/**
 * @file The web addresses written out in a text that link by themselves,
 * shared by the tests of the server's renderers and of the editor, so both
 * are held to the same cases: the editor links an address as it's typed to
 * where the server links it once the text is sent.
 *
 * Every address is on a public top-level domain with a path: the editor finds
 * typed addresses with linkify, which only knows public domains (not `.test`),
 * and a path keeps the address the same however it's read (a browser adds a
 * `/` to one without).
 */

/** One address that links: what it is, the address as it's written and where it links to. */
export type LinkedCase = readonly [what: string, written: string, href: string];

/** Addresses that link by themselves, with the address each links to as the server gives it. */
const LINKED_CASES: readonly LinkedCase[] = [
  ['a whole address', 'https://adiutor.dev/docs', 'https://adiutor.dev/docs'],
  ['an address that starts with www.', 'www.adiutor.dev/docs', 'http://www.adiutor.dev/docs'],
  ['an address that starts with WWW.', 'WWW.Adiutor.dev/Docs', 'http://www.adiutor.dev/Docs'],
];

export default LINKED_CASES;
