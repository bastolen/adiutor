/**
 * @file Tests for reading and writing a block of code as the server reads
 * it: its fences, indented code, its language and its info string, each
 * compared with what `MarkdownText` shows.
 */
import { render } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import cpuTimeOf from '../../../../tests/cpu-time';
import {
  codeFence,
  codeLanguageOf,
  FENCE_BEFORE_LINE_END,
  fencedCodeAt,
  indentedCodeAt,
  writtenCodeBlock,
} from './editor-code-fences';
import MarkdownText from './markdown-text';

// What the server shows is compared with Adiutor's own address, whose staff pages a text doesn't link to.
vi.mock('@/lib/env', () => ({ appUrl: 'https://adiutor.dev' }));

/**
 * The first block of code the server shows of a text.
 *
 * @param markdown - The text.
 * @returns Its code (without the line end HTML writes after it) and its language, or `null`.
 */
function shownBlock(markdown: string): { code: string; language: string | null } | null {
  const { container, unmount } = render(
    createElement(MarkdownText, { text: markdown, id: 'text', fallback: null }),
  );
  const code = container.querySelector('pre code');
  const block =
    code === null
      ? null
      : {
          code: (code.textContent ?? '').replace(/\n$/, ''),
          language: /(?:^|\s)language-(\S+)/.exec(code.className)?.[1] ?? null,
        };
  unmount();
  return block;
}

describe('fencedCodeAt', () => {
  it.each([
    ['a tilde fence', '  ~~~js\n  x\n    y\n z\n  ~~~', 'x\n  y\nz'],
    ['a line indented less than a backtick fence', '  ```\n x\n  ```', 'x'],
    ['a tab under a fence of three spaces', '   ```\n\tx\n   ```', ' x'],
    ['a tab under a tilde fence of two spaces', '  ~~~\n\tx\n  ~~~', '  x'],
    ['a no-break space, which is code', '  ```\n   x\n  ```', ' x'],
    ['a block that isn’t closed', '  ```\n  x\n  y', 'x\ny'],
    ['a closing fence followed by other marks of a fence', '```\na\n```~\nb\n```', 'a\n```~\nb'],
    ['a closing fence followed by a tab', '```\na\n```\t\nb', 'a'],
    ['a longer closing fence', '```\na\n`````\nb', 'a'],
    ['a shorter closing fence', '````\na\n```\nb\n````', 'a\n```\nb'],
    ['a closing fence of the other mark', '~~~\na\n```\nb\n~~~', 'a\n```\nb'],
    ['a closing fence indented by four spaces', '```\na\n    ```\nb\n```', 'a\n    ```\nb'],
    ['a closing fence followed by words', '```\na\n``` b\nc\n```', 'a\n``` b\nc'],
  ])('reads the code of %s as the server does', (_what, markdown, code) => {
    expect(fencedCodeAt(markdown)?.code).toBe(code);
    expect(shownBlock(markdown)?.code).toBe(code);
  });

  it('ends a block that isn’t closed at the text’s end, a line break there only ending its line', () => {
    expect(fencedCodeAt('```\na\n')?.code).toBe('a');
    expect(fencedCodeAt('```\na\n\n')?.code).toBe('a\n');
    expect(shownBlock('```\na\n')?.code).toBe('a');
    expect(shownBlock('> ```\n> a\n>')?.code).toBe('a');
    expect(shownBlock('> ```\n> a\n>\nb')?.code).toBe('a');
    // In a list item with another after it, a line break at the end is a blank line.
    expect(fencedCodeAt('```\na\n', true)?.code).toBe('a\n');
    expect(shownBlock('- ```\n  a\n\n- b')?.code).toBe('a\n');
  });

  it('reads a long run of spaces and tabs after a fence in no time', () => {
    const { result: block, ms } = cpuTimeOf(() =>
      fencedCodeAt(`\`\`\`x${' \t'.repeat(20_000)}y\ncode`),
    );

    expect(ms).toBeLessThan(100);
    expect(block?.info).toBe(`x${' \t'.repeat(20_000)}y`);
  });

  it('ends the block at its closing fence, and keeps the info string as written', () => {
    expect(fencedCodeAt('```  js {1-3}\t\nx\n```\t\nb')).toEqual({
      raw: '```  js {1-3}\t\nx\n```\t',
      info: 'js {1-3}',
      code: 'x',
    });
    // A no-break space is part of the info string.
    expect(fencedCodeAt('```js \nx\n```')?.info).toBe('js ');
  });

  it.each([
    ['backticks with a backtick after them', '```a`b\nx\n```'],
    ['four spaces before the fence', '    ```\nx\n```'],
    ['a tab before the fence', '\t```\nx\n```'],
    ['two backticks', '``\nx\n``'],
  ])('reads no block where %s', (_what, markdown) => {
    expect(fencedCodeAt(markdown)).toBeNull();
    expect(shownBlock(markdown)?.code).not.toBe('x');
  });
});

describe('indentedCodeAt', () => {
  it.each([
    ['a tab after spaces on a later line', '    x\n  \tz', 'x\nz'],
    ['a tab beyond the four columns', '    x\n \t\tz', 'x\n\tz'],
    ['a blank line indented further at its end', '    x\n      \n\ny', 'x\n  '],
    ['blank lines inside it', '    x\n\n    y', 'x\n\ny'],
    ['a blank line indented as far after an empty one', '    x\n\n    \n\ny', 'x\n'],
    ['a blank line indented as far at its end', '    x\n    \ny', 'x'],
  ])('reads %s as the server does', (_what, markdown, code) => {
    expect(indentedCodeAt(markdown)?.code).toBe(code);
    expect(shownBlock(markdown)?.code).toBe(code);
  });

  it('reads many empty lines in no time', () => {
    const { result: block, ms } = cpuTimeOf(() =>
      indentedCodeAt(`    x${'\n'.repeat(40_000)}    y`),
    );

    expect(ms).toBeLessThan(500);
    expect(block?.code).toHaveLength(40_002);
  });

  it('takes the blank lines after it, and leaves what follows', () => {
    expect(indentedCodeAt('    x\n\n  \ny')).toEqual({ raw: '    x\n\n  \n', code: 'x' });
  });

  it.each([
    ['three spaces', '   x'],
    ['a blank line first', '\n    x'],
  ])('reads none after %s', (_what, markdown) => {
    expect(indentedCodeAt(markdown)).toBeNull();
  });
});

