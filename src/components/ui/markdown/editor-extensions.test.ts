/**
 * @file Tests for what the editor knows of Markdown: what it reads and
 * writes back, and that it stays in step with how the server renders a text.
 */
import { render } from '@testing-library/react';
import { Editor, type JSONContent } from '@tiptap/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import { cleanMultilineText } from '@/lib/requests';

import BLANK_LINE_CASES from '../../../../tests/ui/blank-lines';
import CODE_BLOCK_CASES, { INFO_STRING_CASES } from '../../../../tests/ui/code-blocks';
import SAVING_CASES, { PASTED_TABLE_CASES } from '../../../../tests/ui/kept-on-saving';
import LINE_BREAK_CASES from '../../../../tests/ui/line-breaks';
import LINE_START_CASES from '../../../../tests/ui/line-starts';
import LINK_ADDRESS_CASES from '../../../../tests/ui/link-addresses';
import LINK_READING_CASES, {
  RENDERED_ADDRESS_CASES,
  shownLinks,
  shownText,
} from '../../../../tests/ui/link-reading';
import LINKED_CASES from '../../../../tests/ui/linked-markdown';
import LIST_CASES, { NOT_LIST_CASES } from '../../../../tests/ui/lists';
import NESTED_LIST_CASES from '../../../../tests/ui/nested-lists';
import REFERENCE_CASES from '../../../../tests/ui/references';
import shownShape from '../../../../tests/ui/shown-shape';
import UNLINKED_CASES from '../../../../tests/ui/unlinked-markdown';
import {
  editorExtensions,
  followedAddress,
  pasteMarkdown,
  readMarkdown,
  withoutOwnLooks,
  writeMarkdown,
} from './editor-extensions';
import { format } from './editor-formatting';
import type { MentionList } from './editor-mentions';
import MarkdownText from './markdown-text';

// What the server shows is compared with Adiutor's own address, whose staff pages a text doesn't link to.
vi.mock('@/lib/env', () => ({ appUrl: 'https://adiutor.dev' }));

/** The editors made by a test, to take down after it. */
const editors: Editor[] = [];

/**
 * Makes an editor that holds a Markdown text.
 *
 * @param markdown - The text.
 * @returns The editor.
 */
function editorWith(markdown = ''): Editor {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions({
      /**
       * Labels an image.
       *
       * @param description - Its description.
       * @returns The label.
       */
      image: (description) => (description ? `${description} (image)` : 'Image'),
      /**
       * Names a task's checkbox.
       *
       * @param task - The task.
       * @param done - Whether it's ticked.
       * @returns The name.
       */
      task: (task, done) => `${done ? 'Done' : 'To do'}: ${task}`,
      code: 'Code',
    }),
  });
  editors.push(editor);
  readMarkdown(editor, markdown);
  return editor;
}

/**
 * Reads a Markdown text into an editor and writes it back.
 *
 * @param markdown - The text.
 * @returns What the editor makes of it.
 */
const roundTrip = (markdown: string) => writeMarkdown(editorWith(markdown));

/**
 * Lists nested in each other's only item, as deep as asked, each item's words "a".
 *
 * @param depth - How deep.
 * @returns The lists as Markdown, each item on a line of its own.
 */
const nestedItems = (depth: number) =>
  Array.from({ length: depth }, (_, level) => `${'  '.repeat(level)}- a\n`).join('');

/**
 * Pastes text into an editor, as a browser does.
 *
 * @param editor - The editor.
 * @param data - What's on the clipboard, by type.
 * @returns Whether the editor's Markdown paste handled it.
 */
function paste(editor: Editor, data: Record<string, string>): boolean {
  const event = new Event('paste') as ClipboardEvent;
  Object.defineProperty(event, 'clipboardData', {
    value: {
      /**
       * Reads the clipboard.
       *
       * @param type - The type asked for.
       * @returns What's there in that type.
       */
      getData: (type: string) => data[type] ?? '',
    },
  });
  return pasteMarkdown(editor, event);
}

/**
 * Copies what's selected in an editor, as a browser does: the editor puts
 * it on the clipboard in its own HTML and as plain text.
 *
 * @param editor - The editor.
 * @returns What's on the clipboard, by type.
 */
function copyFrom(editor: Editor): Record<string, string> {
  const copied = new Map<string, string>();
  const event = new Event('copy', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: {
      /** Empties the clipboard. */
      clearData: () => {
        copied.clear();
      },
      /**
       * Puts something on the clipboard.
       *
       * @param type - Its type.
       * @param value - It.
       */
      setData: (type: string, value: string) => {
        copied.set(type, value);
      },
    },
  });
  editor.view.dom.dispatchEvent(event);
  return Object.fromEntries(copied);
}

/**
 * Pastes into an editor through the browser's paste event, so everything
 * that takes a paste has its turn, as in a browser.
 *
 * @param editor - The editor.
 * @param data - What's on the clipboard, by type.
 */
function pasteIn(editor: Editor, data: Record<string, string>) {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: {
      types: Object.keys(data),
      /**
       * Reads the clipboard.
       *
       * @param type - The type asked for.
       * @returns What's there in that type.
       */
      getData: (type: string) => data[type] ?? '',
    },
  });
  editor.view.dom.dispatchEvent(event);
}

/**
 * Puts text in an editor where its cursor is, one character per step, as
 * typing does (without a page, no key is pressed): an address links once the
 * space after it comes in.
 *
 * @param editor - The editor.
 * @param text - The text.
 */
function insertAsTyped(editor: Editor, text: string) {
  [...text].forEach((character) => {
    editor.view.dispatch(editor.state.tr.insertText(character));
  });
}

/**
 * Types text into an editor one character at a time as a browser does: each
 * is offered to the editor's text input first (where a block's shortcut, such
 * as `- `, acts), and put in as it is when nothing takes it.
 *
 * @param editor - The editor.
 * @param text - The text.
 */
function typeIn(editor: Editor, text: string) {
  [...text].forEach((character) => {
    const { view } = editor;
    const { from, to } = view.state.selection;
    const taken = view.someProp('handleTextInput', (handle) =>
      handle(view, from, to, character, () => view.state.tr.insertText(character, from, to)),
    );
    if (taken !== true) {
      view.dispatch(view.state.tr.insertText(character, from, to));
    }
  });
}

/**
 * The addresses an editor's links go to, as a browser reads them.
 *
 * @param editor - The editor.
 * @returns Each link's address, in order.
 */
const linkedAddresses = (editor: Editor) =>
  [...editor.view.dom.querySelectorAll('a')].map(
    (link) => new URL(link.getAttribute('href') ?? '').href,
  );

/**
 * Puts the cursor inside a word of an editor's text.
 *
 * @param editor - The editor.
 * @param word - A word in its text.
 */
function putCursorIn(editor: Editor, word: string) {
  let at: number | null = null;
  editor.state.doc.descendants((node, position) => {
    if (at === null && node.isText && node.text?.includes(word)) {
      at = position + node.text.indexOf(word) + 1;
    }
  });
  if (at === null) {
    throw new Error(`No "${word}" in the editor`);
  }
  editor.commands.setTextSelection(at);
}

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

/**
 * The code of the blocks in an editor (their own view isn't drawn without a page).
 *
 * @param editor - The editor.
 * @returns Each block's code, in order.
 */
function codeIn(editor: Editor): string[] {
  const code: string[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'codeBlock') {
      code.push(node.textContent);
    }
    return true;
  });
  return code;
}

describe('reading and writing Markdown', () => {
  it.each([
    ['a heading', '# Title'],
    ['emphasis', 'Some **bold**, *italic*, ~~gone~~ and `code`.'],
    ['a list with a nested one', '- one\n- two\n  - nested'],
    ['a numbered list', '1. first\n2. second'],
    ['things to do', '- [x] done\n- [ ] todo'],
    ['a quotation', '> quoted'],
    ['a link', '[the docs](https://adiutor.dev/docs)'],
    ['a block of code with its language', '```ts\nconst a = 1;\n```'],
    ['two paragraphs', 'first\n\nsecond'],
  ])('keeps %s as it was written', (_what, markdown) => {
    expect(roundTrip(markdown)).toBe(markdown);
  });

  it.each([
    ['paragraphs', (index: number) => `Line ${index}\n\n`, 'p'],
    ['headings', (index: number) => `## Line ${index}\n\n`, 'h2'],
  ])('reads many %s in time with their count', (_what, block, tagName) => {
    const markdown = Array.from({ length: 20_000 }, (_, index) => block(index)).join('');
    const started = performance.now();

    const editor = editorWith(markdown);

    // Tiptap's readers of a table and of tasks split all the text left into lines at every block:
    // half a minute.
    expect(performance.now() - started).toBeLessThan(3000);
    expect(editor.view.dom.querySelectorAll(tagName)).toHaveLength(20_000);
  });

  it('keeps a line break inside a paragraph', () => {
    const editor = editorWith('line one\nline two');

    expect(editor.getHTML()).toBe('<p>line one<br>line two</p>');
    expect(writeMarkdown(editor)).toBe('line one  \nline two');
  });

  it('keeps a table, with its columns’ alignment', () => {
    const markdown = roundTrip('| Day | Hours |\n| :-- | --: |\n| Monday | 9 to 5 |');

    expect(markdown).toMatch(/^\| Day +\| Hours +\|\n\| :-+ \| -+: \|\n\| Monday +\| 9 to 5 +\|$/);
  });

  it('starts from the text it was given: undoing doesn’t take it out', () => {
    const editor = editorWith('Text from before the editor was there.');

    expect(editor.can().undo()).toBe(false);
    editor.commands.insertContent(' More.');
    editor.commands.undo();
    expect(writeMarkdown(editor)).toBe('Text from before the editor was there.');
    expect(editor.can().undo()).toBe(false);
  });

  it('writes nothing for an editor without text', () => {
    expect(writeMarkdown(editorWith(''))).toBe('');
    expect(writeMarkdown(editorWith('   \n\n'))).toBe('');
  });

  it('gives the elements the classes they have where a text is read', () => {
    const editor = editorWith('- one\n\n> quoted\n\n[link](https://adiutor.dev)');
    const { dom } = editor.view;

    expect(dom.querySelector('ul')).toHaveClass('list-disc');
    expect(dom.querySelector('blockquote')).toHaveClass('border-l-2');
    expect(dom.querySelector('a')).toHaveClass('text-highlight', 'underline');
  });
});

describe('what the editor leaves as it was typed', () => {
  it.each([
    ['a tag', 'use the <b> tag'],
    ['bold written as HTML', 'this is <b>bold</b>'],
    ['a script', '<script>alert(1)</script>'],
    ['a comment', 'before <!-- a note --> after'],
    ['a comparison', 'a < b > c'],
  ])('shows %s as text, and sends it so that it’s read as text', (_what, markdown) => {
    const editor = editorWith(markdown);

    expect(editor.view.dom.querySelector('b, strong, script')).toBeNull();
    expect(editor.getText()).toBe(markdown);
    // Written with entities, which the server shows as the characters they stand for.
    const written = writeMarkdown(editor);
    expect(written).not.toMatch(/<[a-z!/]/i);
    expect(written.replaceAll('&lt;', '<').replaceAll('&gt;', '>')).toBe(markdown);
  });

  it('keeps HTML inside code as it is', () => {
    expect(roundTrip('`<b>` and\n\n```html\n<b>bold</b>\n```')).toBe(
      '`<b>` and\n\n```html\n<b>bold</b>\n```',
    );
  });

  it('keeps an image as it was written, and shows it by its description', () => {
    const markdown = 'See ![The plan](https://adiutor.dev/plan.png "Plan") here';
    const editor = editorWith(markdown);

    expect(editor.view.dom.querySelector('img')).toBeNull();
    expect(editor.view.dom.querySelector('[data-written-image]')?.textContent).toBe(
      'The plan (image)',
    );
    expect(writeMarkdown(editor)).toBe(markdown);
  });

  it('writes marks someone typed as text so that they stay text', () => {
    const editor = editorWith('');
    editor.commands.insertContent({
      type: 'paragraph',
      content: [{ type: 'text', text: '2 * 3 * 4 and _under_ [brackets]' }],
    });

    expect(writeMarkdown(editor)).toBe('2 \\* 3 \\* 4 and \\_under\\_ \\[brackets\\]');
  });
});

