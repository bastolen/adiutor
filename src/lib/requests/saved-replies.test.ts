/**
 * @file Tests for saved replies' placeholders: filling them in as Markdown
 * that reads as written, leaving unknown ones as they are, and the excerpts
 * the list shows.
 */
import { describe, expect, it } from 'vitest';

import {
  fillPlaceholders,
  markdownLiteral,
  placeholderText,
  savedReplyExcerpt,
  unknownPlaceholders,
} from './saved-replies';

describe('fillPlaceholders', () => {
  it('fills in every placeholder it knows, wherever it stands', () => {
    expect(
      fillPlaceholders('Hi {{requester}},\n\nAbout {{number}}: done.\n\n{{me}}', {
        requester: 'Pat Jansen',
        me: 'Ann',
        number: 'AD-42',
      }),
    ).toBe(String.raw`Hi Pat Jansen,

About AD\-42: done.

Ann`);
  });

  it('writes a value so Markdown reads it as written', () => {
    expect(fillPlaceholders('{{requester}}', { requester: '*Pat* [x](y) <b> #1' })).toBe(
      String.raw`\*Pat\* \[x\]\(y\) \<b\> \#1`,
    );
  });

  it('leaves a placeholder whose value isn’t known as written', () => {
    expect(fillPlaceholders('Hi {{requester}}, {{me}}', { me: 'Ann' })).toBe(
      'Hi {{requester}}, Ann',
    );
  });

  it('leaves words it doesn’t know, and other braces, as written', () => {
    expect(fillPlaceholders('{{name}} {requester} {{ me }}', { me: 'Ann', requester: 'Pat' })).toBe(
      '{{name}} {requester} {{ me }}',
    );
  });

  it('never fills in a value twice, even one that looks like a placeholder', () => {
    expect(fillPlaceholders('{{requester}} {{me}}', { requester: '{{me}}', me: 'Ann' })).toBe(
      String.raw`\{\{me\}\} Ann`,
    );
  });
});

describe('markdownLiteral', () => {
  it('escapes a backslash and puts line breaks on one line', () => {
    expect(markdownLiteral('a\\b\nc')).toBe(String.raw`a\\b c`);
  });

  it('leaves letters, digits and other scripts alone', () => {
    expect(markdownLiteral('José Ñandú 42')).toBe('José Ñandú 42');
  });
});

describe('unknownPlaceholders', () => {
  it('lists the words in braces that aren’t placeholders, each once', () => {
    expect(unknownPlaceholders('{{name}} {{requester}} {{name}} {{numbr}}')).toEqual([
      '{{name}}',
      '{{numbr}}',
    ]);
  });

  it('is empty for a text with only placeholders', () => {
    expect(unknownPlaceholders(`${placeholderText('me')} ${placeholderText('number')}`)).toEqual(
      [],
    );
  });
});

describe('savedReplyExcerpt', () => {
  it('puts a short text on one line', () => {
    expect(savedReplyExcerpt('Hi there,\n\n  thanks!')).toBe('Hi there, thanks!');
  });

  it('cuts a long text with an ellipsis, never inside a character', () => {
    const excerpt = savedReplyExcerpt('😀'.repeat(200));
    expect(excerpt).toBe(`${'😀'.repeat(140)}…`);
  });
});