describe('FENCE_BEFORE_LINE_END', () => {
  it('finds a fence on the text’s last line too', () => {
    const fence = new RegExp(`^${FENCE_BEFORE_LINE_END}`);

    expect(fence.test('```')).toBe(true);
    expect(fence.test('~~~sh')).toBe(true);
    expect(fence.test('```\nx')).toBe(true);
    expect(fence.test('```a`b')).toBe(false);
    expect(shownBlock('Run:\n```')?.code).toBe('');
  });
});

describe('codeLanguageOf', () => {
  it.each([
    ['js', 'js'],
    ['js {1-3}', 'js'],
    ['c&plus;&plus;', 'c++'],
    ['ts&#x20;js', 'ts'],
    ['ts&#x9;js', 'ts'],
    ['ts&nbsp;js', 'ts'],
    ['ts js', 'ts'],
    ['js\\{', 'js{'],
    ['&amp;lt;', '&lt;'],
    ['&#x20;ts', null],
    [' ts', null],
  ])('takes the language of `%s` as the server does', (info, language) => {
    expect(codeLanguageOf(info)).toBe(language);
    expect(shownBlock(`\`\`\`${info}\nx\n\`\`\``)?.language ?? null).toBe(language);
  });

  it('takes a backtick from a tilde fence’s info string, and none from no info string', () => {
    expect(codeLanguageOf('a&#96;b c`d')).toBe('a`b');
    expect(shownBlock('~~~a&#96;b c`d\nx\n~~~')?.language).toBe('a`b');
    expect(codeLanguageOf(null)).toBeNull();
    expect(codeLanguageOf('')).toBeNull();
  });
});

describe('codeFence', () => {
  it.each([
    ['plain code', 'const a = 1;', '```'],
    ['code with backticks inside a line', 'say ``` and `x` mid-line', '```'],
    ['a line of three backticks', 'a\n```\nb', '````'],
    ['an indented line of four backticks', 'a\n   ````js', '`````'],
    ['backticks after a tab, which may close a fence in a list item', 'a\n\t```', '````'],
    ['backticks after a tab and spaces', 'a\n\t  ```', '````'],
  ])('fences %s so no line of it ends the block', (_what, code, fence) => {
    expect(codeFence(code)).toBe(fence);
    expect(codeFence(code.replaceAll('`', '~'), '~')).toBe(fence.replaceAll('`', '~'));
  });

  it('isn’t ended by four spaces and backticks, which are code to Markdown', () => {
    expect(codeFence('    ```')).toBe('```');
  });
});

describe('writtenCodeBlock', () => {
  it('writes the language after the fence', () => {
    expect(writtenCodeBlock('x', 'ts')).toBe('```ts\nx\n```');
  });

  it('fences a block whose language holds a backtick with tildes, which can hold it', () => {
    expect(writtenCodeBlock('x\n~~~', 'a`b')).toBe('~~~~a`b\nx\n~~~\n~~~~');
  });

  it('writes an empty block as an empty line between its fences', () => {
    expect(writtenCodeBlock('', null)).toBe('```\n\n```');
  });

  it('writes the info string as it was read while it names the block’s language', () => {
    expect(writtenCodeBlock('x', 'js', 'js {1-3}')).toBe('```js {1-3}\nx\n```');
    expect(writtenCodeBlock('x', 'c++', 'c&plus;&plus;')).toBe('```c&plus;&plus;\nx\n```');
    expect(writtenCodeBlock('x', null, '&#x20;js')).toBe('```&#x20;js\nx\n```');
    expect(writtenCodeBlock('x', 'sh', 'sh `a`')).toBe('~~~sh `a`\nx\n~~~');
  });

  it('writes a new language with what followed the old one, and nothing once it’s taken off', () => {
    expect(writtenCodeBlock('x', 'ts', 'js {1-3}')).toBe('```ts {1-3}\nx\n```');
    expect(writtenCodeBlock('x', 'ts', 'c&plus;&plus;')).toBe('```ts\nx\n```');
    expect(writtenCodeBlock('x', null, 'js {1-3}')).toBe('```\nx\n```');
  });

  it('writes a language so it reads back as itself', () => {
    const written = writtenCodeBlock('x', '~a\\b&lt;', null);

    expect(written).toBe('```~a\\\\b&amp;lt;\nx\n```');
    expect(shownBlock(written)?.language).toBe('~a\\b&lt;');
  });

  it('writes an info string that starts with the fence’s mark after a space', () => {
    const written = writtenCodeBlock('x', '~a`b', '~a`b');

    expect(written).toBe('~~~ ~a`b\nx\n~~~');
    expect(shownBlock(written)).toEqual({ code: 'x', language: '~a`b' });
  });

  it('never writes an info string or a language with a line break, which would end the fence', () => {
    expect(writtenCodeBlock('a', null, 'x\n```\n# H')).toBe('```\na\n```');
    expect(writtenCodeBlock('a', 'js', 'js\r# H')).toBe('```js\na\n```');
    expect(writtenCodeBlock('a', 'js\n# H', null)).toBe('```js\na\n```');
  });
});