describe('links', () => {
  it('links whole web addresses, written out or behind a text', () => {
    const editor = editorWith('[the docs](https://adiutor.dev/docs) and https://adiutor.dev/x');

    const links = [...editor.view.dom.querySelectorAll('a')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://adiutor.dev/docs',
      'https://adiutor.dev/x',
    ]);
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  });

  it.each(LINKED_CASES)(
    'links %s as it’s typed, where the server links it',
    (_what, written, href) => {
      const editor = editorWith();

      insertAsTyped(editor, `See ${written} first.`);

      expect(linkedAddresses(editor)).toEqual([href]);
      expect(editor.view.dom.querySelector('a')).toHaveTextContent(written);
    },
  );

  it('writes a typed www. address as a link to it with http, as the server reads it', () => {
    const editor = editorWith();

    insertAsTyped(editor, 'See www.adiutor.dev/docs first.');

    expect(writeMarkdown(editor)).toBe(
      'See [www.adiutor.dev/docs](http://www.adiutor.dev/docs) first.',
    );
  });

  it.each(LINKED_CASES)(
    'reads %s written out as the link the server shows',
    (_what, written, href) => {
      const editor = editorWith(`See ${written} first.`);

      expect(linkedAddresses(editor)).toEqual([href]);
      expect(editor.view.dom.querySelector('a')).toHaveTextContent(written);
    },
  );

  it('writes a WWW. address read from Markdown as a link to it with http, as the server reads it', () => {
    const editor = editorWith('See WWW.Adiutor.dev/Docs first.');

    expect(writeMarkdown(editor)).toBe(
      'See [WWW.Adiutor.dev/Docs](http://WWW.Adiutor.dev/Docs) first.',
    );
  });

  it.each([
    ['a www. address inside a word', 'wwww.adiutor.dev/docs'],
    ['a www. address after a digit', '1www.adiutor.dev/docs'],
    ['a www. address after a letter with an accent', 'éwww.adiutor.dev/docs'],
    ['a WWW. address inside a word', 'aWWW.adiutor.dev/docs'],
    ['an address with a scheme after a letter', 'xhttps://adiutor.dev/docs'],
  ])('reads %s as text and writes it back as it was, as the server shows it', (_what, written) => {
    const editor = editorWith(`See ${written} first.`);

    expect(editor.view.dom.querySelector('a')).toBeNull();
    expect(writeMarkdown(editor)).toBe(`See ${written} first.`);
  });

  it('reads a www. address after a letter written as a character reference as text', () => {
    const editor = editorWith('See &#65;www.adiutor.dev/docs first.');

    expect(editor.view.dom.querySelector('a')).toBeNull();
    expect(editor.getText()).toBe('See Awww.adiutor.dev/docs first.');
  });

  it('links a www. later in the same word, where the server links it', () => {
    const editor = editorWith(
      'See wwww.www.adiutor.dev/a, xhttps://www.adiutor.dev/b and docs.adiutor.dev/www.adiutor.dev/c',
    );

    expect(linkedAddresses(editor)).toEqual([
      'http://www.adiutor.dev/a',
      'http://www.adiutor.dev/b',
      'http://www.adiutor.dev/c',
    ]);
  });

  it('links an address after a punctuation mark, a symbol or a digit, where the server links it', () => {
    const editor = editorWith(
      '(www.adiutor.dev/a) "www.adiutor.dev/b" $www.adiutor.dev/c 1https://adiutor.dev/d',
    );

    expect(linkedAddresses(editor)).toEqual([
      'http://www.adiutor.dev/a',
      'http://www.adiutor.dev/b',
      'http://www.adiutor.dev/c',
      'https://adiutor.dev/d',
    ]);
  });

  it('links a WWW. address after a colon or an @, as the server does', () => {
    const editor = editorWith(
      'Note: WWW.adiutor.dev/a, a:WWW.adiutor.dev/b and a @ WWW.adiutor.dev/c',
    );

    expect(linkedAddresses(editor)).toEqual([
      'http://www.adiutor.dev/a',
      'http://www.adiutor.dev/b',
      'http://www.adiutor.dev/c',
    ]);
  });

  it('reads underscores in an address inside a word as the server does, not as emphasis', () => {
    const editor = editorWith('See xhttps://adiutor.dev/a_b_c and awww.adiutor.dev/d_e_f first.');

    expect(editor.view.dom.querySelector('a')).toBeNull();
    expect(editor.view.dom.querySelector('em')).toBeNull();
    expect(editor.getText()).toBe(
      'See xhttps://adiutor.dev/a_b_c and awww.adiutor.dev/d_e_f first.',
    );
  });

  it('keeps emphasis in a link’s own text, where the server reads no address', () => {
    const editor = editorWith('[see www.adiutor.dev/a*b*x](https://adiutor.dev/x)');

    expect(editor.view.dom.querySelector('em')).toHaveTextContent('b');
    expect(writeMarkdown(editor)).toBe('[see www.adiutor.dev/a*b*x](https://adiutor.dev/x)');
  });

  it.each([
    [
      'a letter written as a reference before a scheme',
      '&#97;https://adiutor.dev/a now',
      'https://adiutor.dev/a',
    ],
    [
      'a square bracket in code before it',
      '`[` www.adiutor.dev/a*b* now',
      'http://www.adiutor.dev/a*b',
    ],
    [
      'a square bracket closed inside emphasis',
      '[a *b]* www.adiutor.dev/a*b* now',
      'http://www.adiutor.dev/a*b',
    ],
    [
      // As the server renders it, with the `]` percent-encoded.
      'a no-break space before it',
      'x&nbsp;www.adiutor.dev/a](x) now',
      'http://www.adiutor.dev/a%5D(x)',
    ],
  ])('ends an address with %s where the server does', (_what, markdown, href) => {
    expect(linkedAddresses(editorWith(markdown))).toEqual([href]);
  });

  it.each([
    [
      // Micromark reads the `]` in the first address, which only remark links, so no `[` is open.
      'a square bracket closed in an address only remark links',
      '[a https://adiutor.dev/x]y https://adiutor.dev/c[~~d~~ now',
      ['https://adiutor.dev/x%5Dy', 'https://adiutor.dev/c%5B~~d'],
      '[a https://adiutor.dev/x]y https://adiutor.dev/c[~~d~~ now',
    ],
    [
      // Micromark's first address is one piece, so its `[` opens nothing.
      'a square bracket in an address micromark links',
      'https://adiutor.dev/a[b *https://adiutor.dev/c*d* now',
      ['https://adiutor.dev/a%5Bb', 'https://adiutor.dev/c*d'],
      'https://adiutor.dev/a[b https://adiutor.dev/c*d now',
    ],
  ])('counts %s as the server does', (_what, markdown, hrefs, text) => {
    const editor = editorWith(markdown);

    expect(linkedAddresses(editor)).toEqual(hrefs);
    expect(editor.getText()).toBe(text);
  });

  it('keeps a WWW. address in a link’s own text part of that link', () => {
    const editor = editorWith('[see WWW.adiutor.dev](https://adiutor.dev/docs)');

    expect(linkedAddresses(editor)).toEqual(['https://adiutor.dev/docs']);
    expect(writeMarkdown(editor)).toBe('[see WWW.adiutor.dev](https://adiutor.dev/docs)');
  });

  it('reads pasted plain text by the same rule', () => {
    const editor = editorWith();

    pasteIn(editor, { 'text/plain': 'See wwww.adiutor.dev/a and WWW.adiutor.dev/b' });

    expect(linkedAddresses(editor)).toEqual(['http://www.adiutor.dev/b']);
  });

  it('keeps one copy of each reader extension, however many editors are made', () => {
    const editor = editorWith('See www.adiutor.dev first.');
    editorWith('See www.adiutor.dev first.');
    // A field keeps its extensions and makes a new editor with them when its page is shown again.
    [1, 2].forEach(() => {
      editors.push(
        new Editor({
          element: document.createElement('div'),
          extensions: editor.options.extensions,
        }),
      );
    });

    const reader = editor.markdown?.instance.defaults.extensions;
    // Tiptap's three (tasks, numbered lists, tables) and the editor's two: lists, and lines indented
    // as code that go on a paragraph.
    expect(reader?.block).toHaveLength(5);
    // The editor's own four: addresses written out, links in brackets, character references, and a
    // line break before a line that starts with a no-break space.
    expect(reader?.inline).toHaveLength(4);
    readMarkdown(
      editor,
      '- [ ] Call Sam\n\n1. First\n\n| a |\n| - |\n| b |\n\nSee wwww.adiutor.dev',
    );
    expect(editor.view.dom.querySelector('ul[data-type="taskList"]')).not.toBeNull();
    expect(editor.view.dom.querySelector('ol')).not.toBeNull();
    expect(editor.view.dom.querySelector('table')).not.toBeNull();
    expect(editor.view.dom.querySelector('a')).toBeNull();
  });

  it('links an address written out in pasted formatted text, a www. one too', () => {
    const editor = editorWith();

    pasteIn(editor, {
      'text/plain': 'See www.adiutor.dev/docs and https://adiutor.dev/guide',
      'text/html': '<p>See www.adiutor.dev/docs and https://adiutor.dev/guide</p>',
    });

    expect(linkedAddresses(editor)).toEqual([
      'http://www.adiutor.dev/docs',
      'https://adiutor.dev/guide',
    ]);
  });

  it('takes a pasted link to a www. address without http as its text, as the server does', () => {
    const editor = editorWith();

    pasteIn(editor, {
      'text/plain': 'the docs',
      'text/html': '<p><a href="www.adiutor.dev/docs">the docs</a></p>',
    });

    expect(writeMarkdown(editor)).toBe('the docs');
    expect(editor.view.dom.querySelector('a')).toBeNull();
  });

  it('links the selection to a www. address pasted over it', () => {
    const editor = editorWith('Read the docs first.');
    // "the docs", after the paragraph's start and "Read ".
    editor.commands.setTextSelection({ from: 6, to: 14 });

    pasteIn(editor, { 'text/plain': 'www.adiutor.dev/docs' });

    expect(writeMarkdown(editor)).toBe('Read [the docs](http://www.adiutor.dev/docs) first.');
  });

  it.each([
    ['an address without www.', 'adiutor.dev/docs'],
    ['an email address that starts with www.', 'www.sam@adiutor.dev'],
    ['an address with a user name before its host', 'https://sam@adiutor.dev/docs'],
    ['a www. address with a user name and password', 'www.sam:secret@adiutor.dev/docs'],
  ])('doesn’t link %s as it’s typed, as the server doesn’t', (_what, written) => {
    const editor = editorWith();

    insertAsTyped(editor, `See ${written} first.`);

    expect(editor.view.dom.querySelector('a')).toBeNull();
    expect(editor.getText()).toBe(`See ${written} first.`);
  });

  it('links an address on any domain as it’s typed or pasted, as the server does', () => {
    // Linkify, which found addresses before, knew only public domains and took this one for an
    // email address; the server links it.
    const written = 'www.intranet/@adiutor.dev';
    const typed = editorWith();
    const pasted = editorWith();
    const over = editorWith('Read the docs first.');
    over.commands.setTextSelection({ from: 6, to: 14 });

    insertAsTyped(typed, `See ${written} and www.adiutor.test/a now.`);
    pasteIn(pasted, {
      'text/plain': `See ${written} now.`,
      'text/html': `<p>See ${written} now.</p>`,
    });
    pasteIn(over, { 'text/plain': written });

    expect(linkedAddresses(typed)).toEqual([
      'http://www.intranet/@adiutor.dev',
      'http://www.adiutor.test/a',
    ]);
    expect(linkedAddresses(pasted)).toEqual(['http://www.intranet/@adiutor.dev']);
    expect(writeMarkdown(over)).toBe('Read [the docs](http://www.intranet/@adiutor.dev) first.');
  });

  it('ends a typed address before a > or an &, as the server reads what’s saved', () => {
    const editor = editorWith();

    insertAsTyped(editor, 'See <https://adiutor.dev/docs> and www.intranet& now.');

    expect(linkedAddresses(editor)).toEqual(['https://adiutor.dev/docs', 'http://www.intranet/']);
  });

  it('ends a pasted address at a line break or a mention after it', () => {
    const editor = editorWith();

    pasteIn(editor, {
      'text/plain': 'See https://adiutor.dev/docs Thanks, Pat',
      'text/html': '<p>See https://adiutor.dev/docs<br>Thanks, Pat</p>',
    });

    expect(linkedAddresses(editor)).toEqual(['https://adiutor.dev/docs']);
    expect(editor.getText()).toContain('Thanks, Pat');
  });

  it('links nothing typed or pasted that the server doesn’t link', () => {
    const typed = editorWith();
    const over = editorWith('Read the docs first.');
    over.commands.setTextSelection({ from: 6, to: 14 });

    insertAsTyped(typed, 'See wwww.adiutor.dev, xhttps://adiutor.dev and HTTPS://adiutor.dev now.');
    pasteIn(over, { 'text/plain': 'www.sam@adiutor.dev' });

    expect(typed.view.dom.querySelector('a')).toBeNull();
    expect(over.view.dom.querySelector('a')).toBeNull();
  });

  it('sets a link only to a whole address, though a typed www. address links', () => {
    const editor = editorWith('Read the docs first.');
    editor.commands.setTextSelection({ from: 6, to: 14 });

    expect(editor.commands.setLink({ href: 'www.adiutor.dev/docs' })).toBe(false);
    expect(editor.commands.toggleLink({ href: 'www.adiutor.dev/docs' })).toBe(false);
    expect(editor.view.dom.querySelector('a')).toBeNull();
    expect(editor.commands.setLink({ href: 'http://www.adiutor.dev/docs' })).toBe(true);
    expect(writeMarkdown(editor)).toBe('Read [the docs](http://www.adiutor.dev/docs) first.');
    // Taking the link away needs no address.
    expect(editor.commands.toggleLink()).toBe(true);
    expect(writeMarkdown(editor)).toBe('Read the docs first.');
  });

  it.each(LINK_ADDRESS_CASES)(
    'reads an address with %s as the server does, and writes it so it reads back the same',
    (_what, markdown, href, written) => {
      const editor = editorWith(markdown);

      expect(linkedAddresses(editor)).toEqual([href]);
      expect(writeMarkdown(editor)).toBe(written);
      expect(linkedAddresses(editorWith(written))).toEqual([href]);
    },
  );

  it.each(LINK_READING_CASES)(
    'reads %s as the server does, and writes it so it reads back the same',
    (_what, markdown, written, text, links) => {
      const editor = editorWith(markdown);
      const again = editorWith(writeMarkdown(editor));

      expect(shownText(editor.view.dom)).toBe(text);
      expect(shownLinks(editor.view.dom)).toEqual(links);
      expect(writeMarkdown(editor)).toBe(written);
      expect(shownText(again.view.dom)).toBe(text);
      expect(shownLinks(again.view.dom)).toEqual(links);
      expect(writeMarkdown(again)).toBe(written);
    },
  );

  it.each(RENDERED_ADDRESS_CASES)(
    'gives a link with %s the address the page gives it, so it goes where it will for readers',
    (_what, markdown, href) => {
      const editor = editorWith(markdown);

      expect(editor.view.dom.querySelector('a')).toHaveAttribute('href', href);
      // The address is kept as written, and goes to the same place once saved.
      expect(writeMarkdown(editorWith(writeMarkdown(editor)))).toBe(writeMarkdown(editor));
      expect(editorWith(writeMarkdown(editor)).view.dom.querySelector('a')).toHaveAttribute(
        'href',
        href,
      );
    },
  );

  it('writes an image in a link’s text inside the link, also one linked in the editor', () => {
    const editor = editorWith('See ![the plan](https://adiutor.dev/plan.png) now.');
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });

    editor.commands.setLink({ href: 'https://adiutor.dev/docs' });

    expect(shownLinks(editor.view.dom)).toEqual([
      'See the plan (image) now. → https://adiutor.dev/docs',
    ]);
    expect(writeMarkdown(editor)).toBe(
      '[See ![the plan](https://adiutor.dev/plan.png) now.](https://adiutor.dev/docs)',
    );
  });

  it('writes an image with a link of its own beside the link around it, which would be text', () => {
    const editor = editorWith('See ![the [new] plan](https://adiutor.dev/plan.png) now.');
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    editor.commands.setLink({ href: 'https://adiutor.dev/docs' });
    const inner = editorWith(
      'See ![a [b](https://adiutor.dev/b) c](https://adiutor.dev/plan.png).',
    );
    inner.commands.setTextSelection({ from: 1, to: inner.state.doc.content.size - 1 });
    inner.commands.setLink({ href: 'https://adiutor.dev/docs' });

    expect(writeMarkdown(editor)).toBe(
      '[See ![the [new] plan](https://adiutor.dev/plan.png) now.](https://adiutor.dev/docs)',
    );
    expect(writeMarkdown(inner)).toBe(
      '[See](https://adiutor.dev/docs) ![a [b](https://adiutor.dev/b) c](https://adiutor.dev/plan.png)[.](https://adiutor.dev/docs)',
    );
  });

  it.each([
    [
      'a list item',
      '- **a ![b\n  c](https://adiutor.dev/b.png) d**',
      '- **a ![b\n  c](https://adiutor.dev/b.png) d**',
    ],
    [
      'a task nested in a list, with a line that starts like a list',
      '- a\n  - [x] **[![x\n    *\n    see](https://adiutor.dev/p.png)](https://adiutor.dev/x) y**',
      '- a\n  - [x] **[![x\n    *\n    see](https://adiutor.dev/p.png)](https://adiutor.dev/x) y**',
    ],
    [
      'a quotation in a list, with a line that starts like a numbered list',
      '- > *a ![b\n  > 2) c](https://adiutor.dev/b.png)*',
      '-\n  > *a ![b\n  > 2\\) c](https://adiutor.dev/b.png)*',
    ],
    [
      'a list nested deep, whose later lines go without its indentation',
      `${nestedItems(7)}${'  '.repeat(7)}- ~~a ![b\nc](https://adiutor.dev/b.png)~~`,
      `${nestedItems(7)}${'  '.repeat(7)}- ~~a ![b\nc](https://adiutor.dev/b.png)~~`,
    ],
  ])(
    'writes an image over lines inside formatting or a link in %s in its place',
    (_where, markdown, written) => {
      const editor = editorWith(markdown);
      const { container: page } = render(
        createElement(MarkdownText, { text: markdown, id: 'text', fallback: null }),
      );
      const { container: saved } = render(
        createElement(MarkdownText, { text: written, id: 'saved', fallback: null }),
      );

      expect(writeMarkdown(editor)).toBe(written);
      expect(writeMarkdown(editorWith(written))).toBe(written);
      expect(shownShape(saved)).toBe(shownShape(page));
    },
  );

  it.each([
    [
      'its words',
      'See \uE0000\uE000 and [the ![plan](https://adiutor.dev/plan.png)](https://adiutor.dev/docs)',
    ],
    [
      'a link’s address',
      '[a ![b](https://adiutor.dev/b.png) c](https://adiutor.dev/\uE0000\uE000)',
    ],
    [
      'a mention’s name',
      '[a ![b](https://adiutor.dev/b.png) c](https://adiutor.dev/x) [@A\uE0000\uE000](mention:Ren0000000000000000000)',
    ],
    [
      'an image’s description',
      '[a ![b \uE0000\uE000](https://adiutor.dev/b.png) c](https://adiutor.dev/x)',
    ],
  ])(
    'keeps a text whose %s hold the editor’s own mark for a held image as it is',
    (_what, markdown) => {
      const editor = editorWith(markdown);

      // Such a text holds no image in its place: the image is written beside the link, as before.
      const written = writeMarkdown(editor);
      const again = editorWith(written);
      expect(written.match(/!\[/g)).toHaveLength(1);
      expect(new Set(linkedAddresses(again))).toEqual(new Set(linkedAddresses(editor)));
      expect(again.getText()).toBe(editor.getText());
      expect(writeMarkdown(again)).toBe(written);
    },
  );

  it('reads an address between angle brackets in a link’s text as part of the link, as readers get it', () => {
    const editor = editorWith('[see <https://adiutor.dev/a> now](https://adiutor.dev/docs)');
    const saved = writeMarkdown(editor);

    // HTML has no link inside a link: readers get one link, and so does the editor.
    expect(shownLinks(editor.view.dom)).toEqual([
      'see https://adiutor.dev/a now → https://adiutor.dev/docs',
    ]);
    expect(saved).toBe('[see https://adiutor.dev/a now](https://adiutor.dev/docs)');
    expect(
      shownLinks(
        render(createElement(MarkdownText, { text: saved, id: 'text', fallback: null })).container,
      ),
    ).toEqual(shownLinks(editor.view.dom));
  });

  it('keeps an address between angle brackets its own link in the text of a link that doesn’t link', () => {
    const editor = editorWith('[see <https://adiutor.dev/a> now](javascript:alert(1))');

    expect(shownLinks(editor.view.dom)).toEqual(['https://adiutor.dev/a → https://adiutor.dev/a']);
    expect(
      shownLinks(
        render(
          createElement(MarkdownText, {
            text: writeMarkdown(editor),
            id: 'text',
            fallback: null,
          }),
        ).container,
      ),
    ).toEqual(shownLinks(editor.view.dom));
  });

  it.each([
    ['bold', 'bold', '**b**'],
    ['italics', 'italic', '*b*'],
    ['strikethrough', 'strike', '~~b~~'],
    ['code', 'code', '`b`'],
  ])('links an address typed right after %s, as the server links it', (_what, mark, written) => {
    const editor = editorWith();

    ['www.intranet', 'https://adiutor.dev/docs'].forEach((address) => {
      insertAsTyped(editor, 'See ');
      editor.commands.setMark(mark);
      insertAsTyped(editor, 'b');
      editor.commands.unsetMark(mark);
      insertAsTyped(editor, `${address} now. `);
    });

    const saved = writeMarkdown(editor);
    expect(linkedAddresses(editor)).toEqual(['http://www.intranet/', 'https://adiutor.dev/docs']);
    expect(saved).toBe(
      `See ${written}[www.intranet](http://www.intranet) now. See ${written}[https://adiutor.dev/docs](https://adiutor.dev/docs) now.`,
    );
    expect(
      shownLinks(
        render(createElement(MarkdownText, { text: saved, id: 'text', fallback: null })).container,
      ),
    ).toEqual(shownLinks(editor.view.dom));
  });

  it('links an address typed right after a link, and one typed in bold right after a word', () => {
    const editor = editorWith('See [the docs](https://adiutor.dev/docs)');
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);

    insertAsTyped(editor, 'www.intranet then b');
    editor.commands.setMark('bold');
    insertAsTyped(editor, 'www.adiutor.test');
    editor.commands.unsetMark('bold');
    insertAsTyped(editor, ' now. ');

    const saved = writeMarkdown(editor);
    expect(linkedAddresses(editor)).toEqual([
      'https://adiutor.dev/docs',
      'http://www.intranet/',
      'http://www.adiutor.test/',
    ]);
    expect(
      shownLinks(
        render(createElement(MarkdownText, { text: saved, id: 'text', fallback: null })).container,
      ),
    ).toEqual(shownLinks(editor.view.dom));
  });

  it('reads a long text full of square brackets and images inside images quickly', () => {
    /**
     * Images nested inside each other's descriptions.
     *
     * @param depth - How many.
     * @returns Their Markdown.
     */
    const nested = (depth: number) =>
      `${'![x '.repeat(depth)}${'](https://adiutor.dev/i)'.repeat(depth)}`;
    const text = [
      '[a '.repeat(5000),
      '[b](https://adiutor.dev/b) '.repeat(2000),
      '](https://adiutor.dev/c)'.repeat(2000),
      `${nested(36)} `.repeat(30),
      nested(3000),
    ].join('\n');
    const started = performance.now();

    editorWith(text);

    // Two and a half seconds is far more than this takes; a reading that grew with the square of
    // the text's length, or read each image's description again inside each image around it,
    // would take many seconds.
    expect(performance.now() - started).toBeLessThan(2500);
  });

  it('links no word read before an image at a text’s end as if it were typed', () => {
    // The text of a link the server shows as text, ending in an address, then an image.
    const editor = editorWith('[x www.adiutor.dev](javascript:x)![i](https://adiutor.dev/i.png)');

    expect(editor.view.dom.querySelector('a')).toBeNull();
    expect(editor.getText()).toBe('x www.adiutor.dev');
  });

  it.each([
    [
      'square brackets in a link’s text that a refused definition would make a link',
      '[[r]](https://adiutor.dev).evil.dev\n\n[r]: (',
      ['[r] → https://adiutor.dev/'],
    ],
    [
      'a link’s text that a refused definition would make text',
      '[the docs [r]](https://adiutor.dev)\n\n[r]: )',
      ['the docs [r] → https://adiutor.dev/'],
    ],
    [
      'a definition right under a refused one, which is text to the server',
      '[r] and [[r]](https://adiutor.dev).evil.dev\n\n[r]: a)b\n[r]: https://adiutor.dev/b',
      ['[r] → https://adiutor.dev/'],
    ],
    [
      'the first definition the server takes, after one it refuses',
      '[r] and [a][r]\n\n[r]: (\n\n[r]: https://adiutor.dev/b "t"',
      ['r → https://adiutor.dev/b', 'a → https://adiutor.dev/b'],
    ],
  ])('links only by definitions the server takes: %s', (_what, markdown, links) => {
    const editor = editorWith(markdown);
    const written = writeMarkdown(editor);
    const page = render(
      createElement(MarkdownText, { text: markdown, id: 'text', fallback: null }),
    );
    const saved = render(
      createElement(MarkdownText, { text: written, id: 'saved', fallback: null }),
    );

    // A link the server doesn't make would go elsewhere: `https://adiutor.dev).evil.dev`.
    expect(shownLinks(editor.view.dom)).toEqual(links);
    expect(shownLinks(saved.container)).toEqual(links);
    // The server shows a refused definition and what's under it as text; the editor, as before,
    // leaves them out.
    expect(shownLinks(page.container).slice(0, links.length)).toEqual(links);
  });

  it('links no footnote to its note, also a note that is an address', () => {
    const editor = editorWith('Checked[^1] and [see][^1].\n\n[^1]: https://adiutor.dev/a');

    // Marked takes the note for a link defined below the text, as before; the footnote stays text.
    expect(linkedAddresses(editor)).toEqual([]);
    expect(writeMarkdown(editor)).toBe('Checked\\[^1\\] and \\[see\\]\\[^1\\].');
  });

  it('writes an address whose link was taken off as text, so the server links it no more', () => {
    const editor = editorWith(
      'See www.adiutor.dev and !www.adiutor.dev/a and http://intranet today',
    );
    editor.chain().selectAll().unsetLink().run();

    const written = writeMarkdown(editor);
    // Remark's pass would link the first two as they are; micromark the third.
    expect(written).toBe(
      'See [www.adiutor.dev]() and \\![www.adiutor.dev/a]() and http\\://intranet today',
    );
    expect(linkedAddresses(editorWith(written))).toEqual([]);
    expect(shownText(editorWith(written).view.dom)).toBe(
      'See www.adiutor.dev and !www.adiutor.dev/a and http://intranet today',
    );
    expect(writeMarkdown(editorWith(written))).toBe(written);
  });

  it('reads a line break at the end of a link’s text, and writes it the same each time', () => {
    const editor = editorWith('[the docs\n](https://adiutor.dev/docs) today and [a\n]() b');

    expect(editor.getHTML()).toContain('<br>');
    expect(writeMarkdown(editorWith(writeMarkdown(editor)))).toBe(writeMarkdown(editor));
    expect(writeMarkdown(editor)).toBe(
      '[the docs](https://adiutor.dev/docs)  \n&#x20;today and a  \n&#x20;b',
    );
  });

  it('pairs marks of emphasis by CommonMark’s rule of three, as the server does', () => {
    const editor = editorWith('a*b** c\n\na**b* c\n\n*a**b*\n\n_a__b_');

    // A run that may open and close pairs with no other whose length makes three together.
    expect(editor.getHTML()).toBe(
      '<p>a*b** c</p><p>a**b* c</p><p><em>a**b</em></p><p><em>a__b</em></p>',
    );
  });

  it('keeps one mark of a kind on words in emphasis inside emphasis in a link’s text', () => {
    const editor = editorWith('*[a *b* c](https://adiutor.dev/d) e*');
    const texts = editor.getJSON().content?.[0]?.content ?? [];

    // Two marks of italics on `b` kept it apart from the words around it.
    expect(texts.map((text) => (text.marks ?? []).map((mark) => mark.type))).toEqual([
      ['link', 'italic'],
      ['italic'],
    ]);
  });

  it('writes no title, so a pasted one can’t add a link the editor never showed', () => {
    const editor = editorWith();

    pasteIn(editor, {
      'text/plain': 'the docs',
      'text/html':
        '<p><a href="https://adiutor.dev/docs" title="x&quot;) [www.adiutor.dev](https://adiutor.test) (&quot;">the docs</a></p>',
    });

    const written = writeMarkdown(editor);
    expect(written).toBe('[the docs](https://adiutor.dev/docs)');
    expect(linkedAddresses(editorWith(written))).toEqual(['https://adiutor.dev/docs']);
  });

  it('keeps a link whole in a table, whatever space its address holds', () => {
    const table =
      '| a | b |\n| - | - |\n| [x](https://adiutor.dev/a&#xa0;https://adiutor.dev/b) | z |';
    const editor = editorWith(table);

    const written = writeMarkdown(editor);
    expect(written).toContain('(https://adiutor.dev/a&#xa0;https://adiutor.dev/b)');
    expect(linkedAddresses(editorWith(written))).toEqual(linkedAddresses(editor));
    expect(linkedAddresses(editor)).toHaveLength(1);
  });

  it('keeps space at the end of an address through every save', () => {
    const editor = editorWith('[the docs](https://adiutor.dev/a&nbsp;)');
    const again = editorWith(writeMarkdown(editor));

    expect(writeMarkdown(again)).toBe('[the docs](https://adiutor.dev/a&#xa0;)');
    expect(linkedAddresses(again)).toEqual(['https://adiutor.dev/a%C2%A0']);
  });

  it('writes a line break in an address so the server reads it back', () => {
    const editor = editorWith('[the docs](https://adiutor.dev/&#10;a)');

    expect(writeMarkdown(editor)).toBe('[the docs](https://adiutor.dev/&#xa;a)');
  });

  it('reads a backslash inside a reference in an address as the server does', () => {
    const editor = editorWith('[the docs](https://adiutor.dev/a&sol\\;b)');

    expect(writeMarkdown(editor)).toBe('[the docs](https://adiutor.dev/a&amp;sol;b)');
  });

  it('links no address with its scheme in capitals, which the server shows as text', () => {
    const read = editorWith('See [the docs](HTTPS://adiutor.dev/a) and HTTPS://adiutor.dev/b now.');
    const typed = editorWith();

    insertAsTyped(typed, 'See HTTPS://adiutor.dev/c now.');

    [read, typed].forEach((editor) => {
      expect(editor.view.dom.querySelector('a')).toBeNull();
    });
  });

  it('links no address a backslash gives a user name, as the server doesn’t', () => {
    // The server renders a `\` as `%5C`, which leaves `adiutor.dev%5Cadmin%5C` as a user name
    // before evil.com, where a browser reading the `\` as `/` would stay on adiutor.dev.
    const editor = editorWith('[the docs](https://adiutor.dev\\\\admin\\\\@evil.com)');

    expect(editor.view.dom.querySelector('a')).toBeNull();
    expect(editor.getText()).toBe('the docs');
  });

  it('never links to an address with a user name before its host, set or pasted', () => {
    const editor = editorWith('Read the docs first.');
    editor.commands.setTextSelection({ from: 6, to: 14 });

    expect(editor.commands.setLink({ href: 'https://adiutor.dev@adiutor.test/docs' })).toBe(false);
    // A browser would stay on www.adiutor.dev, but the page writes the `\` as `%5C`: a user name.
    expect(editor.commands.setLink({ href: 'http://www.adiutor.dev\\@adiutor.test/docs' })).toBe(
      false,
    );
    pasteIn(editor, {
      'text/plain': 'the docs',
      'text/html': '<p><a href="https://sam:secret@adiutor.dev/docs">the docs</a></p>',
    });

    expect(editor.view.dom.querySelector('a')).toBeNull();
    expect(writeMarkdown(editor)).toBe('Read the docs first.');
  });

  it.each(UNLINKED_CASES)(
    'links nothing for %s, as the server doesn’t either',
    (_what, markdown, shown) => {
      const editor = editorWith(markdown);

      expect(editor.view.dom.querySelector('a')).toBeNull();
      expect(editor.view.dom.querySelector('[href]')).toBeNull();
      expect(editor.getText()).toContain(shown);
    },
  );
});

describe('line starts', () => {
  it.each(LINE_START_CASES)(
    'writes a line that starts like a block as text, readers seeing what the editor shows: %s',
    (_what, markdown, written, shown) => {
      const editor = editorWith(markdown);

      expect(writeMarkdown(editor)).toBe(written);
      expect(editorWith(written).getText()).toContain(shown);
      expect(
        editorWith(written).view.dom.querySelector('h1, h2, h3, h4, h5, h6, hr, pre, ol'),
      ).toBeNull();
      const { container, unmount } = render(
        createElement(MarkdownText, { text: written, id: 'text', fallback: null }),
      );
      expect(shownShape(container)).toBe(shownShape(editor.view.dom));
      unmount();
    },
  );

  it('writes a paragraph that holds "# " as text, as undoing a heading leaves it', () => {
    const editor = editorWith();
    editor.commands.setContent({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '# Heading' }] }],
    });

    expect(writeMarkdown(editor)).toBe('\\# Heading');
  });

  it.each(['#tag and more', '5-3 = 2', '-5 °C outside', 'C# and F#', 'In 2024. we met'])(
    'leaves ordinary text as it is: %s',
    (text) => {
      expect(roundTrip(text)).toBe(text);
    },
  );
});

describe('headings underlined', () => {
  /**
   * The words of the headings shown in an element, each run of spaces and
   * line breaks as one space.
   *
   * @param root - The element.
   * @returns The headings' words.
   */
  const headings = (root: Element) =>
    [...root.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((heading) =>
      (heading.textContent ?? '').replace(/\s+/g, ' '),
    );

  /**
   * What the server shows of a text, as an element.
   *
   * @param markdown - The text.
   * @returns The element, and how to take it down.
   */
  const server = (markdown: string) =>
    render(createElement(MarkdownText, { text: markdown, id: 'text', fallback: null }));

  it.each([
    ['words that start with a hash tag over dashes', '#tag\n---', ['#tag']],
    ['words that start with a hash tag over equals signs', '#tag\n===', ['#tag']],
    ['a line of hash tags among the words', 'One\n#two\n---', ['One #two']],
    ['a line shaped like a delimiter row under other cells', 'x | y\n| - |\n---', ['x | y | - |']],
    ['words under a rule of stars, which ends the words above it', 'One\n***\ntwo\n---', ['two']],
    ['a line indented as code among the words', 'One\n    two\n---', ['One two']],
    ['a numbered line that can’t start a list there', 'One\n2. two\n---', ['One 2. two']],
    ['words over a line of a no-break space', 'One\n\u00a0\ntwo\n===', ['One two']],
    ['a table that starts among the words', 'One\nx\n| - |\n===', []],
    ['a delimiter row as the first line', '| - |\n---', ['| - |']],
  ])('reads %s as the server does, and writes its heading back', (_what, markdown, shown) => {
    const editor = editorWith(markdown);
    const { container, unmount } = server(markdown);

    expect(headings(editor.view.dom)).toEqual(shown);
    expect(headings(container)).toEqual(shown);
    unmount();
    const written = writeMarkdown(editor);
    expect(headings(editorWith(written).view.dom)).toEqual(shown);
    expect(roundTrip(written)).toBe(written);
  });

  it.each([
    ['dashes', '---'],
    ['equals signs', '==='],
  ])('writes a paragraph whose later line is %s as a paragraph', (_what, line) => {
    const editor = editorWith();
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '#tag' },
            { type: 'hardBreak' },
            { type: 'text', text: line },
          ],
        },
      ],
    });
    const written = writeMarkdown(editor);
    const { container, unmount } = server(written);

    expect(headings(container)).toEqual([]);
    expect(headings(editorWith(written).view.dom)).toEqual([]);
    unmount();
  });
});

