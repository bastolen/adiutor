/**
 * @file What the server shows of a Markdown text, for the tests that compare
 * it with the editor: `MarkdownText` rendered to HTML, as the server sends
 * it, and read into an element, as a browser reads it.
 */
import { renderToStaticMarkup } from 'react-dom/server';

import MarkdownText from '@/components/ui/markdown/markdown-text';

/**
 * What the server shows of a Markdown text: `MarkdownText`, which runs on
 * the server only, rendered to the HTML it sends and read into an element
 * that stands on no page, as a browser reads it. It needs no React root,
 * which cost the tests that compare thousands of texts more than rendering
 * the text itself.
 *
 * @param text - The text, as it was stored.
 * @returns An element that holds what the server shows.
 */
export default function shownByServer(text: string): HTMLElement {
  const shown = document.createElement('div');
  shown.innerHTML = renderToStaticMarkup(
    <MarkdownText text={text} id="text" fallback={<p>plain</p>} />,
  );
  return shown;
}
