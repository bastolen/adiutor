/**
 * @file Texts whose link holds what would be a link of its own (an image,
 * an address between angle brackets), shared by the tests of the page's and
 * the email's renderers: HTML has no link inside a link, so both show one
 * link, with what's inside it as part of its text.
 */

/** One text: what it holds, the Markdown, the one link's text, and its address. */
export type InsideLinkCase = readonly [what: string, markdown: string, text: string, href: string];

/** Texts with a link inside a link's text, as the parser or the renderers would make it. */
const INSIDE_LINK_CASES: readonly InsideLinkCase[] = [
  [
    'an image in a link’s text',
    '[see ![the plan](https://adiutor.dev/plan.png) now](https://adiutor.dev/x)',
    'see the plan (image) now',
    'https://adiutor.dev/x',
  ],
  [
    'an image in italics in a link’s text',
    '[see *![the plan](https://adiutor.dev/plan.png)* now](https://adiutor.dev/x)',
    'see the plan (image) now',
    'https://adiutor.dev/x',
  ],
  [
    'an image that is all of the text of a link defined below it',
    '[![the plan](https://adiutor.dev/plan.png)][docs]\n\n[docs]: https://adiutor.dev/x',
    'the plan (image)',
    'https://adiutor.dev/x',
  ],
  [
    'an address between angle brackets in a link’s text',
    '[see <https://adiutor.dev/y> now](https://adiutor.dev/x)',
    'see https://adiutor.dev/y now',
    'https://adiutor.dev/x',
  ],
];

export default INSIDE_LINK_CASES;

/**
 * A link that isn't shown as one, with an image and an address between angle
 * brackets in its text: nothing nests, so each keeps its own link.
 */
export const NOT_A_LINK_AROUND =
  '[see ![the plan](https://adiutor.dev/plan.png) and <https://adiutor.dev/y>](javascript:alert(1))';