describe('line breaks', () => {
  it.each([
    ['in a quote', '> One\n     \u00a0\n> two', '> One  \n> &#xa0;  \n> two'],
    ['in a quote, as a lazy line', '> One\n\u00a0\n> two', '> One  \n> &#xa0;  \n> two'],
    ['in a list in a quote', '> - One\n>   \u00a0\n>   two', '> - One  \n>   &#xa0;  \n>   two'],
    ['in a paragraph', 'One\n\u00a0\ntwo', 'One  \n&#xa0;  \ntwo'],
  ])(
    'writes a line of only a no-break space %s as a reference, which the server shows as the editor does',
    (_what, markdown, written) => {
      const editor = editorWith(markdown);
      const { container, unmount } = render(
        createElement(MarkdownText, { text: markdown, id: 'text', fallback: null }),
      );

      // Tiptap wrote it `>` in a quote, which ended the quote's paragraph there.
      expect(shownShape(editor.view.dom)).toBe(shownShape(container));
      unmount();
      expect(writeMarkdown(editor)).toBe(written);
      expect(roundTrip(written)).toBe(written);
    },
  );

  /**
   * Presses a key in an editor.
   *
   * @param editor - The editor.
   * @param key - The key.
   * @param modifiers - The keys held with it.
   * @returns Whether the editor took the key (and the browser won't act on it).
   */
  const press = (editor: Editor, key: string, modifiers: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', {
      key,
      ...modifiers,
      bubbles: true,
      cancelable: true,
    });
    editor.view.dom.dispatchEvent(event);
    return event.defaultPrevented;
  };

  /**
   * The line breaks an editor shows, without the one ProseMirror adds at the
   * end of a paragraph so its last line has a height.
   *
   * @param editor - The editor.
   * @returns How many there are.
   */
  const shownBreaks = (editor: Editor) =>
    editor.view.dom.querySelectorAll('br:not(.ProseMirror-trailingBreak)').length;

  it.each(LINE_BREAK_CASES)(
    'writes line breaks %s so the paragraph stays one',
    (_what, markdown, written, breaks) => {
      const editor = editorWith(markdown);

      expect(shownBreaks(editor)).toBe(breaks);
      expect(writeMarkdown(editor)).toBe(written);
      expect(shownBreaks(editorWith(written))).toBe(breaks);
    },
  );

  it('writes two line breaks typed in a row as one paragraph', () => {
    const editor = editorWith('One');
    editor.commands.focus('end');

    expect(press(editor, 'Enter', { shiftKey: true })).toBe(true);
    expect(press(editor, 'Enter', { shiftKey: true })).toBe(true);
    insertAsTyped(editor, 'Two');

    expect(writeMarkdown(editor)).toBe('One  \n\\\nTwo');
  });

  it('leaves out the line breaks at the end of a paragraph, which the server doesn’t show', () => {
    const editor = editorWith();
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'One' }, { type: 'hardBreak' }, { type: 'hardBreak' }],
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'Two' }] },
      ],
    });

    expect(writeMarkdown(editor)).toBe('One\n\nTwo');
  });

  it('writes bold that ends in a space before a line break so it stays bold', () => {
    const editor = editorWith();
    const bold = [{ type: 'bold' }];
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Three ', marks: bold },
            { type: 'hardBreak', marks: bold },
            { type: 'text', text: 'two', marks: bold },
          ],
        },
      ],
    });

    expect(writeMarkdown(editor)).toBe('**Three**  \n**two**');
  });

  it.each([
    ['a heading', '## Steps to follow', 'Steps'],
    ['a table’s header cell', '| Name | Role |\n| --- | --- |\n| Sam | Support |', 'Name'],
    ['a table’s cell', '| Name | Role |\n| --- | --- |\n| Sam | Support |', 'Support'],
  ])('makes no line break in %s, where the server can’t show one', (_what, markdown, word) => {
    const editor = editorWith(markdown);
    putCursorIn(editor, word);
    const before = writeMarkdown(editor);

    expect(press(editor, 'Enter', { shiftKey: true })).toBe(true);
    expect(press(editor, 'Enter', { ctrlKey: true })).toBe(true);
    expect(shownBreaks(editor)).toBe(0);
    expect(writeMarkdown(editor)).toBe(before);
  });

  it('starts no new paragraph in a table’s cell with Enter', () => {
    const editor = editorWith('| Name | Role |\n| --- | --- |\n| Sam | Support |');
    putCursorIn(editor, 'Support');
    const before = writeMarkdown(editor);

    expect(press(editor, 'Enter')).toBe(true);
    expect(editor.view.dom.querySelectorAll('td p')).toHaveLength(2);
    expect(writeMarkdown(editor)).toBe(before);
  });

  it('still makes line breaks and paragraphs outside headings and cells', () => {
    const editor = editorWith('One');
    editor.commands.focus('end');

    press(editor, 'Enter', { shiftKey: true });
    insertAsTyped(editor, 'Two');
    press(editor, 'Enter');
    insertAsTyped(editor, 'Three');

    expect(writeMarkdown(editor)).toBe('One  \nTwo\n\nThree');
  });

  /**
   * An editor with a list at "@" that takes the keys it's given.
   *
   * @param markdown - The editor's text.
   * @param takes - Whether the list takes a key.
   * @returns The editor, and the list's key handler.
   */
  const editorWithList = (markdown: string, takes: (key: string) => boolean) => {
    const keyDown = vi.fn((event: Pick<KeyboardEvent, 'key'>) => takes(event.key));
    const list: MentionList = {
      subscribe: vi.fn(() => vi.fn()),
      getSnapshot: vi.fn(() => null),
      setLoader: vi.fn(),
      show: vi.fn(),
      hide: vi.fn(),
      dismiss: vi.fn(),
      keyDown,
      activate: vi.fn(),
      choose: vi.fn(),
    };
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions(
        { image: vi.fn(() => 'Image'), task: vi.fn(() => 'Task'), code: 'Code' },
        list,
      ),
    });
    editors.push(editor);
    readMarkdown(editor, markdown);
    return { editor, keyDown };
  };

  /**
   * Puts the cursor right after a word of an editor's text.
   *
   * @param editor - The editor.
   * @param word - A word in its text.
   */
  const putCursorAfter = (editor: Editor, word: string) => {
    putCursorIn(editor, word);
    editor.commands.setTextSelection(editor.state.selection.from + word.length - 1);
  };

  /**
   * The text of the block the cursor is in, and how far into it the cursor is.
   *
   * @param editor - The editor.
   * @returns The block's text and the cursor's place in it.
   */
  const cursorIn = (editor: Editor) => {
    const { $head } = editor.state.selection;
    return { text: $head.parent.textContent, offset: $head.parentOffset };
  };

  it('lets the list at "@" pick with Enter in a table’s cell, and takes Enter when it doesn’t', () => {
    const { editor, keyDown } = editorWithList(
      '| Name |\n| --- |\n| Ask  |',
      (key) => key === 'Enter',
    );
    putCursorAfter(editor, 'Ask');
    insertAsTyped(editor, ' @Sa');

    expect(editor.isActive('tableCell')).toBe(true);
    expect(press(editor, 'Enter')).toBe(true);
    expect(keyDown).toHaveBeenCalledWith(expect.objectContaining({ key: 'Enter' }));

    const other = editorWithList('| Name |\n| --- |\n| Ask  |', () => false).editor;
    putCursorAfter(other, 'Ask');
    insertAsTyped(other, ' @zz');
    const before = writeMarkdown(other);

    expect(press(other, 'Enter')).toBe(true);
    expect(writeMarkdown(other)).toBe(before);
    expect(cursorIn(other)).toEqual({ text: 'Ask @zz', offset: 7 });
  });

  it('lets the list at "@" have Shift+Enter in a heading, as in a paragraph', () => {
    const { editor, keyDown } = editorWithList('## Ask', () => true);
    putCursorAfter(editor, 'Ask');
    insertAsTyped(editor, ' @Sa');

    expect(press(editor, 'Enter', { shiftKey: true })).toBe(true);
    expect(keyDown).toHaveBeenCalledWith(expect.objectContaining({ key: 'Enter' }));
  });

  it.each(['- item', '+ item', '1. Open', '> 5 min', '# Title', '[ ] task', '```js code', '---'])(
    'keeps a block’s shortcut typed in a table’s cell as text: %s',
    (typed) => {
      const editor = editorWith('| Step | Wait |\n| --- | --- |\n| x | y |');
      putCursorAfter(editor, 'x');
      editor.commands.deleteRange({
        from: editor.state.selection.from - 1,
        to: editor.state.selection.from,
      });

      typeIn(editor, typed);

      expect(cursorIn(editor)).toEqual({ text: typed, offset: typed.length });
      expect(
        editor.view.dom.querySelector('td ul, td ol, td blockquote, td h1, td h2, td pre, td hr'),
      ).toBeNull();
      expect(editor.view.dom.querySelectorAll('td')[1]).toHaveTextContent('y');
    },
  );

  it('keeps a block’s shortcut put in by a keyboard that composes as text in a table’s cell', async () => {
    const editor = editorWith('| Step | Wait |\n| --- | --- |\n| x | y |');
    putCursorAfter(editor, 'x');
    editor.commands.deleteRange({
      from: editor.state.selection.from - 1,
      to: editor.state.selection.from,
    });
    insertAsTyped(editor, '- ');

    editor.view.dom.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    // Tiptap's shortcuts look at what was composed once the composition's end is handled.
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

    expect(cursorIn(editor)).toEqual({ text: '- ', offset: 2 });
    expect(editor.view.dom.querySelector('td ul')).toBeNull();
  });

  it('still makes a list from its shortcut outside a table', () => {
    const editor = editorWith('');
    editor.commands.focus('start');

    typeIn(editor, '- item');

    expect(writeMarkdown(editor)).toBe('- item');
  });

  it('keeps the cursor after what’s pasted into a table’s cell', () => {
    const editor = editorWith('| Name | Role |\n| --- | --- |\n| Sam | Support |\n| Kim | Admin |');
    putCursorAfter(editor, 'Sup');

    pasteIn(editor, { 'text/html': '<p>a</p><p>b</p>', 'text/plain': 'a\n\nb' });

    expect(cursorIn(editor)).toEqual({ text: 'Supa bport', offset: 6 });
  });

  it('keeps the cursor after what’s pasted into a cell when the paste is redone', () => {
    const editor = editorWith('| Name | Role |\n| --- | --- |\n| Sam | Support |\n| Kim | Admin |');
    putCursorAfter(editor, 'Sup');
    pasteIn(editor, { 'text/html': '<p>a</p><p>b</p>', 'text/plain': 'a\n\nb' });

    editor.commands.undo();
    editor.commands.redo();

    // In its cell, at the pasted words: the undo history puts the cursor back on the space that
    // joined them or just after it.
    const { text, offset } = cursorIn(editor);
    expect(text).toBe('Supa bport');
    expect([5, 6]).toContain(offset);
  });

  it.each([
    ['a table’s cell', '| Name | Role |\n| --- | --- |\n| Sam | Support |', 'Sup', 'Supa bport'],
    ['a heading', '## One Two', 'One', 'Onea b Two'],
  ])('puts code with a line in it pasted into %s on one line', (_what, markdown, word, line) => {
    const editor = editorWith(markdown);
    putCursorAfter(editor, word);

    pasteIn(editor, { 'text/html': '<pre><code>a\nb</code></pre>', 'text/plain': 'a\nb' });

    expect(cursorIn(editor).text).toBe(line);
    expect(writeMarkdown(editor)).not.toMatch(/<br>|a\nb/);
  });

  it('keeps the cursor after what’s pasted into a heading', () => {
    const editor = editorWith('## One Two');
    putCursorAfter(editor, 'One');

    pasteIn(editor, { 'text/html': 'x<br>y', 'text/plain': 'x\ny' });

    expect(cursorIn(editor)).toEqual({ text: 'Onex y Two', offset: 6 });
  });

  it('keeps the cursor where it was when a paragraph with line breaks becomes a heading', () => {
    const editor = editorWith('One  \nTwo  \nThree');
    putCursorIn(editor, 'Two');

    editor.commands.toggleHeading({ level: 2 });

    expect(cursorIn(editor)).toEqual({ text: 'One Two Three', offset: 5 });
    expect(writeMarkdown(editor)).toBe('## One Two Three');
  });

  it.each([
    [
      'a cell with two paragraphs',
      '<table><tr><th>Steps</th></tr><tr><td><p>Open it</p><p>Close it</p></td></tr></table>',
      'Open it Close it',
    ],
    [
      'a cell with a line break',
      '<table><tr><th>Steps</th></tr><tr><td>Open it<br>Close it</td></tr></table>',
      'Open it Close it',
    ],
    [
      'a cell with a list',
      '<table><tr><th>Steps</th></tr><tr><td><ul><li>Open it</li><li>Close it</li></ul></td></tr></table>',
      'Open it Close it',
    ],
  ])('puts %s pasted with its formatting on one line', (_what, html, line) => {
    const editor = editorWith('');
    editor.commands.focus('end');

    pasteIn(editor, { 'text/html': html, 'text/plain': 'Steps' });

    const cell = editor.view.dom.querySelector('td');
    expect(cell?.querySelectorAll('p')).toHaveLength(1);
    expect(cell?.querySelector('br, ul')).toBeNull();
    expect(cell).toHaveTextContent(line);
    expect(writeMarkdown(editor)).toContain(`| ${line} |`);
    expect(writeMarkdown(editor)).not.toContain('<br>');
  });

  it('puts a block of code pasted into a cell on one line, as code', () => {
    const editor = editorWith('');
    editor.commands.focus('end');

    pasteIn(editor, {
      'text/html':
        '<table><tr><th>Run</th></tr><tr><td><pre><code>pnpm\ntest</code></pre></td></tr></table>',
      'text/plain': 'Run',
    });

    expect(editor.view.dom.querySelector('td code')).toHaveTextContent('pnpm test');
    expect(writeMarkdown(editor)).toContain('| `pnpm test` |');
  });

  it('puts a heading pasted with a line break on one line', () => {
    const editor = editorWith('');
    editor.commands.focus('end');

    pasteIn(editor, { 'text/html': '<h2>Steps<br>to follow</h2>', 'text/plain': 'Steps' });

    expect(editor.view.dom.querySelector('h2')).toHaveTextContent('Steps to follow');
    expect(shownBreaks(editor)).toBe(0);
    expect(writeMarkdown(editor)).toBe('## Steps to follow');
  });

  it('writes a heading and a cell on one line whatever the editor holds', () => {
    const editor = editorWith();
    // Set without a step, so nothing has put them on one line.
    editor.view.updateState(
      editor.state.reconfigure({ plugins: [] }).apply(
        editor.state.tr.replaceWith(
          0,
          editor.state.doc.content.size,
          editor.schema.nodeFromJSON({
            type: 'heading',
            attrs: { level: 2 },
            content: [
              { type: 'text', text: 'One' },
              { type: 'hardBreak' },
              { type: 'text', text: 'Two' },
            ],
          }),
        ),
      ),
    );

    expect(writeMarkdown(editor)).toBe('## One Two');
  });
});

