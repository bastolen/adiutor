/**
 * @file The Markdown that must never become a link, shared by the tests of
 * the server's renderer and of the editor, so both are held to the same
 * cases (the editor must stay in step with the server's rules).
 */

/** One text that links nothing: what it is, the Markdown and the words that stay visible. */
export type UnlinkedCase = readonly [what: string, markdown: string, shown: string];

/** Texts that make no link, with the words a reader still sees. */
const UNLINKED_CASES: readonly UnlinkedCase[] = [
  ['a script address', '[click](javascript:alert(1))', 'click'],
  ['a script address in capitals', '[click](JaVaScRiPt:alert(1))', 'click'],
  ['a script address written with an entity', '[click](&#106;avascript:alert(1))', 'click'],
  // eslint-disable-next-line no-script-url -- the text a reader still sees of a refused script address
  ['a script address between angle brackets', '<javascript:alert(1)>', 'javascript:alert(1)'],
  [
    'a script address defined below the text',
    '[click][later]\n\n[later]: javascript:alert(1)',
    'click',
  ],
  ['a data address', '[click](data:text/html,<script>alert(1)</script>)', 'click'],
  ['a vbscript address', '[click](vbscript:msgbox(1))', 'click'],
  ['a page of Adiutor itself', '[click](/admin/settings/staff)', 'click'],
  ['an address without a scheme', '[click](//adiutor.dev/docs)', 'click'],
  ['an email address behind a text', '[click](mailto:user@adiutor.dev)', 'click'],
  ['an email address', 'Write to user@adiutor.dev today', 'user@adiutor.dev'],
  [
    'an email address that starts with www.',
    'Write to www.sam@adiutor.dev today',
    'www.sam@adiutor.dev',
  ],
  ['a www. address inside a word', 'See wwww.adiutor.dev today', 'wwww.adiutor.dev'],
  [
    'an address with a scheme after a letter',
    'See xhttps://adiutor.dev today',
    'xhttps://adiutor.dev',
  ],
  [
    'an address with a host before an @',
    'See https://adiutor.dev@adiutor.test/docs today',
    'https://adiutor.dev@adiutor.test/docs',
  ],
  [
    'a www. address with a user name and password',
    'See www.sam:secret@adiutor.test/docs today',
    'www.sam:secret@adiutor.test/docs',
  ],
  [
    'a link with a user name before its host',
    '[the docs](https://sam@adiutor.dev/docs)',
    'the docs',
  ],
  [
    'a link whose backslash before an @ the page writes as %5C, a user name',
    '[the docs](https://adiutor.dev\\\\docs\\\\@adiutor.test)',
    'the docs',
  ],
  [
    'a link with an @ written as a character reference before its host',
    '[the docs](https://www.adiutor.dev&commat;adiutor.test/docs)',
    'the docs',
  ],
];

export default UNLINKED_CASES;
