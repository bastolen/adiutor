/**
 * @file Tests for reading and writing a block of code's fences as the server reads them.
 */
import { describe, expect, it } from 'vitest';

import { codeAsRead, codeFence, writtenCodeBlock } from './editor-code-fences';

describe('codeAsRead', () => {
  it.each([
    ['a tilde fence', '  ~~~js\n  x\n    y\n z\n  ~~~', '  x\n    y\n z', 'x\n  y\nz'],
    ['a line indented less than a backtick fence', '  ```\n x\n  ```', ' x', 'x'],
    ['a tab under a fence of three spaces', '   ```\n\tx\n   ```', '\tx', ' x'],
    ['a tab under a tilde fence of two spaces', '  ~~~\n\tx\n  ~~~', '\tx', '  x'],
    ['a no-break space, which is code', '  ```\n  \u00a0x\n  ```', 'x', '\u00a0x'],
    ['a block marked didn’t close', '  ```\n  x\n  y', 'x\ny', 'x\ny'],
  ])(
    'takes the fence’s indentation off the code of %s, as CommonMark does',
    (_what, raw, text, code) => {
      expect(codeAsRead(raw, text)).toBe(code);
    },
  );

  it.each([
    ['a fence that isn’t indented', '~~~\n  x\n~~~', '  x'],
    ['indented code', '    x', 'x'],
  ])('leaves the code of %s as marked read it', (_what, raw, text) => {
    expect(codeAsRead(raw, text)).toBe(text);
  });
});

describe('codeFence', () => {
  it.each([
    ['plain code', 'const a = 1;', '```'],
    ['code with backticks inside a line', 'say ``` and `x` mid-line', '```'],
    ['a line of three backticks', 'a\n```\nb', '````'],
    ['an indented line of four backticks', 'a\n   ````js', '`````'],
  ])('fences %s so no line of it ends the block', (_what, code, fence) => {
    expect(codeFence(code)).toBe(fence);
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
});