describe('blank lines and the spaces a paragraph starts with', () => {
  /**
   * An editor that holds a document built as the editor's JSON, as the
   * editor's own commands and pastes build it.
   *
   * @param content - The document's blocks.
   * @returns The editor.
   */
  const editorHolding = (content: JSONContent[]) => {
    const editor = editorWith();
    editor.commands.setContent({ type: 'doc', content });
    return editor;
  };

  /**
   * A paragraph.
   *
   * @param content - Its words and line breaks, or nothing for an empty one.
   * @returns It, as the editor's JSON.
   */
  const paragraph = (...content: JSONContent[]): JSONContent =>
    content.length === 0 ? { type: 'paragraph' } : { type: 'paragraph', content };

  /**
   * A text.
   *
   * @param text - Its words.
   * @returns It, as the editor's JSON.
   */
  const words = (text: string): JSONContent => ({ type: 'text', text });

  /** A line break. */
  const BREAK: JSONContent = { type: 'hardBreak' };

  it.each(BLANK_LINE_CASES)(
    'writes %s so readers see what the editor shows, over two saves',
    (_what, markdown, written, shown) => {
      const editor = editorWith(markdown);

      expect(shownShape(editor.view.dom)).toBe(shown);
      expect(writeMarkdown(editor)).toBe(written);
      expect(shownShape(editorWith(written).view.dom)).toBe(shown);
      expect(roundTrip(written)).toBe(written);
    },
  );

  it('writes an empty paragraph made with Enter as a blank line', () => {
    const editor = editorWith('One');
    editor.commands.focus('end');

    ['Enter', 'Enter'].forEach((key) => {
      editor.view.dom.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    });
    insertAsTyped(editor, 'Two');

    expect(writeMarkdown(editor)).toBe('One\n\n&nbsp;\n\nTwo');
  });

  it.each([
    ['spaces', [words('  \t ')], '&nbsp;'],
    ['a no-break space', [words('\u00a0')], '&nbsp;'],
    ['spaces in bold', [{ type: 'text', text: '  ', marks: [{ type: 'bold' }] }], '&nbsp;'],
    ['a line break', [BREAK], '&nbsp;  \n&nbsp;'],
    [
      'line breaks and spaces',
      [words(' '), BREAK, words('\u00a0 '), BREAK],
      '&nbsp;  \n&nbsp;  \n&nbsp;',
    ],
  ])(
    'writes a paragraph of only %s as its blank lines, read back the same',
    (_what, content, blank) => {
      const editor = editorHolding([
        paragraph(words('One')),
        paragraph(...content),
        paragraph(words('Two')),
      ]);
      const written = writeMarkdown(editor);

      expect(written).toBe(`One\n\n${blank}\n\nTwo`);
      expect(roundTrip(written)).toBe(written);
      const read = editorWith(written).getJSON().content?.[1];
      expect(read?.content ?? []).toEqual(content.filter((node) => node.type === 'hardBreak'));
    },
  );

  it('leaves out the blank paragraphs at the start and the end of a text, the one after a table too', () => {
    const editor = editorHolding([
      paragraph(),
      paragraph(BREAK),
      paragraph(words('One')),
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [{ type: 'tableHeader', content: [paragraph(words('Two'))] }],
          },
        ],
      },
      paragraph(),
      paragraph(words(' ')),
    ]);

    // Tiptap writes a blank line of its own above a table.
    expect(writeMarkdown(editor)).toBe('One\n\n\n| Two |\n| --- |');
  });

  it('writes a text of only blank paragraphs as nothing', () => {
    expect(writeMarkdown(editorHolding([paragraph(), paragraph(BREAK), paragraph()]))).toBe('');
  });

  it('reads a text without the blank paragraphs at its start and end, which saving leaves out', () => {
    const editor = editorWith('&nbsp;\n\n&nbsp;  \n&nbsp;\n\nOne\n\n&nbsp;');

    expect(editor.getJSON().content).toEqual([paragraph(words('One'))]);
  });

  it('reads a text of only blank paragraphs as an empty editor', () => {
    const editor = editorWith('&nbsp;\n\n&nbsp;');

    expect(editor.isEmpty).toBe(true);
  });

  it('writes an empty paragraph in a table’s cell as nothing, as the cell is one line', () => {
    const editor = editorHolding([
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableHeader', content: [paragraph(words('One'))] },
              { type: 'tableHeader', content: [paragraph()] },
            ],
          },
        ],
      },
    ]);

    expect(writeMarkdown(editor)).toBe('| One |     |\n| --- | --- |');
  });

  it.each([
    ['spaces at its start and a run', '   One  two', '&#x20;  One  two'],
    ['a no-break space at its start and its end', '\u00a0One\u00a0', '&#xa0;One&#xa0;'],
    ['a no-break space of another kind at its start', '\u3000One', '&#x3000;One'],
    ['a tab at its start', '\tOne', '&#x9;One'],
  ])('keeps %s in a table’s cell, which readers see too, over two saves', (_what, text, cell) => {
    const editor = editorHolding([
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [{ type: 'tableHeader', content: [paragraph(words(text))] }],
          },
        ],
      },
    ]);
    const written = writeMarkdown(editor);

    expect(written).toBe(`| ${cell} |\n| ${'-'.repeat(cell.length)} |`);
    expect(roundTrip(written)).toBe(written);
    expect(editorWith(written).view.dom.querySelector('th')?.textContent).toBe(text);
    const { container, unmount } = render(
      createElement(MarkdownText, { text: written, id: 'text', fallback: null }),
    );
    expect(shownShape(container)).toBe(shownShape(editor.view.dom));
    unmount();
  });

  it.each([
    ['at a header cell’s ends', '| \u00a0One\u00a0 | b |\n| - | - |', 'th', '\u00a0One\u00a0'],
    ['of another kind at a cell’s start', '| a |\n| - |\n| \u3000One |', 'td', '\u3000One'],
    ['in a cell of only one', '| a | b |\n| - | - |\n| \u00a0 | c |', 'td', '\u00a0'],
    ['in a row of only one, under the table', '| a |\n| - |\n\u00a0', 'td', '\u00a0'],
  ])(
    'reads a stored no-break space %s as the server shows it',
    (_what, markdown, tagName, text) => {
      const editor = editorWith(markdown);
      const { container, unmount } = render(
        createElement(MarkdownText, { text: markdown, id: 'text', fallback: null }),
      );

      // marked trims a cell as JavaScript trims, a no-break space too, where the server keeps it.
      expect(container.querySelector(tagName)?.textContent).toBe(text);
      expect(editor.view.dom.querySelector(tagName)?.textContent).toBe(text);
      expect(editor.view.dom.querySelectorAll('tr')).toHaveLength(
        container.querySelectorAll('tr').length,
      );
      unmount();
      expect(roundTrip(writeMarkdown(editor))).toBe(writeMarkdown(editor));
    },
  );

  it('writes a tab in a table’s cell as a reference, which a table in a list item keeps too', () => {
    const editor = editorHolding([
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              paragraph(words('One')),
              {
                type: 'table',
                content: [
                  {
                    type: 'tableRow',
                    content: [{ type: 'tableHeader', content: [paragraph(words('a\tb'))] }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ]);
    const written = writeMarkdown(editor);

    expect(written).toContain('| a&#x9;b |');
    expect(roundTrip(written)).toBe(written);
  });

  it('pastes text with blank lines between its paragraphs without empty paragraphs, as readers see it', () => {
    const editor = editorWith();

    paste(editor, { 'text/plain': 'One\n\n\n\nTwo' });

    expect(editor.getJSON().content).toEqual([paragraph(words('One')), paragraph(words('Two'))]);
  });

  it.each([
    ['a space', ' Two', '&#x20;Two'],
    ['three spaces', '   Two', '&#x20;  Two'],
    ['four spaces, which aren’t code', '    Two', '&#x20;   Two'],
    ['a tab', '\tTwo', '&#x9;Two'],
  ])('keeps %s at a paragraph’s start, over two saves', (_what, text, written) => {
    const editor = editorHolding([paragraph(words('One')), paragraph(words(text))]);

    expect(writeMarkdown(editor)).toBe(`One\n\n${written}`);
    expect(roundTrip(`One\n\n${written}`)).toBe(`One\n\n${written}`);
    expect(editorWith(`One\n\n${written}`).getJSON().content?.[1]).toEqual(paragraph(words(text)));
  });

  it('writes the spaces at the start of a line after a line break with a reference, which reads back the same', () => {
    const editor = editorHolding([paragraph(words('One'), BREAK, words('  Two'))]);

    expect(writeMarkdown(editor)).toBe('One  \n&#x20; Two');
    expect(editorWith('One  \n&#x20; Two').getJSON().content).toEqual([
      paragraph(words('One'), BREAK, words('  Two')),
    ]);
  });

  it('keeps a paragraph that starts with spaces after a nested list out of the list', () => {
    const editor = editorHolding([
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              paragraph(words('One')),
              {
                type: 'bulletList',
                content: [{ type: 'listItem', content: [paragraph(words('Two'))] }],
              },
            ],
          },
        ],
      },
      paragraph(words('  Three')),
    ]);
    const written = writeMarkdown(editor);

    expect(written).toBe('- One\n  - Two\n\n&#x20; Three');
    expect(editorWith(written).getJSON().content?.[1]).toEqual(paragraph(words('  Three')));
  });

  it('keeps the spaces at the start of a list item’s later paragraph and lines', () => {
    const editor = editorHolding([
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [paragraph(words('One'), BREAK, words(' Two')), paragraph(words('  Three'))],
          },
        ],
      },
    ]);
    const written = writeMarkdown(editor);

    expect(written).toBe('- One  \n  &#x20;Two\n\n  &#x20; Three');
    expect(roundTrip(written)).toBe(written);
  });

  it.each([
    ['a quote that ends in blank lines', '> One\n>\n>', '> One'],
    ['a quote that starts with blank lines', '>\n>\n> One', '> One'],
    ['blank lines between a quote’s paragraphs', '> One\n>\n>\n>\n> Two', '> One\n>\n> Two'],
    ['blank lines between list items', '- One\n\n\n- Two', '- One\n- Two'],
    ['blank lines in a list item', '- One\n\n\n\n  Two', '- One\n\n  Two'],
  ])('reads %s, which readers never see, without a blank paragraph', (_what, markdown, written) => {
    const editor = editorWith(markdown);

    expect(writeMarkdown(editor)).toBe(written);
    expect(JSON.stringify(editor.getJSON())).not.toContain('{"type":"paragraph","content":[]}');
  });

  it.each([
    ['alone', '>', ''],
    ['after a paragraph', 'One\n\n>\n>', 'One'],
    ['after a blank paragraph', 'One\n\n&nbsp;\n\n> ', 'One'],
  ])(
    'reads a quote of nothing %s, which the server shows nothing of, as nothing',
    (_what, markdown, written) => {
      expect(roundTrip(markdown)).toBe(written);
    },
  );

  it.each([
    ['a line of a no-break space at a paragraph’s end', 'One\n\u00a0', 'One  \n&#xa0;'],
    ['a line of only spaces at a paragraph’s end', 'One\u00a0\n   ', 'One&#xa0;'],
  ])('reads %s as the server does, over two saves', (_what, markdown, written) => {
    expect(roundTrip(markdown)).toBe(written);
    expect(roundTrip(written)).toBe(written);
  });

  it('pastes a quote with blank lines in it without blank paragraphs', () => {
    const editor = editorWith();

    paste(editor, { 'text/plain': '> One\n>\n>\n>\n> Two' });

    expect(writeMarkdown(editor)).toBe('> One\n>\n> Two');
  });

  it('writes a line of only a no-break space at the end of a list’s last item so it stays in it', () => {
    const editor = editorHolding([
      {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [paragraph(words('One'), BREAK, words('\u00a0'))] }],
      },
      paragraph(words('Two')),
    ]);
    const written = writeMarkdown(editor);

    expect(written).toBe('- One  \n  &#xa0;\n\nTwo');
    expect(editorWith(written).getJSON().content).toEqual(editor.getJSON().content);
    expect(roundTrip(written)).toBe(written);
  });

  it('reads a line of only a no-break space that a text has at the end of a list’s last item in it', () => {
    const editor = editorWith('- One  \n  \u00a0\n\nTwo');

    expect(editor.getJSON().content?.map((block) => block.type)).toEqual([
      'bulletList',
      'paragraph',
    ]);
    expect(writeMarkdown(editor)).toBe('- One  \n  &#xa0;\n\nTwo');
  });

  it('keeps a paragraph of a no-break space after a blank line under a list out of it', () => {
    const editor = editorWith('- One\n\n\u00a0\n\nTwo');

    expect(editor.getJSON().content?.[1]).toEqual({ type: 'paragraph' });
  });

  it('reads many lines of only a no-break space under a list’s last item in time with their length', () => {
    const text = `- One\n${'\u00a0\n'.repeat(60_000)}`;
    const editor = editorWith('');
    const started = performance.now();

    // Without showing it: jsdom takes far longer to draw the line breaks than reading them takes.
    const read = editor.markdown?.parse(text);

    // Far more than this takes, on a slow machine too; read again as the item's own lines, or
    // looking at each whether only such lines are left, they took longer.
    expect(performance.now() - started).toBeLessThan(2000);
    const itemWords = read?.content?.[0]?.content?.[0]?.content?.[0]?.content;
    expect(itemWords?.filter(({ type }) => type === 'hardBreak')).toHaveLength(60_000);
  });

  it.each([
    ['a loose list', '- a\n\n      code\n  \u00a0'],
    ['a tight list', '- One\n  ```\n  code\n  ```\n  \u00a0'],
    ['a list inside the item', '- One\n  - Two\n    ```\n    code\n    ```\n    \u00a0'],
    ['the item, under a list inside it', '- One\n  - Two\n    ```\n    code\n    ```\n  \u00a0'],
  ])(
    'keeps a line of only a no-break space after code at the end of %s where the server shows it, over saves',
    (_what, markdown) => {
      const written = roundTrip(markdown);

      /**
       * A text as the server renders it, a paragraph's tags and the line ends
       * around it aside: a list with blank lines between its items' blocks is
       * saved without them where it may be.
       *
       * @param text - The text.
       * @returns Its HTML.
       */
      const shown = (text: string) => {
        const { container, unmount } = render(
          createElement(MarkdownText, { text, id: 'text', fallback: null }),
        );
        const html = container.innerHTML.replace(/<\/?p(?: [^>]*)?>|\n/g, '');
        unmount();
        return html;
      };
      // marked trimmed it off the list's last item, and the editor dropped it: readers see a line.
      expect(shown(markdown)).toContain('&nbsp;</li>');
      expect(shown(written)).toBe(shown(markdown));
      expect(roundTrip(written)).toBe(written);
    },
  );

  it('keeps a line of only a no-break space indented as more of the code at the end of a list', () => {
    const editor = editorWith('- a\n\n      code\n      \u00a0');

    // Read after the list, it was code of its own.
    expect(codeIn(editor)).toEqual(['code\n\u00a0']);
    expect(codeIn(editorWith(writeMarkdown(editor)))).toEqual(['code\n\u00a0']);
  });

  it('keeps a line of only a no-break space after code in an item that another item follows, over saves', () => {
    const written = '- One\n  ```\n  code\n  ```\n  &nbsp;\n- Two';

    // Tiptap took it as the item's text, without reading references in it: one grew with each save.
    expect(roundTrip('- One\n  ```\n  code\n  ```\n  \u00a0\n- Two')).toBe(written);
    expect(roundTrip(written)).toBe(written);
  });

  it.each([
    ['at the end of code in an item', '-     code\u00a0', 'code\u00a0'],
    ['under code in an item', '-     code\n\u00a0', 'code'],
    ['under a fence that ends a list', '- One\n  ```\n  code\n  ```\n\u00a0', 'code'],
    [
      'of another kind under a fence that ends a list',
      '- One\n  ```\n  code\n  ```\n\u3000',
      'code',
    ],
  ])(
    'keeps a no-break space %s where the server shows it, as written, over saves',
    (_what, markdown, code) => {
      const editor = editorWith(markdown);
      const written = writeMarkdown(editor);

      // A reference in code shows as written, and grew with every save (`&amp;#xa0;`).
      expect(codeIn(editor)).toEqual([code]);
      expect(written.slice(0, written.lastIndexOf('```'))).not.toContain('&');
      expect(codeIn(editorWith(written))).toEqual([code]);
      expect(roundTrip(written)).toBe(written);
    },
  );

  it.each([
    ['a bullet item', 'bulletList', (text: string) => [paragraph(words(text))]],
    ['a numbered item', 'orderedList', (text: string) => [paragraph(words(text))]],
    [
      'a quote in an item',
      'bulletList',
      (text: string) => [
        paragraph(words('One')),
        { type: 'blockquote', content: [paragraph(words(text))] },
      ],
    ],
  ])(
    'writes a tab in %s as a reference, which reads back as the same tab',
    (_what, type, content) => {
      const editor = editorHolding([
        { type, content: [{ type: 'listItem', content: content('a\tb') }] },
      ]);
      const written = writeMarkdown(editor);

      // marked turns a tab in an item's lines into as many spaces as reach its own tab stop.
      expect(written).toContain('a&#x9;b');
      expect(editorWith(written).getJSON().content).toEqual(editor.getJSON().content);
      expect(roundTrip(written)).toBe(written);
    },
  );

  it.each([
    ['at a paragraph’s start', '   One', 'One'],
    ['on a paragraph’s later line', 'One\n   two', 'One  \ntwo'],
    ['after a line break', 'One  \n   two', 'One  \ntwo'],
    ['in a list item’s later paragraph', '- One\n\n     two', '- One\n\n  two'],
    ['in a quote', '>    One', '> One'],
    ['on a quote’s later line indented as code', '> One\n     two', '> One  \n> two'],
    ['on a list item’s later line indented as code', '- One\n        two', '- One  \n  two'],
  ])(
    'reads the spaces the server drops %s as it does, but keeps one written as a reference',
    (_what, markdown, written) => {
      expect(roundTrip(markdown)).toBe(written);
      expect(roundTrip(`&#x20;${markdown}`)).toMatch(/^&#x20;/);
    },
  );

  it('writes a paragraph of only code of spaces, which shows its box, as code', () => {
    const editor = editorHolding([
      paragraph(words('One')),
      paragraph({ type: 'text', text: '   ', marks: [{ type: 'code' }] }),
      paragraph(words('Two')),
    ]);

    expect(writeMarkdown(editor)).toBe('One\n\n`   `\n\nTwo');
  });

  it('writes a heading without the no-break spaces around its words, which the editor’s reader trims', () => {
    const editor = editorHolding([
      { type: 'heading', attrs: { level: 2 }, content: [words('\u00a0One \u00a0')] },
    ]);

    expect(writeMarkdown(editor)).toBe('## One');
  });

  it('puts many line breaks pasted into a heading, and many paragraphs into a cell, on one line in time', () => {
    const editor = editorWith();
    const started = performance.now();

    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: Array.from({ length: 8000 }, (_, index) =>
            index % 2 === 0 ? words('a') : BREAK,
          ),
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableHeader',
                  content: Array.from({ length: 8000 }, () => paragraph(words('b'))),
                },
              ],
            },
          ],
        },
      ],
    });

    // A step per line break or paragraph took seconds, each copying the block.
    expect(performance.now() - started).toBeLessThan(2000);
    expect(editor.view.dom.querySelectorAll('h2 br:not(.ProseMirror-trailingBreak)')).toHaveLength(
      0,
    );
    expect(editor.view.dom.querySelectorAll('th p')).toHaveLength(1);
  });

  it('reads long runs of spaces in time with their length', () => {
    const run = ' '.repeat(80_000);
    const started = performance.now();

    const editor = editorWith(`One${run}two`);

    // marked's rule for plain text with line breaks looked for a line's end at every space.
    expect(performance.now() - started).toBeLessThan(2000);
    expect(editor.getText()).toBe(`One${run}two`);
  });

  it('writes long runs of spaces in time with their length, in bold and in a cell too', () => {
    const run = ' \t'.repeat(40_000);
    const bold = [{ type: 'bold' }];
    const editor = editorHolding([
      paragraph(words(`One${run}two`)),
      paragraph({ type: 'text', text: `One${run}two`, marks: bold }, words('three')),
      { type: 'heading', attrs: { level: 2 }, content: [words(`One${run}two`)] },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [{ type: 'tableHeader', content: [paragraph(words(`One${run}two`))] }],
          },
        ],
      },
      { type: 'codeBlock', content: [words(`One${run}two`)] },
    ]);
    const started = performance.now();

    const written = writeMarkdown(editor);

    // Each of these took seconds while its regular expressions tried again from every space.
    expect(performance.now() - started).toBeLessThan(2000);
    expect(written).toContain(`**One${run}two**three`);
    // A cell's tabs are references, which marked keeps in a list item too.
    expect(written.includes(`| One${run.replace(/\t/g, '&#x9;')}two |`)).toBe(true);
  });
});

describe('lists', () => {
  it('reads words after a list inside an item as more of the item, its first words still its paragraph', () => {
    const markdown = '- One\n  - Two\n    ```\n    code\n    ```\n  Three';
    const editor = editorWith(markdown);
    const json: JSONContent = editor.getJSON();

    // marked read them for the top level, so Tiptap took "One" as bare text under an empty line.
    expect(json.content?.[0]?.content?.[0]?.content?.[0]).toEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: 'One' }],
    });
    expect(roundTrip(markdown)).toBe(markdown);
  });

  /**
   * The line breaks an editor shows in its list items, without the one
   * ProseMirror adds at a paragraph's end so its last line has a height.
   *
   * @param editor - The editor.
   * @returns How many there are.
   */
  const breaksInItems = (editor: Editor) =>
    editor.view.dom.querySelectorAll('li br:not(.ProseMirror-trailingBreak)').length;

  it.each([
    ['between words', '- a\tb', '- a&#x9;b'],
    ['between the words of a numbered item', '1. a\tb\n2. c', '1. a&#x9;b\n2. c'],
    ['between the words of an item in an item', '- a\n  - b\tc', '- a\n  - b&#x9;c'],
    ['on an item’s later line', '- a  \n  b\tc', '- a  \n  b&#x9;c'],
    ['in code', '- `a\tb`', '- `a\tb`'],
    [
      'in code in a table’s cell',
      '- One\n\n  | `a\tb` | c |\n  | - | - |',
      '- One\n  \n  | `a\tb` | c   |\n  | ----- | --- |',
    ],
  ])(
    'reads a tab %s in an item as written, as the server does, over saves',
    (_what, markdown, written) => {
      const editor = editorWith(markdown);

      // marked turns an item's tabs into spaces, which a save then wrote.
      expect(editor.state.doc.textContent).toContain('\t');
      expect(writeMarkdown(editor)).toBe(written);
      expect(roundTrip(written)).toBe(written);
    },
  );

  it('keeps the line break before a line of only a no-break space indented as code under an item’s words', () => {
    const editor = editorWith('- One\n        \u00a0\n- Two');

    // Read without a reference for it, the line showed no line break before it, as it does on the server.
    expect(
      editor.view.dom.querySelector('li')?.querySelectorAll('br:not(.ProseMirror-trailingBreak)'),
    ).toHaveLength(1);
    expect(roundTrip('- One\n        \u00a0\n- Two')).toBe('- One  \n  &#xa0;\n- Two');
  });

  it('reads an item with a tab in a loose list, each block a paragraph', () => {
    const editor = editorWith('- a\tb\n\n  **c**\n- d');
    const json: JSONContent = editor.getJSON();
    const [item] = json.content?.[0]?.content ?? [];

    expect(item?.content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'a\tb' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'c', marks: [{ type: 'bold' }] }] },
    ]);
  });

  it('gives a list it read as it was written, its lazy lines and no-break spaces too', () => {
    const markdown = '- a\u00a0\nb\n  - c\n d';

    // What marked's reader of lists is handed instead has the same length, so nothing else shows it.
    expect(
      editorWith()
        .markdown?.instance.lexer(markdown)
        .map(({ raw }) => raw),
    ).toEqual([markdown]);
  });

  it('reads lists inside lists with tabs in time with their length, each item once', () => {
    const markdown = Array.from({ length: 20 }, (_, level) => `${'  '.repeat(level)}- a\tb`).join(
      '\n',
    );
    const started = performance.now();

    const editor = editorWith(markdown);

    // Read again after marked read them, each list's items took twice as long as the list inside them.
    expect(performance.now() - started).toBeLessThan(2000);
    expect(editor.view.dom.querySelectorAll('li')).toHaveLength(20);
  });

  it.each(LIST_CASES)('keeps %s in its list', (_what, markdown, written, items, breaks) => {
    const editor = editorWith(markdown);

    expect(editor.view.dom.querySelectorAll('li')).toHaveLength(items);
    expect(breaksInItems(editor)).toBe(breaks);
    expect(writeMarkdown(editor)).toBe(written);
    expect(editorWith(written).view.dom.querySelectorAll('li')).toHaveLength(items);
  });

  it('writes a hash tag on an item’s later line inside the item, so it stays there', () => {
    const editor = editorWith();
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [
                    { type: 'text', text: 'One' },
                    { type: 'hardBreak' },
                    { type: 'text', text: '#tag' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const written = writeMarkdown(editor);

    expect(written).toBe('- One  \n  #tag');
    expect(roundTrip(written)).toBe(written);
  });

  it('writes a space at the start of an item as a reference, so the item keeps its paragraphs', () => {
    const editor = editorWith();
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: ' One' }] },
                { type: 'paragraph', content: [{ type: 'text', text: 'Two' }] },
              ],
            },
          ],
        },
      ],
    });
    const written = writeMarkdown(editor);

    expect(written).toBe('- &#x20;One\n\n  Two');
    expect(editorWith(written).view.dom.querySelectorAll('li p')).toHaveLength(2);
  });

  it.each([
    ['bullet lists', '- One\n\n* Two\n\n- Three', 3],
    ['numbered lists', '1. One\n\n1) Two', 2],
  ])('writes %s one after the other so the server reads them apart', (_what, markdown, lists) => {
    const editor = editorWith(markdown);

    expect(editor.view.dom.querySelectorAll('ul, ol')).toHaveLength(lists);
    expect(writeMarkdown(editor)).toBe(markdown);
  });

  it('writes a list right after another, with an empty paragraph between, with the blank line between', () => {
    /**
     * A numbered list of one item.
     *
     * @param text - The item's words.
     * @returns The list, as the editor's JSON.
     */
    const numbered = (text: string) => ({
      type: 'orderedList',
      content: [
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
      ],
    });
    const editor = editorWith();
    editor.commands.setContent({
      type: 'doc',
      content: [numbered('One'), { type: 'paragraph' }, numbered('Two')],
    });

    expect(writeMarkdown(editor)).toBe('1. One\n\n&nbsp;\n\n1. Two');
    expect(editorWith(writeMarkdown(editor)).view.dom.querySelectorAll('ol')).toHaveLength(2);
    expect(roundTrip(writeMarkdown(editor))).toBe(writeMarkdown(editor));
  });

  it.each([
    ['a numbered list', '- One\n  1. &nbsp;\n  2. Two'],
    ['a bullet list', '- One\n  - &nbsp;\n  - Two'],
  ])(
    'keeps %s whose first item is a no-break space in its item, over two saves',
    (_what, markdown) => {
      const once = roundTrip(markdown);
      const twice = roundTrip(once);

      // The empty item is written as a no-break space, as a character or a reference.
      expect(editorWith(once).view.dom.querySelectorAll('li li')).toHaveLength(2);
      expect(editorWith(twice).view.dom.querySelectorAll('li li')).toHaveLength(2);
    },
  );

  it('reads the words of an item that start on the line after its marker as words, with their formatting', () => {
    const editor = editorWith('1.\n   **Bold** &gt; \\# x');

    expect(editor.view.dom.querySelector('li strong')).toHaveTextContent('Bold');
    expect(editor.view.dom.querySelector('li')).toHaveTextContent('Bold > # x');
    expect(writeMarkdown(editor)).toBe('1. **Bold** &gt; # x');
    expect(roundTrip(writeMarkdown(editor))).toBe(writeMarkdown(editor));
  });

  it('writes a numbered list from 0 in an item apart from the words above it', () => {
    const editor = editorWith('- One\n\n  0. Two');

    expect(editor.view.dom.querySelectorAll('li li')).toHaveLength(1);
    expect(writeMarkdown(editor)).toBe('- One\n  \n  0. Two');
  });

  it('writes a numbered list that starts at a later number apart from the words above it', () => {
    const editor = editorWith('- One\n\n  99. Two\n  100. Three');

    expect(editor.view.dom.querySelectorAll('li li')).toHaveLength(2);
    expect(writeMarkdown(editor)).toBe('- One\n  \n  99. Two\n  100. Three');
  });

  it('writes a bullet list and a list of things to do that were two lists apart', () => {
    expect(roundTrip('- One\n\n* [ ] Two')).toBe('- One\n\n* [ ] Two');
    expect(roundTrip('+ [ ] One\n- Two')).toBe('- [ ] One\n\n* Two');
    // The second list mixes its kinds: one list, all with the second marker.
    expect(roundTrip('+ [ ] One\n- Two\n- [x] Three')).toBe('- [ ] One\n\n* Two\n* [x] Three');
  });

  it('reads no list from HTML as going on the one before it, so pasted lists are written apart', () => {
    const editor = editorWith('');
    editor.commands.setContent(
      '<ul><li><p>One</p></li></ul><ul data-type="taskList" joined="true"><li data-type="taskItem" data-checked="false"><p>Two</p></li></ul>',
    );

    expect(writeMarkdown(editor)).toBe('- One\n\n* [ ] Two');
  });

  it('keeps the code of an item that starts with it', () => {
    const editor = editorWith('1. \n   ```\n   pnpm test\n   ```');

    // The block of code's own view isn't drawn without a page: its words are in the document.
    expect(editor.state.doc.firstChild?.textContent).toBe('pnpm test');
    expect(writeMarkdown(editor)).toBe('1.\n   ```\n   pnpm test\n   ```');
    expect(roundTrip(writeMarkdown(editor))).toBe(writeMarkdown(editor));
  });

  it('reads a task’s box in a numbered list as its text, and writes it so', () => {
    const editor = editorWith('1. [ ] One\n2. [x] Two');

    expect(editor.view.dom.querySelectorAll('ol li')).toHaveLength(2);
    expect(editor.getText()).toContain('[ ] One');
    expect(editor.getText()).toContain('[x] Two');
    expect(writeMarkdown(editor)).toBe('1. \\[ \\] One\n2. \\[x\\] Two');
    expect(roundTrip(writeMarkdown(editor))).toBe(writeMarkdown(editor));
  });

  it.each(NOT_LIST_CASES)(
    'reads a line that starts with %s as text, as the server',
    (_what, markdown) => {
      const editor = editorWith(markdown);

      expect(editor.view.dom.querySelector('ol, ul')).toBeNull();
      expect(editor.getText()).toBe(markdown);
      expect(writeMarkdown(editor)).toBe(markdown);
    },
  );

  it('numbers a lettered list pasted from a document, as the server shows it', () => {
    const editor = editorWith('');
    editor.commands.focus('end');

    pasteIn(editor, {
      'text/html':
        '<ol type="a" style="list-style-type: lower-alpha"><li>One</li><li>Two</li></ol>',
      'text/plain': 'One\nTwo',
    });

    expect(editor.view.dom.querySelector('ol')?.getAttribute('type')).toBeNull();
    expect(writeMarkdown(editor)).toBe('1. One\n2. Two');
  });

  it('keeps the number a pasted list starts at within what the server reads', () => {
    const editor = editorWith('');
    editor.commands.focus('end');

    pasteIn(editor, {
      'text/html': '<ol start="1234567890"><li>One</li></ol>',
      'text/plain': 'One',
    });

    expect(writeMarkdown(editor)).toBe('999999999. One');
  });

  it('reads lines that start with letters pasted as plain text as text', () => {
    const editor = editorWith('');
    editor.commands.focus('end');

    pasteIn(editor, { 'text/plain': 'a. One\nb. Two' });

    expect(editor.view.dom.querySelector('ol, ul')).toBeNull();
    expect(editor.getText()).toBe('a. One\nb. Two');
  });

  it('keeps numbered lines pasted into a block of code as code', () => {
    const editor = editorWith('```\ncode\n```');
    putCursorIn(editor, 'code');

    pasteIn(editor, { 'text/plain': '1. One\n2. Two' });

    const code = editor.state.doc.firstChild;
    expect(editor.view.dom.querySelector('ol')).toBeNull();
    expect(code?.type.name).toBe('codeBlock');
    expect(code?.textContent).toContain('1. One\n2. Two');
  });

  it('makes a numbered list from its shortcut only with a number the server reads', () => {
    const numbered = editorWith('');
    numbered.commands.focus('start');
    typeIn(numbered, '12. One');

    expect(writeMarkdown(numbered)).toBe('12. One');
    expect(numbered.view.dom.querySelector('ol')).not.toBeNull();

    const tooLong = editorWith('');
    tooLong.commands.focus('start');
    typeIn(tooLong, '1234567890. One');

    expect(tooLong.view.dom.querySelector('ol')).toBeNull();
    expect(writeMarkdown(tooLong)).toBe('1234567890. One');
  });
});

