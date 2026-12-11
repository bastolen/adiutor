/**
 * @file Tests that an emailed reply written as literal Markdown shows as it
 * was written, through the renderer every request's text goes through
 * (`MarkdownText`): every character as it was, every line break kept, and
 * only whole web addresses linked.
 */
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import MarkdownText from '@/components/ui/markdown/markdown-text';

import { literalMarkdown } from './reply-text';

// The texts are shown with Adiutor's own address, whose staff pages they don't link to.
vi.mock('@/lib/env', () => ({ appUrl: 'https://adiutor.test' }));

/**
 * The text a rendered text shows, a line break as `\n` and a paragraph as a blank line.
 *
 * @param element - The rendered text.
 * @returns What it shows.
 */
function shownText(element: Element): string {
  return [...element.querySelectorAll('p')]
    .map((paragraph) => {
      const copy = paragraph.cloneNode(true) as Element;
      // What only screen readers hear, such as a link's "opens in a new tab", isn't shown.
      copy.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove());
      copy.querySelectorAll('br').forEach((lineBreak) => lineBreak.replaceWith('\n'));
      // A line break is followed by the line's end it stands for; a paragraph has no blank line.
      return (copy.textContent ?? '').replace(/\n+/g, '\n');
    })
    .join('\n\n');
}

/**
 * Renders a mail's text as an emailed reply is shown.
 *
 * @param text - The text of the mail.
 * @returns The rendered text.
 */
function showReply(text: string): HTMLElement {
  return render(
    <MarkdownText text={literalMarkdown(text)} id="reply" fallback={<p>shown as plain text</p>} />,
  ).container;
}

describe('an emailed reply as Markdown', () => {
  it.each([
    '# Not a heading\n- not a list\n1. not numbered\n> not a quote',
    '**not bold**, _not italic_, ~~not struck~~, `not code`',
    '<b>not HTML</b> &amp; not an entity; <!-- not a comment -->',
    '| not | a table |\n|---|---|\n| a | b |',
    'Not a heading either\n===',
    '\\ a backslash, and one at the end \\',
    '[@Sam](mention:abcdefghijklmnopqrstuv) is no mention',
  ])('shows %j as it was written', (text) => {
    const shown = showReply(text);

    expect(shownText(shown)).toBe(text);
    expect(
      shown.querySelector('h1, h2, h3, h4, h5, h6, ul, ol, blockquote, strong, em, del'),
    ).toBeNull();
    expect(shown.querySelector('code, table, img, a, b')).toBeNull();
  });

  it('keeps every line break and paragraph', () => {
    const text = 'Hello,\nThe toner is in.\n\nThanks,\nCasey';

    expect(shownText(showReply(text))).toBe(text);
  });

  it('links whole web addresses, as a reply written on the page would', () => {
    const shown = showReply(
      'See https://adiutor.test/docs/a_b_c. Or https://adiutor.test/x?y=1*2*3',
    );

    expect([...shown.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual([
      'https://adiutor.test/docs/a_b_c',
      'https://adiutor.test/x?y=1*2*3',
    ]);
    expect(shownText(shown)).toBe(
      'See https://adiutor.test/docs/a_b_c. Or https://adiutor.test/x?y=1*2*3',
    );
  });

  it('links the address in a link or image written in Markdown, and shows the rest as written', () => {
    const text = '[a link](https://adiutor.test) ![an image](https://adiutor.test/a.png)';
    const shown = showReply(text);

    expect(shownText(shown)).toBe(text);
    expect(shown.querySelector('img')).toBeNull();
    expect([...shown.querySelectorAll('a')].map((link) => link.textContent)).toEqual([
      expect.stringMatching(/^https:\/\/adiutor\.test(?!\/)/),
      expect.stringMatching(/^https:\/\/adiutor\.test\/a\.png/),
    ]);
  });
});
