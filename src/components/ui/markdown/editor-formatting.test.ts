/**
 * @file Tests for what the toolbar and the editor tell each other: what's on
 * at the cursor, and what each button does to the text.
 */
import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, it } from 'vitest';

import { editorExtensions, readMarkdown, writeMarkdown } from './editor-extensions';
import { format, formattingOf, hasCode, highlightCode } from './editor-formatting';

/** The editors made by a test, to take down after it. */
const editors: Editor[] = [];

/**
 * Makes an editor that holds a Markdown text, with the cursor in one of its words.
 *
 * @param markdown - The text.
 * @param word - The word to put the cursor in; the whole word is selected with `select`.
 * @param select - Whether to select the word instead of putting the cursor in it.
 * @returns The editor.
 */
function editorAt(markdown: string, word: string, select = false): Editor {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions({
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
    }),
  });
  editors.push(editor);
  readMarkdown(editor, markdown);
  let start: number | null = null;
  editor.state.doc.descendants((node, position) => {
    if (start === null && node.isText && node.text?.includes(word)) {
      start = position + node.text.indexOf(word);
    }
  });
  if (start === null) {
    throw new Error(`No "${word}" in the editor`);
  }
  editor.commands.setTextSelection(select ? { from: start, to: start + word.length } : start + 1);
  return editor;
}

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

describe('formattingOf', () => {
  it('finds nothing on in plain text', () => {
    const state = formattingOf(editorAt('plain text', 'plain'));

    expect(state).toEqual({
      bold: false,
      italic: false,
      strike: false,
      code: false,
      link: null,
      heading: 0,
      bulletList: false,
      orderedList: false,
      taskList: false,
      quote: false,
      codeBlock: false,
      codeLanguage: null,
      canNest: false,
      canLift: false,
    });
  });

  it('finds the marks and the link the cursor is in', () => {
    expect(formattingOf(editorAt('some ***both*** here', 'both'))).toMatchObject({
      bold: true,
      italic: true,
    });
    expect(formattingOf(editorAt('[the docs](https://adiutor.dev/docs)', 'docs')).link).toBe(
      'https://adiutor.dev/docs',
    );
  });

  it('finds the kind of block the cursor is in', () => {
    expect(formattingOf(editorAt('## Title', 'Title')).heading).toBe(2);
    expect(formattingOf(editorAt('> quoted', 'quoted')).quote).toBe(true);
    expect(formattingOf(editorAt('```\ncode\n```', 'code')).codeBlock).toBe(true);
    expect(formattingOf(editorAt('1. first', 'first')).orderedList).toBe(true);
    expect(formattingOf(editorAt('- [ ] todo', 'todo')).taskList).toBe(true);
  });

  it('finds the language the block of code at the cursor names', () => {
    expect(formattingOf(editorAt('```ts\ncode\n```', 'code')).codeLanguage).toBe('ts');
    expect(formattingOf(editorAt('```\ncode\n```', 'code')).codeLanguage).toBeNull();
    expect(formattingOf(editorAt('plain text', 'plain')).codeLanguage).toBeNull();
  });

  it('knows whether a list item can be nested or lifted', () => {
    expect(formattingOf(editorAt('- one\n- two', 'one'))).toMatchObject({
      bulletList: true,
      canNest: false,
      canLift: true,
    });
    expect(formattingOf(editorAt('- one\n- two', 'two')).canNest).toBe(true);
    expect(formattingOf(editorAt('- [ ] one\n- [ ] two', 'two')).canNest).toBe(true);
  });
});