describe('lists and quotations across nesting', () => {
  it.each(NESTED_LIST_CASES)(
    'reads and writes %s as the server shows it',
    (_what, markdown, written, shown) => {
      const editor = editorWith(markdown);

      expect(shownShape(editor.view.dom)).toBe(shown);
      expect(writeMarkdown(editor)).toBe(written);
      expect(shownShape(editorWith(written).view.dom)).toBe(shown);
      expect(roundTrip(written)).toBe(written);
    },
  );

  it('reads a list from 2 at the start of an item right under code as the item’s words, as the server', () => {
    const markdown = '    Call\n\n- 2. Close';
    const editor = editorWith(markdown);
    const { container, unmount } = render(
      createElement(MarkdownText, { text: markdown, id: 'text', fallback: null }),
    );

    // Code stays open across empty lines, so the list breaks into it, where it can't start from 2.
    expect(editor.view.dom.querySelector('li')).toHaveTextContent('2. Close');
    expect(editor.view.dom.querySelector('ol')).toBeNull();
    expect(container.querySelector('li')).toHaveTextContent('2. Close');
    expect(container.querySelector('ol')).toBeNull();
    unmount();
  });

  it.each([
    ['one line of code under a quotation', '> # Call\n    back\n> 3) Close', true],
    ['one line of code under a list', '10.  # Call\n    back\n> 3) Close', true],
    ['one line of code under a quotation in an item', '- > # Call\n      back\n  > 3) Close', true],
    ['two lines of code under a quotation', '> # Call\n    back\n    later\n> 3) Close', false],
    [
      'one line of code after a list and an empty line',
      '100. # Call\n\n    back\n> 3) Close',
      true,
    ],
    ['one line of code after an empty item with a tab', '   -\t\n\tback\n> 3) Close', true],
    ['code after a quotation and an empty line', '> # Call\n\n    back\n> 3) Close', false],
    ['a list that ends in a no-break space on a line', '- - \n       \u00a0\n> 3) Close', true],
  ])('reads a list from 3 in a quotation right under %s as the server', (_what, markdown, list) => {
    const editor = editorWith(markdown);
    const { container, unmount } = render(
      createElement(MarkdownText, { text: markdown, id: 'text', fallback: null }),
    );

    // Code ends with a line the container above could have gone on in, leaving nothing open; a second line stays open.
    expect(editor.view.dom.querySelector('blockquote ol')?.getAttribute('start')).toBe(
      list ? '3' : undefined,
    );
    expect(container.querySelector('blockquote ol')?.getAttribute('start')).toBe(
      list ? '3' : undefined,
    );
    unmount();
  });

  it.each([
    ['an item’s words', '- Call\n  > - &nbsp;\n  >   # Close'],
    ['a task’s words', '- [ ] Call\n  > - &nbsp;\n  >   # Close'],
    ['an item’s words, in quotations', '- Call\n  > > - &nbsp;\n  > >   # Close'],
  ])(
    'writes an item without words in a quotation under %s so the server keeps it',
    (_what, markdown) => {
      const written = roundTrip(markdown);
      const { container, unmount } = render(
        createElement(MarkdownText, { text: written, id: 'text', fallback: null }),
      );

      // A marker alone right under words is more of them; after an empty line it starts the list.
      expect(written).toContain('\n  \n  >');
      expect(container.querySelector('blockquote li')?.textContent?.trim()).toBe('Close');
      expect(container.querySelector('blockquote p')).toBeNull();
      unmount();
    },
  );

  it.each([
    ['indented as code', '    - [ ] Call back', '- [ ] Call back'],
    ['written as code in an item', '-     [x] Call back', '[x] Call back'],
  ])('reads a task %s as code, as the server', (_what, markdown, code) => {
    const editor = editorWith(markdown);
    const codes: string[] = [];
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'codeBlock') {
        codes.push(node.textContent);
      }
      return true;
    });

    expect(editor.view.dom.querySelector('input[type="checkbox"]')).toBeNull();
    expect(codes).toEqual([code]);
    expect(roundTrip(writeMarkdown(editor))).toBe(writeMarkdown(editor));
  });

  it('reads a fence on a quotation’s last line, right under its words, as code', () => {
    const editor = editorWith('> Call\n    back\n> ```');

    expect(editor.getJSON().content[0]?.content?.map(({ type }) => type)).toEqual([
      'paragraph',
      'codeBlock',
    ]);
    expect(writeMarkdown(editor)).toBe('> Call  \n> back\n>\n> ```\n>\n> ```');
  });

  it.each([
    ['a rule', '- Call\n  ***\n  back'],
    ['a heading', '- Call\n  # Steps\n  back'],
    ['code', '- Call\n  ```\n  npm\n  ```\n  back'],
    ['code in a quotation', '- Call\n  > ```\n  > npm\n  > ```\n  back'],
    ['a rule in a task', '- [ ] Call\n  ***\n  back'],
    ['a rule in a nested item', '- Call\n  - Steps\n    ***\n    back\n  - Close'],
  ])('keeps a list with words right under %s tight', (_what, markdown) => {
    const { container, unmount } = render(
      createElement(MarkdownText, { text: markdown, id: 'text', fallback: null }),
    );

    // With a blank line between, every item's words are paragraphs of their own on the server.
    expect(container.querySelector('li > p')).toBeNull();
    expect(roundTrip(markdown)).toBe(markdown);
    unmount();
  });

  it('writes lists of things to do with an empty quotation between, which is read as nothing, apart', () => {
    const written = writeMarkdown(editorWith('- [ ] Call\n>\n- [ ] Close'));
    const { container, unmount } = render(
      createElement(MarkdownText, { text: written, id: 'text', fallback: null }),
    );

    expect(written).toBe('- [ ] Call\n\n* [ ] Close');
    expect(container.querySelectorAll('ul')).toHaveLength(2);
    unmount();
  });

  it('writes a list of things to do that mixes in bullet items as one list on the server', () => {
    const editor = editorWith('- [ ] Call\n- back\n- [x] Close');
    const written = writeMarkdown(editor);
    const { container, unmount } = render(
      createElement(MarkdownText, { text: written, id: 'text', fallback: null }),
    );

    // One under the other, so the server's list stays tight, as it was read.
    expect(written).toBe('- [ ] Call\n- back\n- [x] Close');
    expect(editor.view.dom.querySelectorAll('ul')).toHaveLength(3);
    expect(container.querySelectorAll('ul')).toHaveLength(1);
    expect(container.querySelectorAll('li')).toHaveLength(3);
    expect(container.querySelector('li p')).toBeNull();
    unmount();
  });

  it.each([
    ['equals signs', '> Call\nback\n> ===', 'h1'],
    ['dashes', '> Call\nback\n> ---', 'h2'],
    ['a dash', '> Call\nback\n> -', 'h2'],
  ])(
    'reads a quotation’s own line of %s after a line without > as the underline of its words, as the server',
    (_what, markdown, heading) => {
      const editor = editorWith(markdown);

      // The heading holds its words on one line in the editor, the server breaks them.
      expect(editor.view.dom.querySelector(`blockquote ${heading}`)).toHaveTextContent('Call back');
      expect(editor.view.dom.querySelector('blockquote ul, blockquote hr')).toBeNull();
    },
  );

  it.each([
    ['a list in a quotation in a quotation, with lazy lines', '> > - a\nb\n', 20_000],
    ['a list in a quotation, its own lines after lazy lines', '> - a\n', 10_000, 'b\n> c\n'],
    ['a quotation in a list in a quotation, with lazy lines', '> - > a\nb\n', 20_000],
    ['lists ended by a lazy line under a heading in a quotation', '- > # a\nb\n', 20_000],
    ['lazy lines under items’ lines indented as code', '- a\n      b\nc\n', 80_000],
    ['lazy lines under nested items’ lines indented as code', '- a\n  - b\n      c\nd\n', 80_000],
    [
      'a task with a rule and many lines of formatted words',
      '- [ ] a\n  ***\n',
      100_000,
      '  **b**\n',
    ],
    ['an item with rules between many lines of words', '- a\n', 100_000, '  ***\n  b\n'],
    ['lazy lines in a list nested 150 deep', nestedItems(150), 100_000, 'b\n'],
    [
      'lines in a list nested 150 deep, indented as far as its last item',
      nestedItems(150),
      100_000,
      `${' '.repeat(300)}b\n`,
    ],
  ])('reads and writes %s quickly', (_what, start, size, repeated?: string) => {
    const text =
      repeated === undefined
        ? start.repeat(Math.ceil(size / start.length))
        : `${start}${repeated.repeat(Math.ceil(size / repeated.length))}`;
    const editor = editorWith('');
    const markdown = defined(editor.markdown, "the editor's Markdown");
    const started = performance.now();

    // Without showing it: jsdom takes far longer to draw a list nested deep than reading it takes.
    const read = markdown.parse(text);
    writeMarkdown({
      markdown,
      extensionManager: editor.extensionManager,
      /**
       * The document as it was just read, in place of the one the editor shows.
       *
       * @returns The document.
       */
      getJSON: () => read,
    });

    // Far more than this takes; reading a quotation's content again for each of its lines took
    // tens of seconds for a few thousand characters, and looking for a heading's underline from
    // each line of an item's words, reading the rest again from each list a line indented as
    // code ended early, or reading every lazy line again (and every block open around a line) at
    // each depth of a list nested deep, took seconds.
    expect(performance.now() - started).toBeLessThan(2500);
  });

  it('saves a text in a list nested deep about as long as it was written', () => {
    const text = `${nestedItems(40)}${'Call back\n'.repeat(500)}`;
    const editor = editorWith(text);
    const written = writeMarkdown(editor);
    const { container, unmount } = render(
      createElement(MarkdownText, { text: written, id: 'text', fallback: null }),
    );

    // Its lines go on in the last item's words without forty indentations before each, which
    // made it thirty times as long, far past what a request's text may hold.
    expect(written.length).toBeLessThan(text.length * 1.3);
    expect(editor.view.dom.querySelectorAll('li li li br')).toHaveLength(500);
    expect(container.querySelectorAll('ul')).toHaveLength(40);
    expect(container.querySelectorAll('li li li br')).toHaveLength(500);
    unmount();
  });

  it.each([2, 6, 7, 20, 40])(
    'indents the later lines in a list nested %i deep by twelve columns at most',
    (depth) => {
      const lazy = `${nestedItems(depth)}${'back\n'.repeat(50)}`;
      const indented = `${nestedItems(depth)}${`${' '.repeat(2 * depth)}back\n`.repeat(50)}`;
      const written = writeMarkdown(editorWith(lazy));
      const indentations = written
        .split('\n')
        .filter((line) => line.trim() === 'back')
        .map((line) => line.search(/\S/));

      // However the text was written, and once it's saved again.
      expect(indentations).toEqual(Array.from({ length: 50 }, () => (depth > 6 ? 0 : 2 * depth)));
      expect(writeMarkdown(editorWith(indented))).toBe(written);
      expect(writeMarkdown(editorWith(written))).toBe(written);
    },
  );

  it('reads a long text of many short lists and paragraphs quickly', () => {
    const text = '- > # a\nb\n'.repeat(8000);
    const editor = editorWith('');
    const started = performance.now();

    editor.markdown?.parse(text);

    // Tiptap's reader of a table looked at the whole text left before each block, which took
    // several seconds here.
    expect(performance.now() - started).toBeLessThan(2500);
  });

  it('reads lazy lines under quotations nested many deep quickly', () => {
    const text = `${'> '.repeat(700)}a\n${'b\n'.repeat(4300)}`;
    const editor = editorWith('');
    const started = performance.now();

    editor.markdown?.parse(text);

    // Far more than this takes, on a slow machine too.
    expect(performance.now() - started).toBeLessThan(2500);
  });

  it('looks at each lazy line under quotations nested many deep once', () => {
    const lines = Array.from({ length: 300 }, (_, line) => `back ${line}`);
    const text = `${'> '.repeat(200)}Call\n${lines.join('\n')}`;
    const exec = vi.spyOn(RegExp.prototype, 'exec');

    try {
      editorWith(text);
      const asked = exec.mock.calls.filter(([src]) => src === 'back 150').length;

      // By a few rules for what it may start, not by each of them for every quotation (200 times).
      expect(asked).toBeGreaterThan(0);
      expect(asked).toBeLessThan(20);
    } finally {
      exec.mockRestore();
    }
  });

  it('writes lists of things to do the editor made one after the other with alternating markers', () => {
    /**
     * A list of one task.
     *
     * @param text - The task's words.
     * @returns The list, as the editor's JSON.
     */
    const tasks = (text: string) => ({
      type: 'taskList',
      content: [
        {
          type: 'taskItem',
          attrs: { checked: false },
          content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
        },
      ],
    });
    const editor = editorWith();
    editor.commands.setContent({
      type: 'doc',
      content: [tasks('One'), tasks('Two'), tasks('Three')],
    });
    const written = writeMarkdown(editor);

    expect(written).toBe('- [ ] One\n\n* [ ] Two\n\n- [ ] Three');
    expect(editorWith(written).view.dom.querySelectorAll('ul')).toHaveLength(3);
  });
});

describe('blocks of code', () => {
  it.each(CODE_BLOCK_CASES)(
    'keeps %s, as the server reads it',
    (_what, markdown, written, code) => {
      const editor = editorWith(markdown);

      expect(codeIn(editor)).toEqual([code]);
      expect(writeMarkdown(editor)).toBe(written);
      expect(roundTrip(written)).toBe(written);
    },
  );

  it('writes code holding a line of backticks with a longer fence, and reads it back whole', () => {
    const editor = editorWith();
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { language: 'md' },
          content: [{ type: 'text', text: 'a\n````\nb' }],
        },
      ],
    });

    expect(writeMarkdown(editor)).toBe('`````md\na\n````\nb\n`````');
    expect(codeIn(editorWith(writeMarkdown(editor)))).toEqual(['a\n````\nb']);
  });

  it.each(INFO_STRING_CASES)(
    'takes the language of a block whose info string has %s as the server does, and writes it all back',
    (_what, markdown, written, language) => {
      const editor = editorWith(markdown);
      let read: unknown;
      editor.state.doc.descendants((node) => {
        if (node.type.name === 'codeBlock') {
          read = node.attrs.language;
        }
        return true;
      });

      expect(read).toBe(language);
      expect(writeMarkdown(editor)).toBe(written);
      expect(roundTrip(written)).toBe(written);
    },
  );

  it('keeps what follows the language when the toolbar changes it, and drops it with the language', () => {
    const editor = editorWith('```js {1-3}\nconst a = 1;\n```');
    editor.commands.setTextSelection(1);

    format(editor, { type: 'codeLanguage', language: 'ts' });
    expect(writeMarkdown(editor)).toBe('```ts {1-3}\nconst a = 1;\n```');

    format(editor, { type: 'codeLanguage', language: 'js' });
    expect(writeMarkdown(editor)).toBe('```js {1-3}\nconst a = 1;\n```');

    format(editor, { type: 'codeLanguage', language: null });
    expect(writeMarkdown(editor)).toBe('```\nconst a = 1;\n```');

    format(editor, { type: 'codeLanguage', language: 'js' });
    expect(writeMarkdown(editor)).toBe('```js\nconst a = 1;\n```');
  });

  it('starts a block at a fence on a table’s last line, as the server does', () => {
    const editor = editorWith('| a |\n| - |\n| b |\n```');

    expect(codeIn(editor)).toEqual(['']);
    expect(editor.view.dom.querySelectorAll('tr')).toHaveLength(2);
    expect(codeIn(editorWith(writeMarkdown(editor)))).toEqual(['']);
  });

  /**
   * What the server shows of a text, as `shownShape` has it.
   *
   * @param markdown - The text.
   * @returns What it shows.
   */
  const serverShows = (markdown: string) => {
    const { container, unmount } = render(
      createElement(MarkdownText, { text: markdown, id: 'text', fallback: null }),
    );
    const shown = shownShape(container);
    unmount();
    return shown;
  };

  /**
   * What the server shows of a text: the code of its blocks of code, and the
   * rest as `shownShape` has it (the blocks' own looks left out, as the
   * editor's view of a block isn't drawn without a page).
   *
   * @param markdown - The text.
   * @returns Its code and what it shows besides.
   */
  const serverReads = (markdown: string) => {
    const { container, unmount } = render(
      createElement(MarkdownText, { text: markdown, id: 'text', fallback: null }),
    );
    const code = [...container.querySelectorAll('pre code')].map((element) =>
      (element.textContent ?? '').replace(/\n$/, ''),
    );
    container.querySelectorAll('figure').forEach((figure) => {
      figure.remove();
    });
    const shown = shownShape(container);
    unmount();
    return { code, shown };
  };

  /**
   * What the editor shows of a text, as {@link serverReads} has it.
   *
   * @param editor - The editor.
   * @returns Its code and what it shows besides.
   */
  const editorReads = (editor: Editor) => {
    const view = editor.view.dom.cloneNode(true);
    if (view instanceof Element) {
      view.querySelectorAll('pre').forEach((block) => {
        block.remove();
      });
    }
    return { code: codeIn(editor), shown: shownShape(view) };
  };

  it.each([
    ['a tab two columns after a quotation’s `>` as words', '> Run:\n>\n> \tpnpm test'],
    ['a line of backticks with a backtick after them as an item’s words', '- Run:\n```a`b'],
    ['a lazy line with a tab under a quotation as its words', '> a\n \t~~~'],
    ['quotations with no space after their `>`', '>>> \tx'],
    ['a quotation whose `>` stands at another column on a later line', '  > a\n> > \tcode'],
    ['a tab after a list item’s marker in a quotation', '>\t- \tx'],
    ['a quotation with a tab in a task', '- [ ] a\n\n  > \tcode'],
    ['a line break at the end of a block of code that isn’t closed', '```\na\n'],
    ['a blank line at the end of a quotation’s block of code', '> ```\n> a\n>'],
    ['a blank line at the end of a list item’s block of code', '- ```\n  a\n\n- b'],
    [
      'a blank line in a quotation at the end of a list item’s block of code',
      '- > ```\n  > a\n  >\n- b',
    ],
    [
      'a blank line at the end of a quotation’s block of code, with words under it in its item',
      '- > ```\n  > a\n  >\n\n  b\n- c',
    ],
    [
      'a blank line at the end of a quotation’s block of code, in a list with words after it',
      '- - > ```\n    > a\n    >\n\n  b\n- c',
    ],
    [
      'a blank line after a quotation’s block of code that ends a nested list',
      '- 1. > ~~~\n     > a\n     >\n\n- c',
    ],
    [
      'a blank line at the end of a quotation’s block of code that ends a nested item',
      '- - > ```\n    > a\n    >\n- c',
    ],
    ['a tab a fence’s indentation takes in part in a list item', '- a\n\n   ```\n  \tx\n   ```'],
    ['a tab a fence’s indentation takes in part in a quotation', '>  ```\n> \tx\n>  ```'],
    ['a tab two columns wide before a heading in a quotation', '> \t# h'],
    ['a tab two columns wide before a heading in a list item', '- a\n\n  \t# h'],
    ['a line that isn’t indented under a block of code in a list item', '- Run:\n    ```\nx'],
    ['a tab in a list item’s code that looks like a heading', '- a\n  ```\n  \t# x\n  ```'],
    [
      'a fence after a tab on a line indented less than a list item, as its words',
      '100. a\n\t```\nb',
    ],
    [
      'a fence after a tab on a line indented less than a nested item, as its words',
      '10. a\n      1. y\n    \t```',
    ],
    [
      'a rule on a quotation’s line without a `>` under a list item, as its words',
      '> 10. b\n    \t***',
    ],
    [
      'a heading on a quotation’s line without a `>` under a list item, as its words',
      '> - a\n \t   # h',
    ],
    [
      'a block of code in quotations whose `>` stand at other columns on a later line',
      '> > >   ```js\n  > > > \tRun:\n  > > > ```',
    ],
    [
      'a list item’s words in a quotation whose `>` stands at another column',
      '>  - Run:\n > \t\t\t1. y',
    ],
  ])('reads %s, as the server does', (_what, markdown) => {
    const editor = editorWith(markdown);

    expect(editorReads(editor)).toEqual(serverReads(markdown));
  });

  it.each([
    [
      'a line under a task in a list item, indented with a tab, as the task’s words',
      '- a\n\n  - [ ] c\n    \t- x',
    ],
    ['the words after a task with a line indented with a tab, whole', '- [ ] a\n\tb\n\ncdef'],
    ['a line indented less under a nested item whose words follow a tab', '>- -\ta\n  b'],
    ['a line indented less under a numbered item whose words follow a tab', '100.\ta\nb'],
    ['a line indented less under an item whose words follow four spaces', '-    a\nb'],
    ['a line indented less under a rule in an item after a tab, outside it', '   - \t***\nb'],
    ['an empty line at the end of a quotation’s block of code after a tab', '>\t~~~\n>\tx\n>'],
    [
      'a table’s lines under a quotation’s line without a `>`, as its words',
      '> q\n    | a |\n    | - |',
    ],
    ['a line with fewer cells under one with a `|`, as words', '| a | b | c\n| - | -'],
    ['a line of only a tab between two paragraphs, as a blank one', 'First\n\t\nSecond'],
    ['a line of only a tab under a table, as its end', '| a |\n| - |\n\t\nSecond'],
    ['words over a row of dashes with other cells, as one paragraph', 'x\n| a | b |\n| - |\ny'],
    ['words over a table', 'x\n| a |\n| - |\n| b |'],
    ...(
      [
        ['nested lists', '- a\n  - b\n    ', '    '],
        ['nested quotations', '> > ', '> > '],
        ['a list in a quotation', '> - ', '>   '],
        ['a quotation in a list', '- > ', '  > '],
        ['a task in a list', '- a\n  - [ ] b\n    ', '    '],
      ] as const
    ).flatMap(([where, first, later]) =>
      ['```', '~~~'].map((fence) => [
        `a fence after a tab of four columns in code of ${where} (${fence}), as code`,
        `${first}${fence}\n${later}\t${fence}\n${later}[l](https://adiutor.dev)\n${later}${fence}`,
      ]),
    ),
    ['a task’s marks after a word, as words', 'x- [ ] a'],
    [
      'lists in a quotation that start the same way, each with its words after it',
      '> - a\n>\n> b\n>\n> - a\n>\n> b',
    ],
    ['a quotation’s line without a `>` under a task in a list item', '> *\t- [ ]\ta\n  b'],
    [
      'a tab in a list item’s code in a quotation whose `>` stands at another column',
      '  > - ```\n>   \tx',
    ],
    [
      'code under a number other than 1 indented less than a bullet’s words, in a quotation whose `>` stands at another column',
      '  > - a\n> 2. b\n>\n>   \t\tc',
    ],
    [
      'code under a number other than 1 that goes on with a bullet’s words, in a quotation whose `>` stands at another column',
      '  > - a\n>   2. b\n>\n>     \t\tc',
    ],
  ])('reads %s, as the server does, and saves it so', (_what, markdown) => {
    const editor = editorWith(markdown);

    expect(editorReads(editor)).toEqual(serverReads(markdown));
    expect(serverReads(writeMarkdown(editor))).toEqual(serverReads(markdown));
  });

  it('writes what a quotation shows of a line of only a tab, and keeps it so', () => {
    expect(roundTrip('> a\n>\t')).toBe('> a');
    expect(roundTrip('> a')).toBe('> a');
  });

  it('never writes an info string from pasted HTML, which could end the fence', () => {
    const editor = editorWith();
    editor.commands.setContent('<pre info="x&#10;```&#10;# H"><code>a</code></pre>');
    const written = writeMarkdown(editor);

    expect(codeIn(editor)).toEqual(['a']);
    expect(written).toBe('```\na\n```');
    expect(serverReads(written)).toEqual({ code: ['a'], shown: '' });
  });

  it('reads only the language of a pasted block, not an info string its HTML names', () => {
    const editor = editorWith();
    editor.commands.setContent('<pre info="js {1-3}"><code class="language-js">a</code></pre>');

    expect(writeMarkdown(editor)).toBe('```js\na\n```');
  });

  it('never writes an info string that saving would break into lines, as a copied block may hold', () => {
    const editor = editorWith();
    ['\\u2028', '\\u2029', '\\n', '\\r'].forEach((lineEnd) => {
      const info = `js${lineEnd}~~~${lineEnd}[l](https://adiutor.dev)`;
      const context = `["codeBlock",{"language":"js","info":"${info}"}]`;
      editor.commands.setContent('');
      editor.view.pasteHTML(
        `<span data-pm-slice='0 0 ${context}'>code</span>`,
        new Event('paste') as ClipboardEvent,
      );

      expect(editor.getJSON().content?.[0]?.attrs?.info).toBe(JSON.parse(`"${info}"`));
      expect(writeMarkdown(editor)).toBe('```js\ncode\n```');
    });
  });

  it.each(['\u200b```', '`\u200b``', '\u0001```', 'a\u2028```'])(
    'writes a fence no line of the code ends once saving took its hidden characters out: %j',
    (line) => {
      const editor = editorWith();
      editor.commands.setContent({
        type: 'doc',
        content: [{ type: 'codeBlock', content: [{ type: 'text', text: `${line}\n# h` }] }],
      });

      expect(serverReads(cleanMultilineText(writeMarkdown(editor))).shown).toBe('');
    },
  );

  it('writes an info string that starts with a tilde after a space, so the fence keeps its length', () => {
    const markdown = '~~~ ~a`b\nx\n~~~\n\nAfter';
    const written = roundTrip(markdown);

    expect(written).toBe(markdown);
    expect(roundTrip(written)).toBe(markdown);
    expect(serverReads(written).code).toEqual(['x']);
  });

  it('reads a long run of spaces and tabs after a fence in no time', () => {
    const markdown = `\`\`\`x${' \t'.repeat(20_000)}y\ncode\n\`\`\``;
    const started = performance.now();
    const editor = editorWith(markdown);

    expect(performance.now() - started).toBeLessThan(2500);
    expect(codeIn(editor)).toEqual(['code']);
  });

  it.each([
    ['a bullet’s', '- a\n\n   \tx\nz'],
    ['a numbered item’s', '1. a\n\n   \tx\nz'],
    ['a nested item’s', '- a\n  1. b\n\n   \tx\nz'],
  ])(
    'takes a line after %s words indented with a tab as more of them, as the server does',
    (_what, markdown) => {
      const editor = editorWith(markdown);

      expect(codeIn(editor)).toEqual([]);
      expect(shownShape(editor.view.dom)).toBe(serverShows(markdown));
    },
  );

  it('ends a list item at a line under its code that isn’t indented, also with a tab in the code', () => {
    // From the item's column, three spaces and a tab are five columns: code " x".
    const editor = editorWith('1. a\n\n      \tx\ny');

    expect(codeIn(editor)).toEqual([' x']);
    expect(editor.getJSON().content?.at(-1)).toEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: 'y' }],
    });
  });
});

