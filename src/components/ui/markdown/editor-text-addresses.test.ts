/**
 * @file Tests for which addresses stay text once a text is saved: those read
 * as text and those whose link was taken off, never one that was typed and
 * isn't linked yet. What readers get is what the server shows of what's
 * written.
 */
import { render } from '@testing-library/react';
import { closeHistory } from '@tiptap/pm/history';
import { Editor } from '@tiptap/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import cpuTimeOf from '../../../../tests/cpu-time';
import { shownText } from '../../../../tests/ui/link-reading';
import { editorExtensions, readMarkdown, writeMarkdown } from './editor-extensions';
import { markWrittenBetween } from './editor-text-addresses';
import MarkdownText from './markdown-text';

vi.mock('@/lib/env', () => ({ appUrl: 'https://adiutor.dev' }));

/** The address most tests are about. */
const DOCS = 'https://adiutor.dev/docs';

/** The editors made by a test, to take down after it. */
const editors: Editor[] = [];

/**
 * Makes an editor that holds a Markdown text.
 *
 * @param markdown - The text.
 * @param appUrl - Adiutor's own address, in a text the company reads.
 * @returns The editor.
 */
function editorWith(markdown = '', appUrl: string | null = null): Editor {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions(
      {
        /**
         * Labels an image.
         *
         * @returns The label.
         */
        image: () => 'Image',
        /**
         * Names a task's checkbox.
         *
         * @returns The name.
         */
        task: () => 'Task',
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

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

/**
 * Types text into an editor where its cursor is, one character at a time.
 *
 * @param editor - The editor.
 * @param text - The text.
 */
function type(editor: Editor, text: string) {
  [...text].forEach((character) => {
    editor.view.dispatch(editor.state.tr.insertText(character));
  });
}

/**
 * Puts text into an editor at once, as dictation and autofill do.
 *
 * @param editor - The editor.
 * @param text - The text.
 */
const putIn = (editor: Editor, text: string) => {
  editor.view.dispatch(editor.state.tr.insertText(text));
};

/**
 * Starts a new step for undoing, as a pause in the typing does.
 *
 * @param editor - The editor.
 */
const pause = (editor: Editor) => {
  editor.view.dispatch(closeHistory(editor.state.tr));
};

/**
 * Takes the links off everything in an editor.
 *
 * @param editor - The editor.
 */
const takeLinksOff = (editor: Editor) => {
  editor.chain().selectAll().unsetLink().run();
};

/**
 * Puts the cursor right after a piece of an editor's text.
 *
 * @param editor - The editor, with one paragraph.
 * @param text - The piece.
 */
const putCursorAfter = (editor: Editor, text: string) => {
  editor.commands.setTextSelection(editor.getText().indexOf(text) + text.length + 1);
};

/**
 * The addresses the links in an element go to, as a browser reads them.
 *
 * @param element - The element.
 * @returns Each link's address, in order.
 */
const linksIn = (element: Element) =>
  [...element.querySelectorAll('a[href]')].map(
    (link) => new URL(link.getAttribute('href') ?? '').href,
  );

/**
 * The words an element shows, without the spaces between them, as a new
 * block or line has none of its own in the editor.
 *
 * @param element - The element.
 * @returns The words.
 */
const wordsIn = (element: Element) => shownText(element).replace(/\s/g, '');

/**
 * The addresses readers get links to once what an editor holds is saved:
 * the same when it's read again (as after a refused submit) and saved once
 * more.
 *
 * @param editor - The editor.
 * @returns Each link's address, in order.
 */
function readersLinks(editor: Editor): string[] {
  const saved = writeMarkdown(editor);
  const [links, again] = [saved, writeMarkdown(editorWith(saved))].map((text) => {
    const { container, unmount } = render(
      createElement(MarkdownText, { text, id: 'text', fallback: null }),
    );
    const found = linksIn(container);
    // Whatever is done to keep an address text or make it a link, readers see the same words.
    expect(wordsIn(container)).toBe(wordsIn(editor.view.dom));
    unmount();
    return found;
  });
  expect(again).toEqual(links);
  return links ?? [];
}

describe('an address someone typed', () => {
  it.each<[how: string, act: (editor: Editor) => void, links: string[]]>([
    ['with nothing after it', (editor) => type(editor, `See ${DOCS}`), [DOCS]],
    [
      'as www., with nothing after it',
      (editor) => type(editor, 'See www.adiutor.dev'),
      ['http://www.adiutor.dev/'],
    ],
    ['with a full stop after it', (editor) => type(editor, `See ${DOCS}.`), [DOCS]],
    ['with a space after it', (editor) => type(editor, `See ${DOCS} now`), [DOCS]],
    [
      'before a new paragraph',
      (editor) => {
        type(editor, `See ${DOCS}`);
        editor.commands.splitBlock();
        type(editor, 'now');
      },
      [DOCS],
    ],
    [
      'before a line break',
      (editor) => {
        type(editor, `See ${DOCS}`);
        editor.commands.setHardBreak();
        type(editor, 'now');
      },
      [DOCS],
    ],
    ['put in at once', (editor) => putIn(editor, `See ${DOCS} for the manual.`), [DOCS]],
    [
      'put in at once with a space at its end',
      (editor) => putIn(editor, `See ${DOCS} for https://adiutor.dev/b `),
      [DOCS, 'https://adiutor.dev/b'],
    ],
    [
      'with the words before it typed later',
      (editor) => {
        type(editor, DOCS);
        editor.commands.setTextSelection(1);
        type(editor, 'See ');
      },
      [DOCS],
    ],
    [
      'alone in an item',
      (editor) => {
        editor.commands.toggleBulletList();
        type(editor, DOCS);
      },
      [DOCS],
    ],
    [
      'in a heading',
      (editor) => {
        editor.commands.toggleHeading({ level: 2 });
        type(editor, ` See ${DOCS}\u00a0`);
      },
      [DOCS],
    ],
    [
      'in bold, put in at once',
      (editor) => {
        editor.commands.toggleBold();
        putIn(editor, DOCS);
      },
      [DOCS],
    ],
    [
      'that a space is put in later',
      (editor) => {
        type(editor, `${DOCS}now`);
        putCursorAfter(editor, DOCS);
        type(editor, ' ');
      },
      [DOCS],
    ],
    [
      'with characters Markdown would take',
      (editor) => type(editor, `See ${DOCS}/my_page?a=1&b=2*3`),
      [`${DOCS}/my_page?a=1&b=2*3`],
    ],
    [
      'with such characters and an exclamation mark before it',
      (editor) => type(editor, `!${DOCS}/my_page.`),
      [`${DOCS}/my_page`],
    ],
    [
      'that goes on in bold',
      (editor) => {
        type(editor, 'See https://adiutor.dev/');
        editor.commands.toggleBold();
        type(editor, 'docs');
      },
      [DOCS],
    ],
    [
      'right before code',
      (editor) => {
        type(editor, `See ${DOCS}`);
        editor.commands.toggleCode();
        type(editor, 'x');
      },
      [DOCS],
    ],
  ])('is a link for readers %s', (_how, act, links) => {
    const editor = editorWith();
    act(editor);

    expect(readersLinks(editor)).toEqual(links);
  });

  it('is written as it is, without a link, where that gives readers the link', () => {
    const editor = editorWith();
    type(editor, `See ${DOCS}.`);

    expect(writeMarkdown(editor)).toBe(`See ${DOCS}.`);
  });

  it('is written with a link where the characters Markdown would take would be in it', () => {
    const editor = editorWith();
    type(editor, 'See www.adiutor.dev/my_page');

    expect(writeMarkdown(editor)).toBe(
      'See [www.adiutor.dev/my\\_page](http://www.adiutor.dev/my_page)',
    );
  });

  it('stays text where the server would link it only because of how it’s written', () => {
    const editor = editorWith();
    type(editor, 'See www.a_b.c');

    expect(writeMarkdown(editor)).toBe('See www\\.a\\_b.c');
    expect(readersLinks(editor)).toEqual([]);
  });

  it('is no address inside an email address, typed or read', () => {
    const typed = editorWith();
    type(typed, 'Ask x@adiutor.dev-.www.intranet*');
    const read = editorWith('Ask x@adiutor.dev-.www.intranet*');

    expect(writeMarkdown(typed)).toBe('Ask x@adiutor.dev-.www.intranet\\*');
    expect(writeMarkdown(read)).toBe('Ask x@adiutor.dev-.www.intranet\\*');
    expect(readersLinks(read)).toEqual([]);
  });

  it('is written as it is when it’s a page for the staff, which the server never links', () => {
    const editor = editorWith('', 'https://adiutor.dev');
    type(editor, 'See https://adiutor.dev/admin/users');

    expect(writeMarkdown(editor)).toBe('See https://adiutor.dev/admin/users');
    expect(readersLinks(editor)).toEqual([]);
  });

  it('is never written as a link when it’s a page for the staff', () => {
    const editor = editorWith('', 'https://adiutor.dev');
    type(editor, 'See https://adiutor.dev/admin/users?sort=last_seen');

    expect(writeMarkdown(editor)).toBe('See https\\://adiutor.dev/admin/users?sort=last\\_seen');
    expect(readersLinks(editor)).toEqual([]);
  });

  it('is a link for readers after the typing that went on with it is undone', () => {
    const editor = editorWith();
    type(editor, 'See https://adiutor.dev');
    pause(editor);
    type(editor, '/docs now');
    expect(linksIn(editor.view.dom)).toEqual([DOCS]);

    editor.commands.undo();

    // Undoing takes off the link too, but nobody meant the address to be text.
    expect(editor.getText()).toBe('See https://adiutor.dev');
    expect(readersLinks(editor)).toEqual(['https://adiutor.dev/']);
  });

  it('is a link for readers when the editor itself takes off a link to no whole address', () => {
    const editor = editorWith();
    type(editor, `See ${DOCS}`);
    const link = editor.schema.marks.link?.create({ href: 'ftp://adiutor.dev/docs' });

    editor.view.dispatch(editor.state.tr.addMark(5, 5 + DOCS.length, link ?? expect.fail()));

    expect(linksIn(editor.view.dom)).toEqual([]);
    expect(readersLinks(editor)).toEqual([DOCS]);
  });
});

describe('an address that was read as text', () => {
  it.each([
    ['in a link to nothing', `See [${DOCS}]() now`],
    ['after a [ that stays open', 'See [the page http://intranet now'],
    ['with a backslash in it', 'See http\\://intranet now'],
    ['in a link to nothing, in a list', `- See [${DOCS}]()`],
    ['partly in bold', 'See [https://adiutor.dev/**docs**]()'],
  ])('stays text for readers: %s', (_where, markdown) => {
    expect(readersLinks(editorWith(markdown))).toEqual([]);
  });

  it('stays text as the rest of the text is written on', () => {
    const editor = editorWith(`See [${DOCS}]() now`);
    editor.commands.focus('end');
    type(editor, ' or www.adiutor.dev');

    expect(readersLinks(editor)).toEqual(['http://www.adiutor.dev/']);
  });
});

describe('an address whose link was taken off', () => {
  it('stays text with a character in it that nobody can see, which isn’t saved', () => {
    const editor = editorWith();
    const marks = [{ type: 'link', attrs: { href: DOCS } }];
    editor.commands.setContent({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: `${DOCS}\u200E`, marks }] }],
    });

    takeLinksOff(editor);

    expect(writeMarkdown(editor)).toBe(`[${DOCS}]()`);
  });

  it('stays text for readers, with whatever is typed after it but the rest of an address', () => {
    const editor = editorWith(`See ${DOCS}`);
    takeLinksOff(editor);
    expect(writeMarkdown(editor)).toBe(`See [${DOCS}]()`);

    editor.commands.focus('end');
    type(editor, '.');
    expect(readersLinks(editor)).toEqual([]);

    // A space links an address that was just typed.
    type(editor, ' And now');
    expect(linksIn(editor.view.dom)).toEqual([]);
    expect(readersLinks(editor)).toEqual([]);
  });

  it('stays text when only its own link is taken off, beside one that stays', () => {
    const editor = editorWith(`See ${DOCS} and https://adiutor.dev/b`);
    putCursorAfter(editor, 'https://adiutor.dev/do');
    editor.chain().extendMarkRange('link').unsetLink().run();

    expect(readersLinks(editor)).toEqual(['https://adiutor.dev/b']);
  });

  it('is a link again once that’s undone, and text once it’s redone', () => {
    const editor = editorWith(`See ${DOCS} now`);
    takeLinksOff(editor);
    expect(readersLinks(editor)).toEqual([]);

    editor.commands.undo();
    expect(linksIn(editor.view.dom)).toEqual([DOCS]);
    expect(readersLinks(editor)).toEqual([DOCS]);

    editor.commands.redo();
    expect(linksIn(editor.view.dom)).toEqual([]);
    expect(readersLinks(editor)).toEqual([]);
  });

  it('is text once the link it got as it was typed is undone, and a link once that’s redone', () => {
    const editor = editorWith();
    type(editor, `See ${DOCS}`);
    pause(editor);
    type(editor, ' ');
    expect(linksIn(editor.view.dom)).toEqual([DOCS]);

    editor.commands.undo();
    expect(linksIn(editor.view.dom)).toEqual([]);
    expect(readersLinks(editor)).toEqual([]);

    editor.commands.redo();
    expect(linksIn(editor.view.dom)).toEqual([DOCS]);
    expect(readersLinks(editor)).toEqual([DOCS]);

    editor.commands.undo();
    type(editor, ' now');
    expect(linksIn(editor.view.dom)).toEqual([]);
    expect(readersLinks(editor)).toEqual([]);
  });

  it('stays text when it’s deleted and that’s undone', () => {
    const editor = editorWith(`See ${DOCS} now`);
    takeLinksOff(editor);
    pause(editor);
    editor.commands.deleteRange({ from: 2, to: 20 });
    editor.commands.undo();

    expect(editor.getText()).toBe(`See ${DOCS} now`);
    expect(readersLinks(editor)).toEqual([]);
  });

  it('stays text as its paragraph is split around it and joined again', () => {
    const editor = editorWith(`See ${DOCS} now`);
    takeLinksOff(editor);
    putCursorAfter(editor, 'See ');
    editor.commands.splitBlock();
    expect(readersLinks(editor)).toEqual([]);
    editor.commands.joinBackward();
    expect(readersLinks(editor)).toEqual([]);

    putCursorAfter(editor, DOCS);
    editor.commands.splitBlock();
    expect(readersLinks(editor)).toEqual([]);
    editor.commands.joinBackward();
    expect(readersLinks(editor)).toEqual([]);
  });

  it('counts as typed once its paragraph is split inside it, until that’s undone', () => {
    const editor = editorWith(`See ${DOCS} now`);
    takeLinksOff(editor);
    pause(editor);
    putCursorAfter(editor, 'https://adiutor.dev');
    editor.commands.splitBlock();
    // The address before a new paragraph links, as one that was typed does.
    expect(linksIn(editor.view.dom)).toEqual(['https://adiutor.dev/']);
    expect(readersLinks(editor)).toEqual(['https://adiutor.dev/']);

    editor.commands.undo();
    expect(editor.getText()).toBe(`See ${DOCS} now`);
    expect(readersLinks(editor)).toEqual([]);
  });

  it.each([
    ['inside it', 'https://adiutor.dev/', 'new-', 'https://adiutor.dev/new-docs'],
    ['at its end', DOCS, '/new', `${DOCS}/new`],
  ])(
    'counts as typed once something is typed %s, until that’s undone',
    (_where, after, typed, link) => {
      const editor = editorWith(`See ${DOCS} now`);
      takeLinksOff(editor);
      pause(editor);
      putCursorAfter(editor, after);
      type(editor, typed);
      expect(readersLinks(editor)).toEqual([link]);

      editor.commands.undo();
      expect(editor.getText()).toBe(`See ${DOCS} now`);
      expect(readersLinks(editor)).toEqual([]);
    },
  );

  it('is text again when it’s changed, links and has that link taken off too', () => {
    const editor = editorWith('See www.adiutor.dev now');
    takeLinksOff(editor);
    putCursorAfter(editor, 'www.adiutor.dev');
    type(editor, '/docs ');
    expect(linksIn(editor.view.dom)).toEqual(['http://www.adiutor.dev/docs']);

    takeLinksOff(editor);
    expect(readersLinks(editor)).toEqual([]);
  });

  it('counts as typed once it’s part of another address', () => {
    const editor = editorWith('See www.adiutor.dev now');
    takeLinksOff(editor);
    putCursorAfter(editor, 'See ');
    type(editor, 'https://adiutor.dev/?to=');

    expect(readersLinks(editor)).toEqual(['https://adiutor.dev/?to=www.adiutor.dev']);
  });

  it('stays text when a part of it is made bold, or all of it', () => {
    const editor = editorWith(`See ${DOCS} now`);
    takeLinksOff(editor);
    const end = `See ${DOCS}`.length + 1;
    editor
      .chain()
      .setTextSelection({ from: end - 'docs'.length, to: end })
      .toggleBold()
      .run();
    expect(writeMarkdown(editor)).toContain('**docs**');
    expect(readersLinks(editor)).toEqual([]);

    editor.chain().selectAll().setBold().run();
    expect(readersLinks(editor)).toEqual([]);
  });

  it('is a link again when a link is put on it', () => {
    const editor = editorWith(`See ${DOCS} now`);
    takeLinksOff(editor);
    editor.chain().selectAll().setLink({ href: 'https://adiutor.dev/b' }).run();

    expect(readersLinks(editor)).toEqual(['https://adiutor.dev/b']);
  });

  it('shows nothing of the note on it, and leaves it out of what’s copied', () => {
    const editor = editorWith(`See ${DOCS} now`);
    takeLinksOff(editor);

    expect(editor.getHTML()).not.toContain('address');
    expect(editor.view.dom.querySelector('a, [class*="link"]')).toBeNull();
  });
});

