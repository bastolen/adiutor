/**
 * @file Tests for the Markdown reader the editor gives Tiptap: marked, with
 * each reader extension added once.
 */
import { describe, expect, it } from 'vitest';

import editorMarked, { sharedMarked } from './editor-marked';

/** One reader extension or renderer of marked. */
type ReaderExtension = NonNullable<
  Parameters<typeof sharedMarked.use>[number]['extensions']
>[number];

/**
 * A reader extension that reads nothing, under a name of its own.
 *
 * @param name - Its name.
 * @returns The extension.
 */
const readsNothing = (name: string): ReaderExtension => ({
  name,
  level: 'inline',
  /**
   * Reads nothing.
   *
   * @returns Nothing, so marked reads on.
   */
  tokenizer: () => undefined,
});

/**
 * How many inline reader extensions the shared reader holds.
 *
 * @returns The number.
 */
const inlineCount = () => sharedMarked.defaults.extensions?.inline?.length ?? 0;

describe('editorMarked', () => {
  it('adds a reader extension once, however often it’s handed over', () => {
    const before = inlineCount();

    editorMarked.use({ extensions: [readsNothing('adiutorTestOnce')] });
    editorMarked.use({ extensions: [readsNothing('adiutorTestOnce')] });
    editorMarked.use(
      { extensions: [readsNothing('adiutorTestOnce')] },
      { extensions: [readsNothing('adiutorTestOther')] },
    );

    expect(inlineCount()).toBe(before + 2);
  });

  it('adds a renderer that shares a reader extension’s name', () => {
    editorMarked.use({ extensions: [readsNothing('adiutorTestRendered')] });
    editorMarked.use({
      extensions: [
        {
          name: 'adiutorTestRendered',
          /**
           * Writes the reader extension's piece as HTML.
           *
           * @returns The HTML.
           */
          renderer: () => '<span>Adiutor</span>',
        },
      ],
    });

    expect(sharedMarked.defaults.extensions?.renderers.adiutorTestRendered).toBeDefined();
  });

  it('passes the rest of marked through, and gives itself back from use()', () => {
    expect(editorMarked.defaults).toBe(sharedMarked.defaults);
    expect(editorMarked.Lexer).toBe(sharedMarked.Lexer);
    expect(editorMarked.use({})).toBe(editorMarked);
    expect(editorMarked.parseInline('**Adiutor**')).toBe('<strong>Adiutor</strong>');
  });
});
