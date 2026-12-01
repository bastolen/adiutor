/**
 * @file Links whose address Markdown reads in a way of its own (character
 * references, backslashes, brackets, spaces), shared by the tests of the
 * server's renderer and of the editor: both read each text to the same
 * address, and what the editor writes back is read to that address again.
 */

/**
 * One link: what it is, the Markdown, the address it links to (as a browser
 * reads it) and the Markdown the editor writes back.
 */
export type LinkAddressCase = readonly [
  what: string,
  markdown: string,
  href: string,
  written: string,
];

/** Links whose address Markdown reads, with where each links to and how the editor writes it. */
const LINK_ADDRESS_CASES: readonly LinkAddressCase[] = [
  [
    'a named character reference',
    '[the docs](https://adiutor.dev/a&amp;b)',
    'https://adiutor.dev/a&b',
    '[the docs](https://adiutor.dev/a&amp;b)',
  ],
  [
    'a numeric character reference',
    '[the docs](https://adiutor.dev/&#x40;sam)',
    'https://adiutor.dev/@sam',
    '[the docs](https://adiutor.dev/@sam)',
  ],
  [
    'an escaped bracket',
    '[the docs](https://adiutor.dev/a\\(b)',
    'https://adiutor.dev/a(b',
    '[the docs](https://adiutor.dev/a\\(b)',
  ],
  [
    'a space, between angle brackets',
    '[the docs](<https://adiutor.dev/a b>)',
    'https://adiutor.dev/a%20b',
    '[the docs](https://adiutor.dev/a&#x20;b)',
  ],
  [
    'a no-break space',
    '[the docs](https://adiutor.dev/a&nbsp;b)',
    'https://adiutor.dev/a%C2%A0b',
    '[the docs](https://adiutor.dev/a&#xa0;b)',
  ],
  [
    'a backslash inside a reference, which keeps it from being one',
    '[the docs](https://adiutor.dev/a&sol\\;b)',
    'https://adiutor.dev/a&sol;b',
    '[the docs](https://adiutor.dev/a&amp;sol;b)',
  ],
  [
    'a closing bracket in an address written out',
    'See www.adiutor.dev/a)b today',
    'http://www.adiutor.dev/a)b',
    'See [www.adiutor.dev/a)b](http://www.adiutor.dev/a\\)b) today',
  ],
  [
    'a character reference in an address written out, which stays as written',
    'See www.adiutor.dev/a&#x40;b today',
    'http://www.adiutor.dev/a&#x40;b',
    // The editor shows the reference in the link's words as its character; its address keeps it.
    'See [www.adiutor.dev/a@b](http://www.adiutor.dev/a&amp;#x40;b) today',
  ],
];

export default LINK_ADDRESS_CASES;