describe('reading long and deeply nested texts', () => {
  it('reads the next text as before after one nested too deep to read', () => {
    // Twice as deep as the reader's stack goes (it overflows at about a thousand): the time it
    // takes grows with the square of the depth, and four thousand took seconds on a busy machine.
    expect(() => editorWith(`- a\n- ${'>'.repeat(2000)} a\n- b`)).toThrow();

    const editor = editorWith('```\na\n');
    expect(editor.getJSON().content?.[0]?.content).toEqual([{ type: 'text', text: 'a' }]);
  });

  it('reads lists nested 200 deep', () => {
    expect(editorWith(`${'- '.repeat(200)}a`).view.dom.querySelectorAll('li')).toHaveLength(200);
  });

  it('reads quotations nested 700 deep', () => {
    expect(editorWith(`${'>'.repeat(700)} a`).view.dom.querySelectorAll('blockquote')).toHaveLength(
      700,
    );
  });

  it.each([
    ['many list items', '- a\n'.repeat(10_000)],
    ['a list item of many lines', `1. a\n${'    b\n'.repeat(6_400)}`],
    ['a list item of many lines indented with a tab', `1. a\n${'   \tb\n'.repeat(6_400)}`],
    ['a list item of many blocks of code', `- a\n${'  ```\n'.repeat(6_600)}`],
    ['a list item of many blocks of code indented with a tab', `- a\n${'  \t```\n'.repeat(5_700)}`],
    ['a quotation of many lists', '> - a\n>\n> b\n>\n'.repeat(2_500)],
    ['many paragraphs', 'a\n\n'.repeat(12_000)],
    ['a list item in a quotation with many lines without a `>`', `> - a\n${'b\n'.repeat(20_000)}`],
    [
      'a quotation of many empty list items with a line without a `>` after them',
      `${'>-\n'.repeat(15_000)}b`,
    ],
  ])('reads %s in no time', (_what, markdown) => {
    const started = performance.now();
    editorWith(markdown);

    expect(performance.now() - started).toBeLessThan(2500);
  });
});

describe('saving keeps what the editor shows', () => {
  it.each(SAVING_CASES)(
    'writes %s so readers get what it shows',
    (_what, markdown, written, shown) => {
      const editor = editorWith(markdown);

      expect(shownShape(editor.view.dom)).toBe(shown);
      expect(writeMarkdown(editor)).toBe(written);
      expect(shownShape(editorWith(written).view.dom)).toBe(shown);
      expect(roundTrip(written)).toBe(written);
    },
  );

  /**
   * An editor that holds a document built as the editor's JSON, as the
   * editor's own commands and pastes build it.
   *
   * @param content - The document's blocks.
   * @returns The editor.
   */
  const editorHolding = (content: JSONContent[]) => {
    const editor = editorWith();
    editor.commands.setContent({ type: 'doc', content });
    return editor;
  };

  /**
   * A paragraph.
   *
   * @param text - Its words, or nothing for an empty one.
   * @returns It, as the editor's JSON.
   */
  const paragraph = (text?: string): JSONContent =>
    text === undefined
      ? { type: 'paragraph' }
      : { type: 'paragraph', content: [{ type: 'text', text }] };

  /**
   * Words in code.
   *
   * @param text - The words.
   * @returns Them, as the editor's JSON.
   */
  const code = (text: string): JSONContent => ({ type: 'text', text, marks: [{ type: 'code' }] });

  it.each([
    ['Step #', '## Step \\#'],
    ['Step ##', '## Step #\\#'],
    ['#', '## \\#'],
    ['# #', '## # \\#'],
    ['C#', '## C#'],
    ['#tag', '## #tag'],
  ])('writes a heading typed as "%s" so it keeps its end', (text, written) => {
    const editor = editorHolding([
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] },
    ]);

    expect(writeMarkdown(editor)).toBe(written);
    expect(editorWith(written).view.dom.querySelector('h2')).toHaveTextContent(text);
  });

  it('writes a heading that ends in a # before more text with its end kept', () => {
    const editor = editorHolding([
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Step # ' }] },
      paragraph('Open the page.'),
    ]);

    expect(writeMarkdown(editor)).toBe('## Step \\#\n\nOpen the page.');
    expect(editorWith(writeMarkdown(editor)).view.dom.querySelector('h2')).toHaveTextContent(
      'Step #',
    );
  });

  it('writes a heading without the spaces around its words, which the server doesn’t show, over two saves', () => {
    const editor = editorHolding([
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: ' \t Steps  \t' }] },
      paragraph('Open the page.'),
    ]);

    expect(writeMarkdown(editor)).toBe('## Steps\n\nOpen the page.');
    expect(roundTrip('## Steps\n\nOpen the page.')).toBe('## Steps\n\nOpen the page.');
  });

  it('writes a heading without words as its marks, so the blank lines around it stay over saves', () => {
    const editor = editorHolding([
      paragraph('One'),
      { type: 'heading', attrs: { level: 3 } },
      paragraph('Two'),
    ]);

    // Tiptap wrote it as nothing, and the next save took the blank lines it left away.
    expect(writeMarkdown(editor)).toBe('One\n\n###\n\nTwo');
    expect(editorWith('One\n\n###\n\nTwo').view.dom.querySelector('h3')).toHaveTextContent('');
    expect(roundTrip('One\n\n###\n\nTwo')).toBe('One\n\n###\n\nTwo');
  });

  it.each([
    ['a quote', '> &nbsp;'],
    ['a task', '- [ ] &nbsp;'],
  ])('writes %s without words that’s all of a text, as the editor shows it', (_what, markdown) => {
    expect(roundTrip(markdown)).toBe(markdown);
  });

  it('keeps the heading’s look, and its words on one line', () => {
    const editor = editorWith('## Steps');
    putCursorIn(editor, 'Steps');

    expect(editor.view.dom.querySelector('h2')).toHaveClass('font-semibold');
    editor.commands.setHardBreak();
    expect(writeMarkdown(editor)).toBe('## S teps');
  });

  it('writes a task the editor made without words with a no-break space, and reads it back without words', () => {
    const editor = editorHolding([
      {
        type: 'taskList',
        content: [
          { type: 'taskItem', attrs: { checked: false }, content: [paragraph()] },
          { type: 'taskItem', attrs: { checked: true }, content: [paragraph('Call back')] },
        ],
      },
    ]);
    const written = writeMarkdown(editor);

    expect(written).toBe('- [ ] &nbsp;\n- [x] Call back');
    const read: JSONContent = editorWith(written).getJSON();
    expect(read.content?.[0]?.content?.[0]?.content).toEqual([{ type: 'paragraph' }]);
    expect(roundTrip(written)).toBe(written);
  });

  it('writes an item without words before a paragraph with a no-break space, so the paragraph stays in it', () => {
    const editor = editorHolding([
      {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [paragraph(), paragraph('Call back')] }],
      },
    ]);

    expect(writeMarkdown(editor)).toBe('- &nbsp;\n\n  Call back');
    expect(editorWith(writeMarkdown(editor)).view.dom.querySelectorAll('li p')).toHaveLength(2);
  });

  it.each([
    [
      'a list',
      { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('b')] }] },
      '-\n  - b',
    ],
    ['a quote', { type: 'blockquote', content: [paragraph('b')] }, '-\n  > b'],
    ['code', { type: 'codeBlock', content: [{ type: 'text', text: 'b' }] }, '-\n  ```\n  b\n  ```'],
    ['a rule', { type: 'horizontalRule' }, '-\n  ***'],
  ])(
    'writes an item without words that starts with %s with its marker alone',
    (_what, block, written) => {
      const editor = editorHolding([
        { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(), block] }] },
      ]);

      expect(writeMarkdown(editor)).toBe(written);
      expect(roundTrip(written)).toBe(written);
    },
  );

  /**
   * What the server shows of a text, as `shownShape` has it.
   *
   * @param markdown - The text.
   * @returns What it shows.
   */
  const serverShows = (markdown: string) => {
    const { container, unmount } = render(
      createElement(MarkdownText, { text: markdown, id: 'text', fallback: null }),
    );
    const shown = shownShape(container);
    unmount();
    return shown;
  };

  it.each([
    ['only a space', [{ type: 'text', text: ' ' }]],
    ['a no-break space typed alone', [{ type: 'text', text: '\u00a0' }]],
    ['two no-break spaces', [{ type: 'text', text: '\u00a0\u00a0' }]],
  ])(
    'writes an item whose first paragraph holds %s so the paragraph after it stays in it',
    (_what, words) => {
      const editor = editorHolding([
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [{ type: 'paragraph', content: words }, paragraph('b')] },
          ],
        },
      ]);
      const written = writeMarkdown(editor);

      expect(written).toBe('- &nbsp;\n\n  b');
      expect(serverShows(written)).toBe('<UL><LI>¶b</LI></UL>');
      expect(roundTrip(written)).toBe(written);
    },
  );

  it('writes an item whose first paragraph holds only a line break with its two blank lines', () => {
    const editor = editorHolding([
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'hardBreak' }] }, paragraph('b')],
          },
        ],
      },
    ]);
    const written = writeMarkdown(editor);

    expect(written).toBe('- &nbsp;  \n  &nbsp;\n\n  b');
    expect(serverShows(written)).toBe('<UL><LI>¶b</LI></UL>');
    expect(roundTrip(written)).toBe(written);
  });

  it.each([
    ['a no-break space typed alone', [{ type: 'text', text: '\u00a0' }], '- [x] &nbsp;'],
    ['only a line break', [{ type: 'hardBreak' }], '- [x] &nbsp;  \n  &nbsp;'],
  ])(
    'writes a task whose words are %s with a no-break space after its box',
    (_what, words, written) => {
      const editor = editorHolding([
        {
          type: 'taskList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: true },
              content: [{ type: 'paragraph', content: words }],
            },
            { type: 'taskItem', attrs: { checked: false }, content: [paragraph('b')] },
          ],
        },
      ]);

      expect(writeMarkdown(editor)).toBe(`${written}\n- [ ] b`);
      expect(serverShows(writeMarkdown(editor))).toBe('<UL><LI>☑</LI><LI>☐b</LI></UL>');
    },
  );

  it('writes a nested item whose first paragraph is a no-break space with a reference, as an empty one', () => {
    const editor = editorHolding([
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              paragraph('One'),
              {
                type: 'bulletList',
                content: [
                  { type: 'listItem', content: [paragraph('\u00a0')] },
                  { type: 'listItem', content: [paragraph('Two')] },
                ],
              },
            ],
          },
        ],
      },
    ]);

    expect(writeMarkdown(editor)).toBe('- One\n  - &nbsp;\n  - Two');
  });

  it('keeps a line break after a no-break space at the start of an item', () => {
    const editor = editorHolding([
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [
                  { type: 'text', text: '\u00a0' },
                  { type: 'hardBreak' },
                  { type: 'text', text: 'more' },
                ],
              },
            ],
          },
        ],
      },
    ]);
    const written = writeMarkdown(editor);

    expect(serverShows(written)).toBe(shownShape(editor.view.dom));
    expect(roundTrip(written)).toBe(written);
  });

  it.each([
    [
      'a bullet item',
      { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('a')] }] },
      '- a\n  ***',
    ],
    [
      'a numbered item',
      { type: 'orderedList', content: [{ type: 'listItem', content: [paragraph('a')] }] },
      '1. a\n   ***',
    ],
    [
      'a task',
      {
        type: 'taskList',
        content: [{ type: 'taskItem', attrs: { checked: false }, content: [paragraph('a')] }],
      },
      '- [ ] a\n  ***',
    ],
  ])('writes a rule under the words of %s so they stay words', (_what, list, written) => {
    const [item] = list.content;
    const editor = editorHolding([
      {
        ...list,
        content: [{ ...item, content: [...(item?.content ?? []), { type: 'horizontalRule' }] }],
      },
    ]);

    expect(writeMarkdown(editor)).toBe(written);
    expect(serverShows(written)).toBe(shownShape(editor.view.dom));
    expect(roundTrip(written)).toBe(written);
  });

  it('writes a rule in a nested item so the words above it stay words', () => {
    const editor = editorHolding([
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              paragraph('One'),
              {
                type: 'bulletList',
                content: [
                  { type: 'listItem', content: [paragraph('a'), { type: 'horizontalRule' }] },
                ],
              },
            ],
          },
        ],
      },
    ]);
    const written = writeMarkdown(editor);

    expect(written).toBe('- One\n  - a\n    ***');
    expect(serverShows(written)).toBe(shownShape(editor.view.dom));
  });

  it.each([
    [
      'among tasks',
      '- [ ] Call\n- [x] \n- [ ] back',
      '- [ ] Call\n- \\[x\\]\n- [ ] back',
      '<UL><LI>☐Call</LI><LI>[x]</LI><LI>☐back</LI></UL>',
    ],
    [
      'after a task and before a bullet item, all one list on the server',
      '- [ ] Call\n- [x] \n- back',
      '- [ ] Call\n- \\[x\\]\n- back',
      '<UL><LI>☐Call</LI><LI>[x]</LI><LI>back</LI></UL>',
    ],
    [
      'at the end of its line before a task',
      '- [x]\n- [ ] Call back',
      '- \\[x\\]\n- [ ] Call back',
      '<UL><LI>[x]</LI><LI>☐Call back</LI></UL>',
    ],
    [
      'at the end of its line between tasks',
      '- [ ] Call\n- [x]\n- [ ] back',
      '- [ ] Call\n- \\[x\\]\n- [ ] back',
      '<UL><LI>☐Call</LI><LI>[x]</LI><LI>☐back</LI></UL>',
    ],
    [
      'at the end of its line with a task in it, before a task',
      '- [x]\n  - [ ] Call\n- [ ] back',
      '- \\[x\\]\n  - [ ] Call\n- [ ] back',
      '<UL><LI>[x]<UL><LI>☐Call</LI></UL></LI><LI>☐back</LI></UL>',
    ],
    [
      'before a task and an item, which marked reads as one list',
      '- [ ]\n- [x] Call\n- back',
      '- \\[ \\]\n- [x] Call\n- back',
      '<UL><LI>[ ]</LI><LI>☑Call</LI><LI>back</LI></UL>',
    ],
  ])(
    'reads a box with no words %s as its text, and keeps the tasks’ boxes',
    (_what, markdown, written, shown) => {
      const editor = editorWith(markdown);

      expect(writeMarkdown(editor)).toBe(written);
      expect(serverShows(markdown)).toBe(shown);
      expect(serverShows(written)).toBe(shown);
      expect(roundTrip(written)).toBe(written);
    },
  );

  it.each([
    [
      'a no-break space right after the box',
      '- [x]\u00a0Call back',
      '<UL><LI>[x] Call back</LI></UL>',
    ],
    ['words on the next line', '- [x] \n  Call back', '<UL><LI>☑Call back</LI></UL>'],
    ['a no-break space after a space', '- [x] \u00a0', '<UL><LI>☑</LI></UL>'],
  ])('reads a box with %s as the server does', (_what, markdown, shown) => {
    expect(serverShows(markdown)).toBe(shown);
    const editor = editorWith(markdown);
    if (shown === '<UL><LI>☑</LI></UL>') {
      // A task of only a no-break space is no words, which a text of only that is.
      expect(editor.view.dom.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
    } else {
      expect(shownShape(editor.view.dom)).toBe(shown);
    }
  });

  it('makes a long table with cells over two rows the grid readers get, in one step', () => {
    const rows = Array.from(
      { length: 200 },
      (_unused, index) =>
        `<tr>${index % 2 === 0 ? '<td rowspan="2">r</td>' : ''}<td>a</td><td>b</td></tr>`,
    ).join('');
    const editor = editorWith('');
    editor.commands.focus('end');

    pasteIn(editor, {
      'text/html': `<table><tr><th>A</th><th>B</th><th>C</th></tr>${rows}</table>`,
      'text/plain': 'A',
    });

    const tableRows = [...editor.view.dom.querySelectorAll('tr')];
    expect(tableRows).toHaveLength(201);
    expect(tableRows.every((row) => row.children.length === 3)).toBe(true);
    expect(editor.view.dom.querySelector('[rowspan], [colspan]')).toBeNull();
    expect(editor.can().undo()).toBe(true);
    editor.commands.undo();
    expect(editor.view.dom.querySelector('table')).toBeNull();
  });

  it('reads an item of only a no-break space as an item without words', () => {
    const editor = editorWith('- One\n  - &nbsp;\n  - Two');

    expect(editor.view.dom.querySelectorAll('li li')).toHaveLength(2);
    expect(editor.view.dom.querySelector('li li p')?.textContent).toBe('');
    expect(writeMarkdown(editor)).toBe('- One\n  - &nbsp;\n  - Two');
  });

  it('writes a numbered list near the highest number with no number of ten digits, its blocks under each', () => {
    const editor = editorHolding([
      {
        type: 'orderedList',
        attrs: { start: 999_999_998 },
        content: [
          { type: 'listItem', content: [paragraph('One')] },
          { type: 'listItem', content: [paragraph('Two')] },
          {
            type: 'listItem',
            content: [
              paragraph('Three'),
              { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('a')] }] },
              paragraph('b'),
            ],
          },
        ],
      },
    ]);
    const written = writeMarkdown(editor);

    expect(written).toBe(
      '999999998. One\n999999999. Two\n999999999. Three\n           - a\n\n           b',
    );
    expect(written).not.toMatch(/\d{10}/);
    const read = editorWith(written);
    expect(read.view.dom.querySelector('ol')).toHaveAttribute('start', '999999998');
    expect(read.view.dom.querySelectorAll('ol > li')).toHaveLength(3);
  });

  it('writes a pasted numbered list from the highest number with that number for each item', () => {
    const editor = editorWith('');
    editor.commands.focus('end');

    pasteIn(editor, {
      'text/html': '<ol start="999999999"><li>One</li><li>Two</li></ol>',
      'text/plain': 'One\nTwo',
    });

    expect(writeMarkdown(editor)).toBe('999999999. One\n999999999. Two');
  });

  it.each(PASTED_TABLE_CASES)(
    'makes a table pasted with %s the grid readers get',
    (_what, html, written, shown) => {
      const editor = editorWith('');
      editor.commands.focus('end');

      pasteIn(editor, { 'text/html': html, 'text/plain': 'Table' });

      expect(editor.view.dom.querySelector('[colspan], [rowspan]')).toBeNull();
      expect(shownShape(editor.view.dom)).toBe(shown);
      expect(writeMarkdown(editor)).toBe(written);
    },
  );

  it('keeps the cursor at the end of a table pasted with cells that span', () => {
    const editor = editorWith('');
    editor.commands.focus('end');

    pasteIn(editor, {
      'text/html':
        '<table><tr><th colspan="2">Steps</th></tr><tr><td>Open</td><td>Close</td></tr></table>',
      'text/plain': 'Steps',
    });

    const { $head } = editor.state.selection;
    expect({ text: $head.parent.textContent, offset: $head.parentOffset }).toEqual({
      text: 'Close',
      offset: 5,
    });
  });

  it('keeps the cursor in its place when the cell it’s in comes to span', () => {
    const editor = editorWith('| Step | Who |\n| --- | --- |\n| Open | Sam |');
    putCursorIn(editor, 'Open');
    editor.commands.setTextSelection(editor.state.selection.from + 1);
    const cell = editor.state.selection.$head.before(-1);

    // As prosemirror-tables merges cells: the cell's markup is set anew.
    const node = editor.state.doc.nodeAt(cell);
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(cell, undefined, { ...node?.attrs, colspan: 2 }),
    );

    expect(editor.view.dom.querySelector('[colspan]')).toBeNull();
    const { $head } = editor.state.selection;
    expect({ text: $head.parent.textContent, offset: $head.parentOffset }).toEqual({
      text: 'Open',
      offset: 2,
    });
    expect(editor.view.dom.querySelectorAll('tr')[1]?.querySelectorAll('td')).toHaveLength(3);
  });

  it.each([
    ['a backslash before a no-break space at an item’s end', '- a\\\u00a0', '- a\\\\&#xa0;'],
    [
      'a backslash before a no-break space at a cell’s end',
      '| a\\\u00a0|\n| - |',
      '| a\\\\&#xa0; |\n| --------- |',
    ],
    ['an underline under an item’s lazy line', '1. a\n#tag\n=', '1. a  \n   #tag  \n   \\='],
    ['an underline and a tab under a quote’s lazy line', '> q\na\n=\t', '> q  \n> a  \n> \\='],
    ['an item that starts with an empty item', '- -\n  a b', '-\n  - &nbsp;\n\n  a b'],
    ['a numbered item that starts with an empty item', '1. -\n   a b', '1.\n   - &nbsp;\n\n   a b'],
    [
      'an item’s line of no-break spaces after a line break',
      '- x  y\n   \u00a0\u00a0\n- b',
      '- x  y  \n  \u00a0&#xa0;\n- b',
    ],
    [
      'an empty numbered item of a no-break space in a quote',
      '> - a\n> 2. \u00a0',
      '> - a\n>\n> 2.',
    ],
    [
      'a table in a quote, a lazy line of a no-break space under it',
      '> | a |\n> |-:|\n\u00a0\nb',
      '>\n> | a   |\n> | ---: |\n>\n\n&#xa0;  \nb',
    ],
    [
      'lines indented as code under an item’s words, a blank line after them',
      '- a\n      b\n\n  c',
      '- a  \n  b\n\n  c',
    ],
    [
      'a table under words, its header ending in an escaped backslash',
      'words\n|\\\\| b |\n|:-:|--:|\n===',
      'words\n\n\n| \\\\   | b   |\n| :----: | ---: |\n| \\=== |     |',
    ],
    ['an underline under the lazy line of an item in an item', '- - a\n=', '-\n  - a  \n    \\='],
    ['dashes under a pipe in an item in an item', '- - |\n--', '-\n  - |  \n    \\--'],
    ['code over two lines', '`a\n  b`', '`a   b`'],
    ['code over two lines, spaces at the first one’s end', '`a  \n b`', '`a    b`'],
    ['code over two lines among words', 'x\n  a `x\n y` b\n  c', 'x  \na `x  y` b  \nc'],
    ['code over two lines with a tab', '`a\n\tb`', '`a \tb`'],
    ['code in bold over two lines', '**a\n  b `c\n  d`**', '**a**  \n**b `c   d`**'],
    ['code over two lines in an item', '- `a\n    b`', '- `a   b`'],
    ['code on a lazy line of an item', '- `a\n b`', '- `a  b`'],
    ['code on a line of an item indented as code', '- `a\n        b`', '- `a       b`'],
    ['code over two lines in an item’s second words', '- a\n\n   `b\n   c`', '- a\n\n  `b  c`'],
    ['code over two lines in an item in an item', '- - `a\n      b`', '-\n  - `a   b`'],
    ['code over two lines in a quote', '> `a\n>   b`', '> `a   b`'],
    ['code on a lazy line of a quote', '> `a\n   b`', '> `a    b`'],
    [
      'code on lazy lines of a quote, one indented as code',
      '> `a\n      b\n  c`',
      '> `a       b   c`',
    ],
    ['a line of a quote after one and a blank line', '> a\n>\n>   b', '> a\n>\n> b'],
    ['code over two lines in an underlined heading', '`a\n  b`\n===', '# `a   b`'],
    ['code over two lines in a task', '- [ ] `a\n    b`', '- [ ] `a   b`'],
    ['code over two lines in a task, after a tab', '- [x] `a\n\tb`', '- [x] `a   b`'],
    [
      'code over two lines in tasks in a task',
      '- [ ] `a\n   b`\n  - [ ] c\n     d\n- [ ] `e\n   f`',
      '- [ ] `a  b`\n  - [ ] c  \n    d\n- [ ] `e  f`',
    ],
    ['code under a task’s box', '- [ ]\n   `a\n   b`', '- [ ] `a  b`'],
    [
      'a no-break space a task’s later line starts with',
      '- [ ] a\n  \u00a0b',
      '- [ ] a  \n  \u00a0b',
    ],
    ['bold with two spaces in strikethrough', '~~**a  b** c~~', '~~**a  b** c~~'],
    ['code with two spaces in italics', '*`a  b` c*', '*`a  b` c*'],
    ['a lazy line under a quote’s item that ends in a space', '> - a \nb', '> - a  \n>   b'],
    ['a lazy line under a quote’s item that ends in a dash', '> - a - \nb', '> - a -  \n>   b'],
    ['a line under an empty item in a quote’s item', '> - - \nb', '> -\n>   - &nbsp;\n\nb'],
    [
      'a lazy line under a quote’s item that ends in a no-break space',
      '> - a\u00a0\n\tb',
      '> - a\u00a0  \n>   b',
    ],
    ['a quote that ends in a lazy line and a blank one', '> a\nb\n>', '> a  \n> b'],
    ['a line under a quote’s heading', '> # h\nb', '> # h\n\nb'],
    ['a number before a no-break space in an item', '2. 1.\u00a0', '2. 1.&#xa0;'],
    ['a no-break space after a tab in an item', '1.\t\u00a0\n\nb', '1.\n\nb'],
    ['an item of a no-break space in an item', '- - \u00a0\n- b', '-\n  - &nbsp;\n- b'],
    ['a task in an item, a backslash at its end', '- - [x] a\\\u00a0', '-\n  - [x] a\\\\&#xa0;'],
    ['bold words after an empty item in an item', '- - \n  **b**', '-\n  - &nbsp;\n\n  **b**'],
    ['bold words under a heading in an item', '- a\n  # h\n  **b**', '- a\n  # h\n  **b**'],
    ['a reference under a heading in an item', '- a\n  # h\n  b&#xa0;', '- a\n  # h\n  b&#xa0;'],
    ['words under a quote in an item', '- a\n  > q\n  >\n  b', '- a\n  > q\n\n  b'],
    [
      'a task’s second paragraph in an item',
      '- b\n  - [ ] c\n\n    **x**&#xa0;\n- x',
      '- b\n  - [ ] c\n  \n    **x**&#xa0;\n- x',
    ],
    [
      'the later line of a number in an item under words',
      'x\n- 2. n\n    b',
      'x\n\n- 2\\. n  \n  b',
    ],
    ['a numbered item in an item, a space after it', '- 2. n \n-', '- &nbsp;\n  \n  2. n\n-'],
    [
      'a rule with a tab in it under an item’s items',
      '- - *\n  --\t-',
      '-\n  -\n    - &nbsp;\n  ***',
    ],
    ['a line of a no-break space in code', 'a `b\n\u00a0\nc` d', 'a `b \u00a0 c` d'],
  ])('reads and writes %s as the server shows it, over two saves', (_what, markdown, written) => {
    const editor = editorWith(markdown);
    const shown = serverShows(markdown);

    expect(shownShape(editor.view.dom)).toBe(shown);
    expect(writeMarkdown(editor)).toBe(written);
    expect(serverShows(written)).toBe(shown);
    expect(roundTrip(written)).toBe(written);
  });

  it.each([
    [
      'an indented line after a quote and a line of a tab',
      '> - a\n\t\n\tb',
      '> - a\n\n```\nb\n```',
    ],
    [
      'an indented line under a quote’s item that ends in code and spaces',
      '> - ```  \n\tb',
      '> -\n>   ```\n>\n>   ```\n\n```\nb\n```',
    ],
    [
      'bold words after an item in an item that ends in code',
      '- a\n  - b\n    ```\n    c\n    ```\n  **d**',
      '- a\n  - b\n    ```\n    c\n    ```\n  **d**',
    ],
  ])('writes %s where the server reads it, over two saves', (_what, markdown, written) => {
    expect(roundTrip(markdown)).toBe(written);
    expect(roundTrip(written)).toBe(written);
  });

  it.each([
    ['an item', '- www.adiutor.dev\u00a0', '- [www.adiutor.dev](http://www.adiutor.dev)&#xa0;'],
    [
      'a cell',
      '| www.adiutor.dev\u00a0 |\n| - |',
      '| [www.adiutor.dev](http://www.adiutor.dev)&#xa0; |\n| ----------------------------------------------- |',
    ],
    [
      'a table in an item',
      '- | a |\n  | - |\n  | www.adiutor.dev\u00a0',
      '- &nbsp;\n  \n  | a                                               |\n  | ----------------------------------------------- |\n  | [www.adiutor.dev](http://www.adiutor.dev)&#xa0; |',
    ],
  ])(
    'writes an address before a no-break space at the end of %s as the link readers get',
    (_what, markdown, written) => {
      const editor = editorWith(markdown);
      const { container, unmount } = render(
        createElement(MarkdownText, { text: written, id: 'text', fallback: null }),
      );

      expect(linkedAddresses(editor)).toEqual(['http://www.adiutor.dev/']);
      expect(writeMarkdown(editor)).toBe(written);
      expect(container.querySelector('a')?.getAttribute('href')).toBe('http://www.adiutor.dev/');
      unmount();
      expect(roundTrip(written)).toBe(written);
    },
  );

  it.each([
    ['bold', 'bold', '**'],
    ['italic', 'italic', '*'],
    ['struck through', 'strike', '~~'],
  ])(
    'writes a tab at the start of words %s in an item before them, so they stay %s',
    (_what, mark, marker) => {
      const editor = editorHolding([
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [
                    { type: 'text', text: 'a' },
                    { type: 'text', text: '\tx', marks: [{ type: mark }] },
                  ],
                },
              ],
            },
          ],
        },
      ]);
      const written = writeMarkdown(editor);

      expect(written).toBe(`- a&#x9;${marker}x${marker}`);
      expect(serverShows(written)).toBe(shownShape(editor.view.dom));
      expect(roundTrip(written)).toBe(written);
    },
  );

  it.each([
    ['a tab before code', [{ type: 'text', text: 'a\t' }, code('b')]],
    ['code that starts with a tab', [{ type: 'text', text: 'a' }, code('\tb')]],
    [
      'a tab at the start of bold words',
      [
        { type: 'text', text: 'a' },
        { type: 'text', text: '\tb', marks: [{ type: 'bold' }] },
      ],
    ],
  ])('writes a cell with %s the same over two saves, as readers see it', (_what, content) => {
    const editor = editorHolding([
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [{ type: 'tableHeader', content: [{ type: 'paragraph', content }] }],
          },
        ],
      },
    ]);
    const written = writeMarkdown(editor);

    expect(serverShows(written)).toBe(shownShape(editor.view.dom));
    expect(roundTrip(written)).toBe(written);
  });

  it.each([
    ['ends with backticks and no-break spaces', [code('x``\u00a0\u00a0')], '`x``\u00a0\u00a0`'],
    [
      'starts and ends with two spaces',
      [{ type: 'text', text: 'a ' }, code('  b  '), { type: 'text', text: ' c' }],
      'a `   b   ` c',
    ],
  ])('writes code that %s with its spaces, over two saves', (_what, content, written) => {
    const editor = editorHolding([{ type: 'paragraph', content }]);

    expect(writeMarkdown(editor)).toBe(written);
    expect(serverShows(written)).toBe(shownShape(editor.view.dom));
    expect(roundTrip(written)).toBe(written);
  });

  it.each([
    [
      'code that starts with a no-break space',
      'paragraph',
      [],
      [code('\u00a0x')],
      '[www.adiutor.dev](http://www.adiutor.dev)`\u00a0x`',
      '[www.adiutor.dev]()`\u00a0x`',
    ],
    [
      'code of only a tab and words in an item',
      'bulletList',
      [],
      [code('\t'), { type: 'text', text: 'x' }],
      '- [www.adiutor.dev](http://www.adiutor.dev)`\t`x',
      '- [www.adiutor.dev]()`\t`x',
    ],
    [
      'a tab after bold in an item',
      'bulletList',
      [{ type: 'bold' }],
      [{ type: 'text', text: '\tx' }],
      '- **www.adiutor.dev**\tx',
      '- **[www.adiutor.dev]()**&#x9;x',
    ],
  ])(
    'ends an address that isn’t linked yet before %s, and keeps one whose link was taken off as text',
    (_what, type, marks, after, typed, keptAsText) => {
      /**
       * An editor holding the address and what's after it.
       *
       * @param own - The marks on the address.
       * @returns The editor.
       */
      const holding = (own: NonNullable<JSONContent['marks']>) => {
        const words = {
          type: 'paragraph',
          content: [{ type: 'text', text: 'www.adiutor.dev', marks: own }, ...after],
        };
        return editorHolding([
          type === 'paragraph'
            ? words
            : { type, content: [{ type: 'listItem', content: [words] }] },
        ]);
      };
      const taken = holding([
        ...marks,
        { type: 'link', attrs: { href: 'http://www.adiutor.dev' } },
      ]);
      taken.chain().selectAll().unsetLink().run();

      expect(writeMarkdown(holding(marks))).toBe(typed);
      expect(linkedAddresses(editorWith(typed))).toEqual(['http://www.adiutor.dev/']);
      expect(writeMarkdown(taken)).toBe(keptAsText);
      expect(serverShows(keptAsText)).toBe(shownShape(taken.view.dom));
      expect(roundTrip(keptAsText)).toBe(keptAsText);
      expect(linkedAddresses(editorWith(keptAsText))).toEqual([]);
    },
  );

  it('ends an address before a no-break space at a cell’s end, as text once its link is taken off', () => {
    /**
     * A table's cell.
     *
     * @param type - The kind of cell.
     * @param words - Its words.
     * @returns The cell.
     */
    const cell = (type: string, words: JSONContent[]) => ({
      type,
      content: [{ type: 'paragraph', content: words }],
    });
    /**
     * An editor holding a table with the address in a cell.
     *
     * @param words - The cell's words.
     * @returns The editor.
     */
    const holding = (words: JSONContent[]) =>
      editorHolding([
        {
          type: 'table',
          content: [
            { type: 'tableRow', content: [cell('tableHeader', [{ type: 'text', text: 'a' }])] },
            { type: 'tableRow', content: [cell('tableCell', words)] },
          ],
        },
      ]);
    const typed = writeMarkdown(holding([{ type: 'text', text: 'www.adiutor.dev\u00a0' }]));
    const taken = holding([
      {
        type: 'text',
        text: 'www.adiutor.dev',
        marks: [{ type: 'link', attrs: { href: 'http://www.adiutor.dev' } }],
      },
      { type: 'text', text: '\u00a0' },
    ]);
    taken.chain().selectAll().unsetLink().run();
    const keptAsText = writeMarkdown(taken);

    expect(typed).toContain('| www.adiutor.dev\u00a0 |');
    expect(linkedAddresses(editorWith(typed))).toEqual(['http://www.adiutor.dev/']);
    expect(keptAsText).toContain('| www\\.adiutor.dev&#xa0; |');
    expect(serverShows(keptAsText)).toBe(shownShape(taken.view.dom));
    expect(roundTrip(keptAsText)).toBe(keptAsText);
    expect(linkedAddresses(editorWith(keptAsText))).toEqual([]);
  });

  it('writes a heading without the spaces around its words, also those in a link’s text', () => {
    const written = '## [~~b~~](https://adiutor.dev/y)';

    // Tiptap moves the space out of the strikethrough, to the end of the link's text.
    expect(roundTrip('## [~~b&#x20;~~&nbsp;](https://adiutor.dev/y)&#x20;')).toBe(written);
    expect(roundTrip(written)).toBe(written);
  });

  it.each([
    ['at its end', '## x&#x20;www.adiutor.dev&nbsp;', '## x [www.adiutor.dev]()'],
    ['at its start', '## &nbsp;www.a_b.c', '## www\\.a\\_b.c'],
  ])(
    'keeps an address beside a no-break space as text in a heading, which loses one %s',
    (_where, markdown, written) => {
      expect(writeMarkdown(editorWith(markdown))).toBe(written);
      expect(linkedAddresses(editorWith(written))).toEqual([]);
      expect(serverShows(written)).toBe(serverShows(markdown));
      expect(roundTrip(written)).toBe(written);
    },
  );

  it.each([
    ['at its end', '**x&#x20;www.adiutor.dev&nbsp;** y', '**x [www.adiutor.dev]()**\u00a0 y'],
    ['at its start', 'x&#x20;**&nbsp;www.a_b.c** y', 'x \u00a0**www\\.a\\_b.c** y'],
    [
      'where bold goes on and italics end',
      '**a&#x20;*x&#x20;www.adiutor.dev&nbsp;* c** y',
      '**a *x [www.adiutor.dev]()*\u00a0 c** y',
    ],
  ])(
    'keeps an address beside a no-break space as text in formatting, which loses one %s',
    (_where, markdown, written) => {
      expect(writeMarkdown(editorWith(markdown))).toBe(written);
      expect(linkedAddresses(editorWith(written))).toEqual([]);
      expect(serverShows(written)).toBe(serverShows(markdown));
      expect(roundTrip(written)).toBe(written);
    },
  );

  it.each([
    ['bold', '**![a\\|b](https://adiutor.dev/x.png)**'],
    ['a link', '[![a\\|b](https://adiutor.dev/x.png) c](https://adiutor.dev/y)'],
  ])(
    'writes a | in an image in %s in a table’s cell escaped, so the cell goes on',
    (_what, cell) => {
      const table = `| a |\n| - |\n| ${cell} |`;
      const written = writeMarkdown(editorWith(table));

      expect(written).toContain(`| ${cell} |`);
      expect(serverShows(written)).toBe(serverShows(table));
      expect(roundTrip(written)).toBe(written);
    },
  );

  it('keeps a link with a long run of spaces inside the bold around it', () => {
    const text = `**[a${' '.repeat(120)}b](https://adiutor.dev) c**`;

    expect(writeMarkdown(editorWith(text))).toBe(text);
  });

  it('shows no spaces that a later line of a long image description starts with', () => {
    const words = 'word '.repeat(220).trim();
    const editor = editorWith(`![${words}\n   b](https://adiutor.dev/x.png)`);

    expect(editor.view.dom.textContent).toContain('word\nb');
    expect(writeMarkdown(editor)).toBe(`![${words}\nb](https://adiutor.dev/x.png)`);
  });

  it.each([
    ['an item of a no-break space', '  1. \u00a0\n    *d*'],
    ['a task of a no-break space', ' - [ ]\n\u00a0\n\t*d*'],
  ])('reads an indented line under %s as words, not as code', (_what, markdown) => {
    const editor = editorWith(markdown);

    expect(editor.view.dom.querySelector('pre')).toBeNull();
    expect(editor.view.dom.querySelector('em')).toHaveTextContent('d');
  });

  it('writes a link with two spaces in bold inside the bold', () => {
    const markdown = '**[a  b](https://adiutor.dev) c**';

    expect(roundTrip(markdown)).toBe(markdown);
  });

  it('reads code over two lines in an item of a list in an item, without the items’ indentation', () => {
    expect(roundTrip('- 2. `n\n       b`')).toBe('- &nbsp;\n  \n  2. `n   b`');
  });

  it('reads an image over two lines without the spaces its second line starts with', () => {
    const image = '![a\nb](https://adiutor.dev/a.png)';
    const editor = editorWith('![a\n  b](https://adiutor.dev/a.png)');

    expect(editor.view.dom.querySelector('[data-written-image]')?.textContent).toBe('a\nb (image)');
    expect(writeMarkdown(editor)).toBe(image);
    expect(roundTrip(image)).toBe(image);
  });

  it('reads a line under a heading in an inner item of a quote that ends in a space after the quote', () => {
    expect(roundTrip('> - - # h \nb')).toBe('> -\n>   -\n>     # h\n\nb');
  });

  it('writes words under an empty heading of an item in an item after the list, as the server reads them', () => {
    const written = '-\n  -\n    #\n\nq';

    expect(roundTrip('- - #\nq')).toBe(written);
    expect(roundTrip(written)).toBe(written);
  });

  it('writes lines of no-break spaces under an item’s words before a list in it the same over two saves', () => {
    const written = '- a  \n  &#xa0;  \n  &#xa0;\n  - b';

    expect(roundTrip('- a   \n  \u00a0\n  \u00a0\n  - b')).toBe(written);
    expect(roundTrip(written)).toBe(written);
  });

  it('keeps a blank paragraph of a task under a bullet item a paragraph', () => {
    const markdown = '- c\n- [x] b\n\n  &nbsp;';

    expect(roundTrip(markdown)).toBe(markdown);
  });

  it('reads many indented lines under items in items quickly', () => {
    const items = Array.from({ length: 5 }, (_, level) => `${'  '.repeat(level)}- \ta\n`).join('');
    const text = items + '\tx\n'.repeat(30_000);
    const started = performance.now();

    editorWith(text);

    // Two and a half seconds is far more than this takes; looking for a heading's underline from
    // every line takes more than twice as long.
    expect(performance.now() - started).toBeLessThan(2500);
  });

  it('writes a task of a no-break space with a lazy line of one under it before the next item', () => {
    const markdown = '- [ ] &nbsp;\n\u00a0\n- next';
    const editor = editorWith(markdown);

    // Tiptap's reader of tasks read the line as a paragraph after the list, and the next save took it away.
    expect(
      editor
        .getJSON()
        .content?.slice(0, 2)
        .map(({ type }) => type),
    ).toEqual(['taskList', 'bulletList']);
    expect(writeMarkdown(editor)).toBe('- [ ] &nbsp;  \n  &nbsp;\n- next');
    expect(roundTrip('- [ ] &nbsp;  \n  &nbsp;\n- next')).toBe('- [ ] &nbsp;  \n  &nbsp;\n- next');
  });

  it('writes a task whose lines are no-break spaces after a line break the same over two saves', () => {
    const markdown = '- b\n- [ ] &nbsp;  \n  &nbsp;  \n  &nbsp;';

    expect(roundTrip(markdown)).toBe(markdown);
  });
});

