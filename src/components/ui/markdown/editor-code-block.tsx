/**
 * @file A block of code in the editor: the same box and caption as where a
 * text is read, with the code coloured while it's written. The language is
 * picked in the toolbar, or typed after the three backticks that start the
 * block. Read and written as the server reads a block (`editor-code-fences.ts`).
 */
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
  ReactNodeViewRenderer,
} from '@tiptap/react';

import { codeAsRead, writtenCodeBlock } from './editor-code-fences';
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
 * and written as the server reads a block: whatever its fence's indentation
 * ({@link codeAsRead}), and with a fence no line of its code ends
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
     * Makes a block from what marked read: every block of code, also one
     * whose fence is indented (Tiptap's own reading dropped it, and saving
     * deleted it).
     *
     * @param token - What marked read.
     * @param helpers - The Markdown reader's helpers.
     * @returns The block.
     */
    parseMarkdown: (token, helpers) => {
      const text = codeAsRead(token.raw ?? '', token.text ?? '');
      const language = typeof token.lang === 'string' && token.lang ? token.lang : null;
      return helpers.createNode(
        'codeBlock',
        { language },
        text ? [helpers.createTextNode(text)] : [],
      );
    },
    /**
     * Writes the block with a fence no line of its code ends.
     *
     * @param node - The block.
     * @param helpers - The Markdown writer's helpers.
     * @returns The block as Markdown.
     */
    renderMarkdown: (node, helpers) => {
      const language: unknown = node.attrs?.language;
      return writtenCodeBlock(
        node.content ? helpers.renderChildren(node.content) : '',
        typeof language === 'string' && language ? language : null,
      );
    },
  }).configure({ lowlight: editorHighlighter, defaultLanguage: null });
}