describe('format', () => {
  it.each([
    ['bold', '**word**'],
    ['italic', '*word*'],
    ['strike', '~~word~~'],
    ['code', '`word`'],
  ] as const)('switches %s on for the selected text', (type, markdown) => {
    const editor = editorAt('a word here', 'word', true);

    format(editor, { type });

    expect(writeMarkdown(editor)).toBe(`a ${markdown} here`);
  });

  it('switches formatting off again', () => {
    const editor = editorAt('a **word** here', 'word', true);

    format(editor, { type: 'bold' });

    expect(writeMarkdown(editor)).toBe('a word here');
  });

  it.each([
    ['bulletList', '- text'],
    ['orderedList', '1. text'],
    ['taskList', '- [ ] text'],
    ['quote', '> text'],
    ['codeBlock', '```\ntext\n```'],
  ] as const)('makes the block at the cursor a %s', (type, markdown) => {
    const editor = editorAt('text', 'text');

    format(editor, { type });

    expect(writeMarkdown(editor)).toBe(markdown);
  });

  it('makes a block a heading, another heading, and normal text again', () => {
    const editor = editorAt('text', 'text');

    format(editor, { type: 'heading', level: 1 });
    expect(writeMarkdown(editor)).toBe('# text');
    format(editor, { type: 'heading', level: 3 });
    expect(writeMarkdown(editor)).toBe('### text');
    format(editor, { type: 'heading', level: 0 });
    expect(writeMarkdown(editor)).toBe('text');
  });

  it('nests a list item and lifts it out again', () => {
    const editor = editorAt('- one\n- two', 'two');

    format(editor, { type: 'nest' });
    expect(writeMarkdown(editor)).toBe('- one\n  - two');
    format(editor, { type: 'lift' });
    expect(writeMarkdown(editor)).toBe('- one\n- two');
  });

  it('nests a thing to do', () => {
    const editor = editorAt('- [ ] one\n- [ ] two', 'two');

    format(editor, { type: 'nest' });

    expect(writeMarkdown(editor)).toBe('- [ ] one\n  - [ ] two');
  });

  it('links the selected text', () => {
    const editor = editorAt('see the docs here', 'the docs', true);

    format(editor, { type: 'link', address: 'https://adiutor.dev/docs' });

    expect(writeMarkdown(editor)).toBe('see [the docs](https://adiutor.dev/docs) here');
  });

  it('adds the address itself as a link when nothing is selected', () => {
    const editor = editorAt('see  here', 'see');
    editor.commands.setTextSelection(5);

    format(editor, { type: 'link', address: 'https://adiutor.dev/docs' });

    expect(writeMarkdown(editor)).toBe(
      'see [https://adiutor.dev/docs](https://adiutor.dev/docs) here',
    );
  });

  it('changes and removes the whole link the cursor is in', () => {
    const editor = editorAt('see [the docs](https://adiutor.dev/old) here', 'docs');

    format(editor, { type: 'link', address: 'https://adiutor.dev/new' });
    expect(writeMarkdown(editor)).toBe('see [the docs](https://adiutor.dev/new) here');

    format(editor, { type: 'link', address: null });
    expect(writeMarkdown(editor)).toBe('see the docs here');
  });
});

describe('putting a text in (a saved reply)', () => {
  it('puts formatted Markdown in place of the selection, joined to its line', () => {
    const editor = editorAt('Dear NAME, see below', 'NAME', true);

    format(editor, { type: 'insert', markdown: '**Pat** and *Sam*' });

    expect(writeMarkdown(editor)).toBe('Dear **Pat** and *Sam*, see below');
  });

  it('puts blocks in as blocks', () => {
    const editor = editorAt('NAME', 'NAME', true);

    format(editor, { type: 'insert', markdown: 'Hi Pat,\n\n- one\n- two\n\nThanks' });

    expect(writeMarkdown(editor)).toBe('Hi Pat,\n\n- one\n- two\n\nThanks');
  });

  it('keeps a filled-in name as written', () => {
    const editor = editorAt('NAME', 'NAME', true);

    format(editor, { type: 'insert', markdown: String.raw`Hi \*Pat\* \[ops\], about AD\-42` });

    expect(editor.getText()).toBe('Hi *Pat* [ops], about AD-42');
  });

  it('puts the characters in as they’re written in a block of code', () => {
    const editor = editorAt('```\nlet NAME\n```', 'NAME', true);

    format(editor, { type: 'insert', markdown: '**x**' });

    expect(writeMarkdown(editor)).toBe('```\nlet **x**\n```');
  });

  it('is taken out again by one undo', () => {
    const editor = editorAt('Dear NAME', 'NAME', true);

    format(editor, { type: 'insert', markdown: 'Hi,\n\nthanks' });
    editor.commands.undo();

    expect(writeMarkdown(editor)).toBe('Dear NAME');
  });

  it('does nothing with an empty text', () => {
    const editor = editorAt('Dear NAME', 'NAME', true);

    format(editor, { type: 'insert', markdown: '' });

    expect(writeMarkdown(editor)).toBe('Dear NAME');
  });
});

describe('the language of a block of code', () => {
  it('is set and taken off from the toolbar', () => {
    const editor = editorAt('```\nprint(1)\n```', 'print');

    format(editor, { type: 'codeLanguage', language: 'python' });
    expect(writeMarkdown(editor)).toBe('```python\nprint(1)\n```');

    format(editor, { type: 'codeLanguage', language: null });
    expect(writeMarkdown(editor)).toBe('```\nprint(1)\n```');
  });
});

describe('hasCode', () => {
  it('finds a block of code anywhere in the text, and none in a text without', () => {
    expect(hasCode(editorAt('text\n\n> ```\n> quoted code\n> ```', 'text'))).toBe(true);
    expect(hasCode(editorAt('text with `code` in a sentence', 'text'))).toBe(false);
  });
});

describe('highlightCode', () => {
  it('looks at the code again without changing the text or adding a step to undo', async () => {
    // (That the code is then coloured shows in the editor itself: `editor.test.tsx`.)
    const editor = editorAt('```ts\nconst a = 1;\n```\n\n```\nconst b = 2;\n```', 'const a');
    const before = writeMarkdown(editor);

    await highlightCode(editor);

    expect(writeMarkdown(editor)).toBe(before);
    expect(editor.can().undo()).toBe(false);
  });
});
