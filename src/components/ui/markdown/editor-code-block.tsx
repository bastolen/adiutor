/**
 * @file A block of code in the editor: the same box and caption as where a
 * text is read, with the code coloured while it's written. The language is
 * picked in the toolbar, or typed after the three backticks that start the
 * block. Read and written as the server reads a block (`editor-code-fences.ts`),
 * and the info string it was read with kept, so saving writes back what
 * follows the language.
 */
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
} from '@tiptap/react';

import { codeLanguageOf, writtenCodeBlock } from './editor-code-fences';
import { editorHighlighter, useCodeLanguages } from './editor-highlighter';
import { markdownStyles } from './styles';

/**
 * The block as it's shown: a caption with the language's name (as it was
 * written until the names have loaded, the given caption without a
 * language), then the code, left to right. The caption isn't part of the text.
 *
 * @param props - What the editor passes a node's view, and the caption.
 * @param props.node - The block.
 * @param props.codeLabel - The caption of a block that names no language ("Code").
 */
function CodeBlockView({ node, codeLabel }: ReactNodeViewProps & { codeLabel: string }) {
  const languages = useCodeLanguages();
  const language: unknown = node.attrs.language;
  const caption =
    typeof language === 'string' && language
      ? (languages?.nameOf(language) ?? language)
      : codeLabel;
  return (
    <NodeViewWrapper as="figure" className={markdownStyles.codeFigure}>
      <figcaption contentEditable={false} className={markdownStyles.codeCaption}>
        {caption}
      </figcaption>
      <pre dir="ltr" className={markdownStyles.editorCode}>
        <NodeViewContent<'code'> as="code" />
      </pre>
    </NodeViewWrapper>
  );
}

/**
 * Builds the editor's block of code: highlighted by {@link editorHighlighter}
 * (which never guesses a language), shown by {@link CodeBlockView}, and read
 * and written as the server reads a block: in the language the server takes
 * from its info string ({@link codeLanguageOf}), the info string kept as
 * written (`info`, not shown), and with a fence no line of its code ends
 * ({@link writtenCodeBlock}).
 *
 * @param codeLabel - The caption of a block that names no language.
 */
export default function editorCodeBlock(codeLabel: string) {
  /**
   * The block's view, with its caption.
   */
  function View(props: ReactNodeViewProps) {
    return <CodeBlockView {...props} codeLabel={codeLabel} />;
  }
  return CodeBlockLowlight.extend({
    /**
     * How a block is shown.
     */
    addNodeView() {
      return ReactNodeViewRenderer(View);
    },
    /**
     * The block's attributes: Tiptap's own (its language), and the info
     * string it was read with, as written (`js {1-3}`), which isn't shown
     * and is written back while the language is still the one it names.
     *
     * @returns The attributes.
     */
    addAttributes() {
      return {
        ...this.parent?.(),
        info: {
          default: null,
          rendered: false,
          /**
           * The info string of pasted HTML: none, only a text's own (one
           * from HTML could hold line breaks that would end the fence).
           *
           * @returns Nothing.
           */
          parseHTML: () => null,
        },
      };
    },
    /**
     * Makes a block from what the reader read: every block of code, also one
     * whose fence is indented (Tiptap's own reading dropped it, and saving
     * deleted it), with the code as the reader read it (`fencedCodeAt`,
     * `indentedCodeAt`) and the language the server takes from the info
     * string, which the reader hands over as written (`lang`).
     *
     * @param token - What the reader read.
     * @param helpers - The Markdown reader's helpers.
     * @returns The block.
     */
    parseMarkdown: (token, helpers) => {
      const text = token.text ?? '';
      const info = typeof token.lang === 'string' && token.lang ? token.lang : null;
      return helpers.createNode(
        'codeBlock',
        { language: codeLanguageOf(info), info },
        text ? [helpers.createTextNode(text)] : [],
      );
    },
    /**
     * Writes the block with its info string and a fence no line of its code ends.
     *
     * @param node - The block.
     * @param helpers - The Markdown writer's helpers.
     * @returns The block as Markdown.
     */
    renderMarkdown: (node, helpers) => {
      const language: unknown = node.attrs?.language;
      const info: unknown = node.attrs?.info;
      return writtenCodeBlock(
        node.content ? helpers.renderChildren(node.content) : '',
        typeof language === 'string' && language ? language : null,
        typeof info === 'string' && info ? info : null,
      );
    },
  }).configure({ lowlight: editorHighlighter, defaultLanguage: null });
}