describe('character references', () => {
  it.each(REFERENCE_CASES)(
    'reads a text with %s as the server shows it',
    (_what, markdown, shown) => {
      expect(editorWith(markdown).getText()).toBe(shown);
    },
  );

  it.each(REFERENCE_CASES)(
    'writes a text with %s back so the server shows the same',
    (_what, markdown, shown) => {
      expect(editorWith(writeMarkdown(editorWith(markdown))).getText()).toBe(shown);
    },
  );

  it('writes a reference back as its character', () => {
    expect(roundTrip('Caf&eacute; &copy; Adiutor')).toBe('Café © Adiutor');
  });

  it('keeps a reference in code, and in an address written out, as written', () => {
    const text =
      'Run `caf&eacute;` at www.adiutor.dev/a&eacute;b, https://adiutor.dev/?a=1&amp;b=2 and <https://adiutor.dev/?c=3&amp;d=4> now.';

    expect(editorWith(text).getText()).toBe(
      'Run caf&eacute; at www.adiutor.dev/a&eacute;b, https://adiutor.dev/?a=1&amp;b=2 and https://adiutor.dev/?c=3&amp;d=4 now.',
    );
  });

  it('shows a name with an & in a mention as it is', () => {
    const editor = editorWith('Ask [@Tom \\&amp; Jerry](mention:Tom0000000000000000000) about it.');

    expect(editor.view.dom.querySelector('[data-mention]')).toHaveTextContent('@Tom &amp; Jerry');
  });

  it('reads a reference in an image’s description', () => {
    const editor = editorWith('See ![Caf&eacute;](https://adiutor.dev/cafe.png) now.');

    expect(editor.view.dom.textContent).toContain('Café (image)');
    expect(writeMarkdown(editor)).toBe('See ![Caf&eacute;](https://adiutor.dev/cafe.png) now.');
  });

  it('reads a reference just before a www. as its character, which keeps the address from starting', () => {
    expect(
      editorWith('See caf&eacute;www.adiutor.dev now.').view.dom.querySelector('a'),
    ).toBeNull();
    expect(editorWith('See &amp;www.adiutor.dev now.').view.dom.querySelector('a')).not.toBeNull();
  });

  it('reads a reference in a mention’s name', () => {
    const editor = editorWith('Ask [@Ren&eacute;e](mention:Ren0000000000000000000) about it.');

    expect(editor.view.dom.querySelector('[data-mention]')).toHaveTextContent('@Renée');
  });

  it('reads formatting nested deeper than the server shows it as text, however deep', () => {
    const editor = editorWith(`${'*a '.repeat(2000)}${'a* '.repeat(2000)}`);

    // A level of the reader for each would overflow the stack.
    expect(editor.view.dom.textContent.startsWith('a a')).toBe(true);
    expect(editor.view.dom.textContent.match(/\*/g)).toHaveLength(3800);
  });

  it('reads long texts full of marks, angle brackets and addresses quickly', () => {
    const text = [
      '<'.repeat(300_000),
      '<a:a'.repeat(25_000),
      'a@'.repeat(40_000),
      'a*** '.repeat(10_000),
      'a_b_c '.repeat(10_000),
      'a~~~ '.repeat(10_000),
      '*a '.repeat(2500),
      'a* '.repeat(2500),
      'a*** [b http://intranet '.repeat(5000),
    ].join('\n\n');
    const started = performance.now();

    editorWith(text);

    // Five seconds is far more than this takes; a reading that looked again at the text before
    // each place (whether a `[` is open, the character before) would take more than ten.
    expect(performance.now() - started).toBeLessThan(5000);
  }, 60_000);

  it('saves long texts full of address starts shown as text quickly', () => {
    const editor = editorWith(['[www.'.repeat(40_000), 'www.a['.repeat(33_000)].join('\n\n'));
    const started = performance.now();

    const written = writeMarkdown(editor);

    // An address read again from each start inside it would take about ten seconds.
    expect(performance.now() - started).toBeLessThan(5000);
    expect(written.startsWith('\\[www\\.\\[www\\.')).toBe(true);
  }, 60_000);

  it('reads a long text full of ampersands quickly', () => {
    const text = 'A &amp; B &adiutor; & C &#x40; '.repeat(4000);
    const started = performance.now();

    editorWith(text);

    // Two and a half seconds is far more than this takes; a reading that grew with the square of
    // the text's length would take many seconds.
    expect(performance.now() - started).toBeLessThan(2500);
  });
});