describe('writing long texts', () => {
  it.each([
    ['addresses', 'https://adiutor.dev/a '],
    ['addresses with a bracket', 'www.a['],
    ['brackets and addresses', '[www.'],
    ['addresses between two spaces', 'www.a  '],
    ['addresses with an underscore', 'https://adiutor.dev/a_b '],
    ['one address that goes on', 'https://a/'],
  ])('takes time in step with their length: %s', (_what, piece) => {
    const text = piece.repeat(Math.ceil(40_000 / piece.length));
    const editor = editorWith();
    putIn(editor, text);
    const { ms } = cpuTimeOf(() => writeMarkdown(editor));

    // Written at every key press: a text ten times as long as any request's is still written in a moment.
    expect(ms).toBeLessThan(1500);
  });
});

describe('markWrittenBetween', () => {
  const BOLD = { type: 'bold' };
  const ITALIC = { type: 'italic' };
  const CODE = { type: 'code' };
  const NOTE = { type: 'textAddress', attrs: { address: DOCS } };
  /**
   * A piece of text.
   *
   * @param marks - Its marks.
   * @returns The piece, as the editor's JSON.
   */
  const piece = (...marks: { type: string; attrs?: Record<string, string> }[]) => ({
    type: 'text',
    text: 'a',
    marks,
  });

  it.each([
    ['where bold starts', piece(), piece(BOLD), '*'],
    ['where bold ends', piece(BOLD), piece(), '*'],
    ['where strikethrough starts in bold', piece(BOLD), piece(BOLD, { type: 'strike' }), '~'],
    ['where code ends and italics start', piece(CODE), piece(ITALIC), '*'],
    ['where code ends', piece(CODE), piece(), '`'],
    [
      'between two links',
      piece({ type: 'link', attrs: { href: 'https://adiutor.dev/a' } }),
      piece({ type: 'link', attrs: { href: 'https://adiutor.dev/b' } }),
      undefined,
    ],
    ['at a note', piece(BOLD), piece(BOLD, NOTE), undefined],
    ['where a note ends and bold starts', piece(NOTE), piece(BOLD), '*'],
    ['where nothing changes', piece(BOLD), piece(BOLD), undefined],
    ['with nothing before', undefined, piece(BOLD), '*'],
  ])('gives the character %s', (_where, before, after, character) => {
    expect(markWrittenBetween(before, after)).toBe(character);
  });
});