describe('mentions', () => {
  /** The key of someone picked from the list. */
  const SAM = 'Sam0000000000000000000';

  it('reads the marker of a mention as the person’s name after an @, in one piece', () => {
    const editor = editorWith(`Ask [@Sam Support](mention:${SAM}) about it.`);

    const mention = editor.view.dom.querySelector('[data-mention]');
    expect(mention).toHaveTextContent('@Sam Support');
    // The look a mention has where a text is read.
    expect(mention).toHaveClass('border', 'font-medium');
    expect(editor.view.dom.querySelector('a')).toBeNull();
    expect(editor.getText()).toBe('Ask @Sam Support about it.');
    // One piece: it has no text of its own to put the cursor in.
    expect(editor.getJSON().content?.[0]?.content?.[1]).toEqual({
      type: 'writtenMention',
      attrs: { key: SAM, name: 'Sam Support' },
    });
  });

  it.each([
    ['behind a character reference', `[@Sam Support](mention&#58;${SAM})`],
    ['between angle brackets', `[@Sam Support](<mention:${SAM}>)`],
    ['with a title', `[@Sam Support](mention:${SAM} "Sam")`],
    ['after an @ written as a reference', `[&#64;Sam Support](mention:${SAM})`],
    ['after an escaped @', `[\\@Sam Support](mention:${SAM})`],
  ])('takes no marker for a mention with its key %s, as the server', (_what, marker) => {
    const editor = editorWith(`Ask ${marker} about it.`);

    expect(editor.view.dom.querySelector('[data-mention]')).toBeNull();
    expect(editor.getText()).toBe('Ask @Sam Support about it.');
  });

  it('writes a mention back as the marker the server takes for one', () => {
    expect(roundTrip(`Ask [@Sam Support](mention:${SAM}) about it.`)).toBe(
      `Ask [@Sam Support](mention:${SAM}) about it.`,
    );
  });

  it('keeps a name with brackets in it whole, both ways', () => {
    const marker = `[@Sam \\[on call\\]](mention:${SAM})`;
    const editor = editorWith(marker);

    expect(editor.getText()).toBe('@Sam [on call]');
    expect(writeMarkdown(editor)).toBe(marker);
  });

  it('writes a mention that was put in the text by the list', () => {
    const editor = editorWith('Ask ');

    editor
      .chain()
      .focus('end')
      .insertContent([
        { type: 'writtenMention', attrs: { key: SAM, name: 'Sam Support' } },
        { type: 'text', text: ' today' },
      ])
      .run();

    expect(writeMarkdown(editor)).toBe(`Ask [@Sam Support](mention:${SAM}) today`);
  });

  it('takes no other link for a mention: its text stays text, as where it’s read', () => {
    const texts = [
      // Stored already: the row's ID, which only the server writes.
      '[@](mention:019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b)',
      // A key without the "@" of a mention.
      `[Sam Support](mention:${SAM})`,
      // Not a key.
      '[@Sam Support](mention:nobody)',
    ];
    texts.forEach((text) => {
      const editor = editorWith(text);

      expect(editor.view.dom.querySelector('[data-mention]'), text).toBeNull();
      expect(editor.view.dom.querySelector('a'), text).toBeNull();
    });
    expect(editorWith(texts[2]).getText()).toBe('@Sam Support');
  });
});

describe('the keyboard', () => {
  /**
   * Presses a key in an editor.
   *
   * @param editor - The editor.
   * @param key - The key.
   * @param shiftKey - Whether Shift is held.
   * @returns Whether the editor took the key (and the browser won't act on it).
   */
  const press = (editor: Editor, key: string, shiftKey = false) => {
    const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
    editor.view.dom.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it.each([
    ['a list', '- one\n- two'],
    ['a list of things to do', '- [ ] one\n- [ ] two'],
    ['a table', '| one | b |\n| --- | --- |\n| two | 2 |'],
    ['a paragraph', 'one two'],
  ])('leaves Tab and Shift+Tab to the browser in %s, so they move focus on', (_what, markdown) => {
    const editor = editorWith(markdown);
    putCursorIn(editor, 'two');
    const before = writeMarkdown(editor);

    expect(press(editor, 'Tab')).toBe(false);
    expect(press(editor, 'Tab', true)).toBe(false);
    expect(writeMarkdown(editor)).toBe(before);
  });

  it('nests a list item and lifts it out again with its own shortcuts', () => {
    const editor = editorWith('- one\n- two');
    putCursorIn(editor, 'two');

    expect(press(editor, ']')).toBe(false);
    editor.view.dom.dispatchEvent(
      new KeyboardEvent('keydown', { key: ']', ctrlKey: true, bubbles: true, cancelable: true }),
    );
    expect(writeMarkdown(editor)).toBe('- one\n  - two');

    editor.view.dom.dispatchEvent(
      new KeyboardEvent('keydown', { key: '[', ctrlKey: true, bubbles: true, cancelable: true }),
    );
    expect(writeMarkdown(editor)).toBe('- one\n- two');
  });
});

describe('pasting', () => {
  it('formats plain text that is Markdown, joined to the line it lands in', () => {
    const editor = editorWith('Before ');
    editor.commands.focus('end');

    expect(paste(editor, { 'text/plain': '**bold** and `code`' })).toBe(true);

    expect(writeMarkdown(editor)).toBe('Before **bold** and `code`');
  });

  it('pastes several blocks as blocks', () => {
    const editor = editorWith('');
    editor.commands.focus('end');

    paste(editor, { 'text/plain': '# Title\n\n- one\n- two' });

    expect(writeMarkdown(editor)).toBe('# Title\n\n- one\n- two');
  });

  it('leaves text copied with its formatting to the editor', () => {
    const editor = editorWith('');

    expect(paste(editor, { 'text/plain': 'bold', 'text/html': '<b>bold</b>' })).toBe(false);
  });

  it('leaves what’s pasted into code as it is', () => {
    const editor = editorWith('```\ncode\n```');
    editor.commands.focus('start');

    expect(paste(editor, { 'text/plain': '**not bold**' })).toBe(false);
  });

  it('pastes a tag as text', () => {
    const editor = editorWith('');
    editor.commands.focus('end');

    paste(editor, { 'text/plain': 'use <b>this</b>' });

    expect(editor.getText()).toBe('use <b>this</b>');
    expect(editor.view.dom.querySelector('b, strong')).toBeNull();
  });
});

describe('pasting with formatting', () => {
  /** The keys of two people who may be mentioned. */
  const SAM = 'Sam0000000000000000000';
  const CASEY = 'Casey00000000000000000';
  /** The address of a person's page, as a browser copies a link to it: whole. */
  const PERSON_PAGE = 'http://localhost:3000/admin/users/019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b';

  it('keeps the mentions and images of what was copied in an editor', () => {
    const markdown = `**Ask** [@Sam Support](mention:${SAM}) about ![The plan](https://adiutor.dev/plan.png "Plan").`;
    const from = editorWith(markdown);
    from.commands.selectAll();
    const copied = copyFrom(from);
    // The editor's own HTML carries what it reads them back from.
    expect(copied['text/html']).toContain(`data-mention-key="${SAM}"`);
    expect(copied['text/html']).toContain('data-markdown=');

    const to = editorWith('');
    pasteIn(to, copied);

    expect(writeMarkdown(to)).toBe(markdown);
    expect(to.view.dom.querySelector('img')).toBeNull();
  });

  it('reads a mention back from where a text is read, by the key a writer gets there', () => {
    const editor = editorWith('');

    pasteIn(editor, {
      'text/plain': 'Ask @Sam Support and @Casey Client.',
      // Someone at a company gets a span; the staff get a link to the person's page. A browser
      // copies each with the weight it's shown in, which isn't bold someone gave it.
      'text/html': `<p style="font-weight: 400">Ask <span data-mention="" data-mention-key="${SAM}" class="border" style="font-weight: 500">@Sam Support</span> and <a data-mention="" data-mention-key="${CASEY}" href="${PERSON_PAGE}" style="font-weight: 600">@Casey Client</a>.</p>`,
    });

    expect(writeMarkdown(editor)).toBe(
      `Ask [@Sam Support](mention:${SAM}) and [@Casey Client](mention:${CASEY}).`,
    );
    expect(editor.view.dom.querySelector('a, strong')).toBeNull();
  });

  it('takes the look off mentions and images only, also in cells without their table', () => {
    expect(withoutOwnLooks('<p style="color: red"><b>bold</b></p>')).toBe(
      '<p style="color: red"><b>bold</b></p>',
    );
    expect(
      withoutOwnLooks(
        '<td style="font-weight: 600"><span data-mention="" style="font-weight: 500">@Sam</span><span data-written-image="" style="color: blue">The plan</span></td>',
      ),
    ).toBe(
      '<td style="font-weight: 600"><span data-mention="">@Sam</span><span data-written-image="">The plan</span></td>',
    );
  });

  /** A block of code as a browser copies it from where a text is read: caption, button, code. */
  const COPIED_CODE = [
    '<figure data-code-figure="" style="margin: 0px">',
    '<figcaption style="font-weight: 600">Bash</figcaption>',
    '<div><button type="button">Copy code</button></div>',
    '<pre dir="ltr" role="group" aria-label="Bash code" tabindex="0">',
    '<code class="hljs language-bash"><span class="hljs-built_in">npm</span> test</code>',
    '</pre></figure>',
  ].join('');

  it('takes the weight off headings and header cells, and leaves their other styles', () => {
    const cleaned = withoutOwnLooks(
      '<h3 style="font-weight: 600; color: red">Steps</h3><table><tr><th style="font-weight: 700; text-align: left">Name</th></tr></table>',
    );

    expect(cleaned).not.toContain('font-weight');
    expect(cleaned).toContain('color: red');
    expect(cleaned).toContain('text-align: left');
  });

  it('takes a block of code copied from a text as its code alone, and leaves other figures', () => {
    const cleaned = withoutOwnLooks(COPIED_CODE);
    expect(cleaned).toMatch(/^<pre[^>]*><code class="hljs language-bash">/);
    expect(cleaned).not.toMatch(/figure|figcaption|Bash<|Copy code/);

    // Another site's caption is part of what it says.
    const listing = '<figure><figcaption>Listing 1</figcaption><pre><code>ls</code></pre></figure>';
    expect(withoutOwnLooks(listing)).toBe(listing);
  });

  it('pastes a heading and a table’s header row copied from a text without bold', () => {
    const editor = editorWith('');

    pasteIn(editor, {
      'text/plain': 'Steps\n\nName Role\nSam Support',
      'text/html': [
        '<h3 style="font-weight: 600">Steps</h3>',
        '<table><thead><tr><th style="font-weight: 600">Name</th><th style="font-weight: 600">Role</th></tr></thead>',
        '<tbody><tr><td>Sam</td><td>Support</td></tr></tbody></table>',
      ].join(''),
    });

    expect(writeMarkdown(editor)).toMatch(/^### Steps\n/);
    expect(writeMarkdown(editor)).not.toContain('**');
    expect(editor.view.dom.querySelector('strong')).toBeNull();
  });

  it('pastes a block of code copied from a text as that block, without its caption', () => {
    const editor = editorWith('');

    pasteIn(editor, { 'text/plain': 'Bash\nnpm test', 'text/html': COPIED_CODE });

    expect(writeMarkdown(editor)).toBe('```bash\nnpm test\n```');
  });

  it('keeps the bold someone gave the text, also as a weight', () => {
    const editor = editorWith('');

    pasteIn(editor, {
      'text/plain': 'An urgent fix',
      'text/html': '<p>An <span style="font-weight: 700">urgent</span> fix</p>',
    });

    expect(writeMarkdown(editor)).toBe('An **urgent** fix');
  });

  it('pastes a mention without a key as its text, never as a link to the person’s page', () => {
    const editor = editorWith('');

    pasteIn(editor, {
      'text/plain': 'Ask @Sam Support, @Casey Client, @Wim and Fenna.',
      'text/html': [
        '<p>Ask <span data-mention="">@Sam Support</span>, ',
        `<a data-mention="" href="${PERSON_PAGE}">@Casey Client</a>, `,
        '<span data-mention="" data-mention-key="not-a-key">@Wim</span> and ',
        `<span data-mention="" data-mention-key="${SAM}">Fenna</span>.</p>`,
      ].join(''),
    });

    expect(writeMarkdown(editor)).toBe('Ask @Sam Support, @Casey Client, @Wim and Fenna.');
    expect(editor.view.dom.querySelector('a, [data-mention]')).toBeNull();
  });

  it('links a pasted address only when it’s a whole http or https address', () => {
    const editor = editorWith('');

    pasteIn(editor, {
      'text/plain': 'the docs, a request and this',
      'text/html':
        '<p><a href="https://adiutor.dev/docs">the docs</a>, <a href="/requests/12">a request</a> and <a href="javascript:alert(1)">this</a></p>',
    });

    expect(writeMarkdown(editor)).toBe('[the docs](https://adiutor.dev/docs), a request and this');
  });

  it('takes an image only when its Markdown is one image, and never loads one', () => {
    const editor = editorWith('');

    pasteIn(editor, {
      'text/plain': 'bold two images a picture',
      'text/html': [
        '<p><span data-written-image="" data-markdown="**bold**">bold</span> ',
        '<span data-written-image="" data-markdown="![a](https://adiutor.dev/a.png) ![b](https://adiutor.dev/b.png)">two images</span> ',
        '<img src="https://adiutor.dev/picture.png" alt="a picture"></p>',
      ].join(''),
    });

    expect(writeMarkdown(editor)).toBe('bold two images');
    expect(editor.view.dom.querySelector('img, [data-written-image], strong')).toBeNull();
  });
});

describe('links to the staff’s pages', () => {
  /** The page's own address, which the editor of a text the company reads is given. */
  const APP = window.location.origin;
  /** A user's page for the staff, as a browser copies a link to it: whole, with the user's ID. */
  const USER_PAGE = `${APP}/admin/users/019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b`;

  /**
   * Makes an editor for a text, with the extensions its field gives it.
   *
   * @param appUrl - Adiutor's address, for a text the company reads; `null` for an internal note;
   *   a function for a text whose readers change while it's written.
   * @param markdown - The text it starts with.
   * @returns The editor.
   */
  function fieldEditor(appUrl: string | null | (() => string | null), markdown = ''): Editor {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions(
        {
          /**
           * Labels an image.
           *
           * @param description - Its description.
           * @returns The label.
           */
          image: (description) => description,
          /**
           * Names a task's checkbox.
           *
           * @param task - The task.
           * @returns The name.
           */
          task: (task) => task,
          code: 'Code',
        },
        null,
        appUrl,
      ),
    });
    editors.push(editor);
    readMarkdown(editor, markdown);
    return editor;
  }

  /** An entry's author line as the staff see it, copied from a request's activity. */
  const AUTHOR_LINE = {
    'text/plain': 'Sam Support Adiutor Tests 2 hours ago',
    'text/html': `<p class="flex flex-wrap"><a class="font-medium wrap-anywhere" href="${USER_PAGE}">Sam Support</a> <span>Adiutor Tests</span> <time datetime="2026-11-22T08:00:00Z">2 hours ago</time></p>`,
  };

  it('pastes an entry’s author line in a reply as its text', () => {
    const editor = fieldEditor(APP);

    pasteIn(editor, AUTHOR_LINE);

    expect(writeMarkdown(editor)).toBe('Sam Support Adiutor Tests 2 hours ago');
    expect(editor.view.dom.querySelector('a')).toBeNull();
  });

  it('pastes a row of the list of users as its text, and keeps an ordinary link', () => {
    const editor = fieldEditor(APP);

    pasteIn(editor, {
      'text/plain': 'Casey Client casey@adiutor.test Adiutor Tests the docs',
      'text/html': [
        `<p><a href="${USER_PAGE}">Casey Client</a> casey@adiutor.test `,
        `<a href="${APP}/admin/companies/019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7c">Adiutor Tests</a> `,
        '<a href="https://adiutor.dev/docs">the docs</a></p>',
      ].join(''),
    });

    expect(writeMarkdown(editor)).toBe(
      'Casey Client casey@adiutor.test Adiutor Tests [the docs](https://adiutor.dev/docs)',
    );
  });

  it('keeps a link to a request, which isn’t a page for the staff', () => {
    const editor = fieldEditor(APP);

    pasteIn(editor, {
      'text/plain': 'AD-142',
      'text/html': `<p><a href="${APP}/requests/AD-142">AD-142</a></p>`,
    });

    expect(writeMarkdown(editor)).toBe(`[AD-142](${APP}/requests/AD-142)`);
  });

  it('reads such a link as its text, from Markdown and from a paste of Markdown', () => {
    const editor = fieldEditor(APP, `Ask [Sam Support](${USER_PAGE}).`);
    editor.commands.focus('end');

    paste(editor, { 'text/plain': ` And [Casey](${USER_PAGE}).` });

    expect(writeMarkdown(editor)).toBe('Ask Sam Support. And Casey.');
    expect(editor.view.dom.querySelector('a')).toBeNull();
  });

  it('never links the address itself: pasted over a selection, or set as a link', () => {
    const editor = fieldEditor(APP, 'Ask Sam about it.');
    // "Sam", after the paragraph's start and "Ask ".
    editor.commands.setTextSelection({ from: 5, to: 8 });

    expect(editor.commands.setLink({ href: USER_PAGE })).toBe(false);
    pasteIn(editor, { 'text/plain': USER_PAGE });

    expect(editor.getText()).toBe(`Ask ${USER_PAGE} about it.`);
    expect(editor.view.dom.querySelector('a')).toBeNull();
  });

  it('never links such a page hidden by a character reference in a link’s address', () => {
    const editor = fieldEditor(
      'https://adiutor.dev',
      'See [the user](https://sam&#x40;adiutor.dev/admin/users/1) now.',
    );

    expect(editor.view.dom.querySelector('a')).toBeNull();
    expect(editor.getText()).toBe('See the user now.');
  });

  it('never links such a page that only a browser would read past a backslash', () => {
    // The server renders the `\` as `%5C`, which leaves `evil.com%5C` as a user name before Adiutor.
    const editor = fieldEditor(
      'https://adiutor.dev',
      'See [the user](https://evil.com&bsol;@adiutor.dev/admin/users/1) now.',
    );

    expect(editor.view.dom.querySelector('a')).toBeNull();
  });

  it('links no address that saving or showing the text would take for such a page', () => {
    // Saving can't read `/100%` and takes it for one; the page renders `\` as `%5C`, a user name.
    const editor = fieldEditor(
      'https://adiutor.dev',
      'See [the total](https://adiutor.dev/100%) and https://evil.com\\@adiutor.dev/admin now.',
    );

    expect(editor.view.dom.querySelector('a')).toBeNull();
  });

  it('shows no image of such a page hidden by a character reference', () => {
    const editor = fieldEditor(
      'https://adiutor.dev',
      'See ![the user](https://sam&#x40;adiutor.dev/admin/users/1) now.',
    );

    expect(editor.view.dom.querySelector('[data-markdown]')).toBeNull();
    expect(editor.getText()).toBe('See the user now.');
  });

  it('never links a www. address of such a page, typed or read, on an Adiutor at www.', () => {
    const text = 'See www.adiutor.dev/admin/users and www.adiutor.dev/requests/AD-142 now.';
    const typed = fieldEditor('https://www.adiutor.dev');
    const read = fieldEditor('https://www.adiutor.dev', text);

    insertAsTyped(typed, text);

    expect(linkedAddresses(typed)).toEqual(['http://www.adiutor.dev/requests/AD-142']);
    expect(linkedAddresses(read)).toEqual(['http://www.adiutor.dev/requests/AD-142']);
  });

  it('keeps such a link in an internal note, which only the staff read', () => {
    const editor = fieldEditor(null);

    pasteIn(editor, AUTHOR_LINE);

    expect(writeMarkdown(editor)).toBe(`[Sam Support](${USER_PAGE}) Adiutor Tests 2 hours ago`);
  });

  it('follows the text’s readers when they change while it’s written, as a new internal request', () => {
    const own = followedAddress(APP);
    const editor = fieldEditor(own.get);

    // Becomes an internal request, which only the staff read.
    own.set(null);
    pasteIn(editor, AUTHOR_LINE);
    expect(writeMarkdown(editor)).toBe(`[Sam Support](${USER_PAGE}) Adiutor Tests 2 hours ago`);

    // A company's again: what's written stays, and a new link to such a page doesn't come in.
    own.set(APP);
    editor.commands.focus('end');
    paste(editor, { 'text/plain': ` And [Casey](${USER_PAGE}).` });
    expect(writeMarkdown(editor)).toBe(
      `[Sam Support](${USER_PAGE}) Adiutor Tests 2 hours ago And Casey.`,
    );
  });

  it('reads an image of such a page as its description, as when the text is saved', () => {
    const markdown = `See ![Sam](${USER_PAGE}), ![](${USER_PAGE})and ![the plan](https://adiutor.dev/plan.png).`;
    const reply = fieldEditor(APP, markdown);
    const note = fieldEditor(null, markdown);

    expect(writeMarkdown(reply)).toBe('See Sam, and ![the plan](https://adiutor.dev/plan.png).');
    expect(reply.view.dom.querySelectorAll('[data-written-image]')).toHaveLength(1);
    expect(writeMarkdown(note)).toBe(markdown);
  });
});
