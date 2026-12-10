/**
 * @file A request's text in an email: a description or a reply, formatted
 * as on the request's page, with inline styles (email clients drop
 * stylesheets and classes).
 *
 * It renders the tree the page renders (`markdownTree`), so the same rules
 * hold for what someone else wrote: HTML stays text, only allowed elements
 * come through, only whole `http` and `https` addresses become links, and an
 * image is a link to it, never loaded; nothing inside a link's text is a
 * link of its own. It reads the tree with the page's helpers (`textOf`,
 * `writtenCode`, `mentionOf`, `insideLinks` in `tree.ts`); keep its
 * elements in step with the page's (`src/components/ui/markdown/elements.tsx`)
 * when either changes.
 *
 * What an email leaves out: colours in code, the button that copies it, and
 * the links between a footnote and its reference (an email has no page to
 * jump around in). A text that would cost too much to format, and one stored
 * as plain text, is shown as the plain text it is, with only the label of a
 * link to one of the staff's pages.
 */
import type { Element, Root } from 'hast';
import { type Components, type ExtraProps, toJsxRuntime } from 'hast-util-to-jsx-runtime';
import type { ComponentProps, CSSProperties } from 'react';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';

import markdownTree, {
  FOOTNOTE_LABEL_ID,
  highestHeading,
  insideLinks,
  LOWEST_HEADING,
  type MarkdownLinkProps,
  mentionOf,
  writtenCode,
} from '@/components/ui/markdown/tree';
import type { Locale } from '@/lib/i18n/locales';
import translator from '@/lib/i18n/translator';
import {
  nameStoredMentions,
  type RequestTextFormat,
  splitLinks,
  staffLinksAsLabels,
  type TextPart,
  textLinkTarget,
} from '@/lib/requests';

import { type EmailColours, monoFontFamily } from './theme';

/** A text to show in an email. */
export interface EmailText {
  /** The text, as it was stored. */
  text: string;
  /** The format it was stored in. */
  format: RequestTextFormat;
  /**
   * The names of the people the text mentions, by the ID its markers name. A
   * marker that names none of them isn't a mention: it shows as its link's
   * text.
   */
  mentions: Readonly<Record<string, string>>;
}

/** The level a text's highest heading gets in an email: below the email's own headings. */
const FIRST_HEADING_LEVEL = 3;

/** The mark of a thing to do that's done. */
const TASK_DONE_MARK = '☑';

/** The mark of a thing to do that's still open. */
const TASK_OPEN_MARK = '☐';

/** The space below a block of text. */
const BLOCK_GAP = '12px';

/** A paragraph. */
const paragraph: CSSProperties = { margin: `0 0 ${BLOCK_GAP}` };

/** A list. */
const list: CSSProperties = { margin: `0 0 ${BLOCK_GAP}`, padding: '0 0 0 24px' };

/** A list of things to do: their marks stand in for the bullets. */
const taskList: CSSProperties = { ...list, listStyleType: 'none', padding: '0' };

/** A table. */
const table: CSSProperties = {
  borderCollapse: 'collapse',
  fontSize: '14px',
  lineHeight: '20px',
  margin: `0 0 ${BLOCK_GAP}`,
};

/**
 * The styles of a text that take the email's colours.
 *
 * @param colors - The email's colours.
 */
function coloured(colors: EmailColours) {
  /** A table's cell. */
  const cell: CSSProperties = {
    border: `1px solid ${colors.border}`,
    padding: '6px 10px',
    verticalAlign: 'top',
  };
  return {
    /** The text around every block. */
    root: {
      color: colors.foreground,
      fontSize: '15px',
      lineHeight: '24px',
      overflowWrap: 'anywhere',
    } satisfies CSSProperties,
    /** A link someone wrote. */
    link: { color: colors.primary, textDecoration: 'underline' } satisfies CSSProperties,
    /** A mention of a person. */
    mention: { color: colors.primary, fontWeight: 600 } satisfies CSSProperties,
    /**
     * Code in a sentence. It keeps its spaces as written, where the words
     * around it get no-break spaces from the renderer (`kept-spaces.ts`), so
     * copied code stays exact. `pre-wrap` rather than the page's
     * `break-spaces`, which fewer mail apps know; inside a sentence they
     * differ only in spaces at a wrapped line's end.
     */
    inlineCode: {
      backgroundColor: colors.background,
      border: `1px solid ${colors.border}`,
      borderRadius: '4px',
      fontFamily: monoFontFamily,
      fontSize: '13px',
      padding: '1px 4px',
      whiteSpace: 'pre-wrap',
    } satisfies CSSProperties,
    /** A block of code: every line break kept, long lines wrapped. */
    codeBlock: {
      backgroundColor: colors.background,
      border: `1px solid ${colors.border}`,
      borderRadius: '8px',
      fontFamily: monoFontFamily,
      fontSize: '13px',
      lineHeight: '20px',
      margin: `0 0 ${BLOCK_GAP}`,
      padding: '12px',
      whiteSpace: 'pre-wrap',
    } satisfies CSSProperties,
    /** A quotation. */
    quote: {
      borderLeft: `3px solid ${colors.border}`,
      color: colors.muted,
      margin: `0 0 ${BLOCK_GAP}`,
      padding: '0 0 0 12px',
    } satisfies CSSProperties,
    /** A table's cell. */
    cell,
    /** A table's header cell. */
    headerCell: { ...cell, backgroundColor: colors.background } satisfies CSSProperties,
    /** The line between two parts of a text. */
    rule: {
      border: 'none',
      borderTop: `1px solid ${colors.border}`,
      margin: '16px 0',
    } satisfies CSSProperties,
    /** The notes at the end of a text. */
    footnotes: {
      borderTop: `1px solid ${colors.border}`,
      color: colors.muted,
      fontSize: '13px',
      lineHeight: '20px',
      margin: `0 0 ${BLOCK_GAP}`,
      padding: '8px 0 0',
    } satisfies CSSProperties,
    /**
     * The size of a heading, by how far it is below the text's highest one.
     *
     * @param below - 0 for the text's highest heading, 1 for the next, and so on.
     */
    heading(below: number): CSSProperties {
      return {
        color: colors.foreground,
        fontSize: below === 0 ? '17px' : '15px',
        fontWeight: 600,
        lineHeight: '24px',
        margin: `0 0 8px`,
      };
    },
  };
}

/**
 * How a table's cell is aligned, as its column was written (`:--`, `:-:`, `--:`).
 *
 * @param align - The alignment the parser found.
 * @returns The alignment, or nothing for a column without one.
 */
function alignment(align: unknown): CSSProperties['textAlign'] {
  if (align === 'center' || align === 'right' || align === 'left') {
    return align;
  }
  return undefined;
}

/**
 * Builds the elements one text is rendered with in an email.
 *
 * @param options - What the elements need to know about the text.
 * @param options.mentions - The names of the people the text mentions.
 * @param options.locale - The email's language, for what an image is called.
 * @param options.highest - How many `#` the text's highest heading was written with.
 * @param options.appUrl - Adiutor's own address (see `MarkdownElementsOptions.appUrl`).
 * @param options.colours - The email's colours.
 * @param options.tree - The text's tree, for what stands inside a link that's shown as one.
 * @returns The components to render the text's tree with.
 */
function emailElements({
  mentions,
  locale,
  highest,
  appUrl,
  colours,
  tree,
}: {
  mentions: Readonly<Record<string, string>>;
  locale: Locale;
  highest: number;
  appUrl: string | null;
  colours: EmailColours;
  tree: Root;
}): Components {
  const t = translator(locale, 'common.markdown');
  const styles = coloured(colours);

  /**
   * Where a link or an image in the text links to: a whole `http` or
   * `https` address, but no page for the staff in a text the company reads
   * (`textLinkTarget`).
   *
   * @param address - Its address, as the tree has it.
   * @returns The address to link to, or `null` for one that isn't linked.
   */
  const linkTo = (address: unknown) =>
    typeof address === 'string' ? textLinkTarget(address, appUrl) : null;

  /**
   * The links and images inside a link that's shown as one (`insideLinks`):
   * each is part of that link, as on the page.
   */
  const inside = insideLinks(tree, (link) => linkTo(link.properties.href) !== null);

  /**
   * Whether a part of the text stands inside a link that's shown as one.
   *
   * @param node - The part's node in the text's tree.
   * @returns Whether it's part of that link.
   */
  const inLink = (node: Element | undefined) => node !== undefined && inside.has(node);

  /**
   * Builds the component of a heading written with `depth` marks. The text's
   * highest heading starts below the email's own, whatever number of `#` it
   * was written with. The footnotes' label is small, like the notes.
   *
   * @param depth - How many `#` the heading was written with.
   */
  const heading = (depth: number) =>
    /**
     * A heading of the text.
     */
    function EmailTextHeading({ id, children = null }: ComponentProps<'h1'>) {
      if (id === FOOTNOTE_LABEL_ID) {
        return <p style={{ fontWeight: 600, margin: '0 0 4px' }}>{children}</p>;
      }
      const below = Math.max(depth - highest, 0);
      const Tag = `h${Math.min(FIRST_HEADING_LEVEL + below, LOWEST_HEADING)}` as 'h3';
      return (
        <Tag dir="auto" style={styles.heading(below)}>
          {children}
        </Tag>
      );
    };

  /**
   * A link. The one from a text to its footnote is the note's number, and
   * the one back isn't shown: an email has nowhere to jump to. A mention's
   * marker shows the person's name. Any other is a link if it's a whole
   * `http` or `https` address, and plain text if it isn't, or if it's one of
   * the staff's pages in a text the company reads (`textLinkTarget`). Inside
   * the text of a link that's shown as one, it's its text, as part of that
   * link.
   *
   * @returns The link, or its text.
   */
  function EmailTextLink({
    href,
    node,
    children = null,
    ...props
  }: MarkdownLinkProps & ExtraProps) {
    if ('data-footnote-backref' in props) {
      return null;
    }
    if ('data-footnote-ref' in props) {
      return <span>{children}</span>;
    }
    const name = mentionOf(href, mentions);
    if (name !== undefined) {
      // The sign of a mention, the same in every language, then the name.
      return <span style={styles.mention}>{`@${name}`}</span>;
    }
    const target = inLink(node) ? null : linkTo(href);
    return target === null ? (
      <span>{children}</span>
    ) : (
      <a href={target} rel="noopener noreferrer nofollow" style={styles.link}>
        {children}
      </a>
    );
  }

  /**
   * An image someone wrote into their text. It's never loaded: an image on
   * another site would tell that site who opened the email, and when. It
   * becomes a link to the image, named by its description; an image of one
   * of the staff's pages, in a text the company reads, only its description.
   * In a link's text it's only its description, as part of that link.
   *
   * @returns A link to the image, or only its description when it can't be linked.
   */
  function EmailTextImage({ src, alt, node }: ComponentProps<'img'> & ExtraProps) {
    const target = inLink(node) ? null : linkTo(src);
    const label = alt ? t('imageNamed', { description: alt }) : t('image');
    return target === null ? (
      <span>{label}</span>
    ) : (
      <a href={target} rel="noopener noreferrer nofollow" style={styles.link}>
        {label}
      </a>
    );
  }

  return {
    h1: heading(1),
    h2: heading(2),
    h3: heading(3),
    h4: heading(4),
    h5: heading(5),
    h6: heading(6),
    a: EmailTextLink,
    img: EmailTextImage,
    /**
     * A paragraph, in its own writing direction.
     */
    p: ({ children = null }: ComponentProps<'p'>) => (
      <p dir="auto" style={paragraph}>
        {children}
      </p>
    ),
    /**
     * A list with bullets, or a list of things to do (which the parser marks with a class).
     */
    ul: ({ className, children = null }: ComponentProps<'ul'>) => (
      <ul style={className ? taskList : list}>{children}</ul>
    ),
    /**
     * A numbered list, starting at the number it was written with.
     */
    ol: ({ start, children = null }: ComponentProps<'ol'>) => (
      <ol start={start} style={list}>
        {children}
      </ol>
    ),
    /**
     * A list item.
     */
    li: ({ children = null }: ComponentProps<'li'>) => (
      <li dir="auto" style={{ margin: '0 0 4px' }}>
        {children}
      </li>
    ),
    /**
     * The checkbox of a task ("- [x] done"), as a mark: nobody ticks a task in an
     * email. The parser puts the space between it and the task's text.
     */
    input: ({ checked }: ComponentProps<'input'>) => (
      <span>{checked ? TASK_DONE_MARK : TASK_OPEN_MARK}</span>
    ),
    /**
     * A quotation.
     */
    blockquote: ({ children = null }: ComponentProps<'blockquote'>) => (
      <blockquote style={styles.quote}>{children}</blockquote>
    ),
    /**
     * A line between two parts of a text.
     */
    hr: () => <hr style={styles.rule} />,
    /**
     * Code in a sentence.
     */
    code: ({ children = null }: ComponentProps<'code'>) => (
      <code style={styles.inlineCode}>{children}</code>
    ),
    /**
     * A block of code, as it was written and always left to right. The
     * highlighter's parts are dropped: an email has no colours for them.
     */
    pre: ({ node }: ComponentProps<'pre'> & ExtraProps) => (
      <pre dir="ltr" style={styles.codeBlock}>
        {writtenCode(node)}
      </pre>
    ),
    /**
     * A table.
     */
    table: ({ children = null }: ComponentProps<'table'>) => (
      // Marked as a table of data, so the plain-text version lays it out in columns.
      <table data-text-table="" style={table}>
        {children}
      </table>
    ),
    /**
     * A table's header cell.
     */
    th: ({ align, children = null }: ComponentProps<'th'>) => (
      <th
        dir="auto"
        style={{
          ...styles.headerCell,
          fontWeight: 600,
          textAlign: alignment(align) ?? 'left',
        }}
      >
        {children}
      </th>
    ),
    /**
     * A table's cell.
     */
    td: ({ align, children = null }: ComponentProps<'td'>) => (
      <td dir="auto" style={{ ...styles.cell, textAlign: alignment(align) }}>
        {children}
      </td>
    ),
    /**
     * The notes at the end of a text.
     */
    section: ({ children = null }: ComponentProps<'section'>) => (
      <div style={styles.footnotes}>{children}</div>
    ),
  };
}

/** A piece of a text with where it starts, which makes a stable key. */
interface PlacedPart extends TextPart {
  /** The piece's offset in the text. */
  offset: number;
}

/**
 * Notes where each piece of a text starts.
 *
 * @param parts - The pieces, in order.
 */
function placed(parts: readonly TextPart[]): PlacedPart[] {
  return parts.reduce<PlacedPart[]>((done, part) => {
    const last = done.at(-1);
    return [...done, { ...part, offset: last ? last.offset + last.text.length : 0 }];
  }, []);
}

/**
 * A stored text as it's shown as it was written: in a text the company
 * reads, a link written in Markdown to one of the staff's pages keeps only
 * its label (`staffLinksAsLabels`), so its address never shows. Done to the
 * text as it's stored, before the people it mentions are named, so no name
 * can change how its links read.
 *
 * @param text - The text as it's stored.
 * @param appUrl - Adiutor's own address (see `MarkdownElementsOptions.appUrl`).
 */
function asWritten(text: string, appUrl: string | null): string {
  return appUrl === null ? text : staffLinksAsLabels(text, appUrl);
}

/**
 * A text as it was written ({@link asWritten}): plain text with its line
 * breaks, in its own writing direction. Web addresses written with `http://`
 * or `https://` are links, as on the page, but not one of the staff's pages
 * in a text the company reads, nor one too long to be real (`splitLinks`).
 *
 * @param props - Component props.
 * @param props.text - The text, as {@link asWritten} gives it.
 * @param props.appUrl - Adiutor's own address (see `MarkdownElementsOptions.appUrl`).
 * @param props.colours - The email's colours.
 */
function PlainEmailText({
  text,
  appUrl,
  colours,
}: {
  text: string;
  appUrl: string | null;
  colours: EmailColours;
}) {
  const { link } = coloured(colours);
  return (
    <p dir="auto" style={{ ...paragraph, whiteSpace: 'pre-wrap' }}>
      {placed(splitLinks(text)).map((part) => {
        const href = part.href === null ? null : textLinkTarget(part.href, appUrl);
        return href === null ? (
          <Fragment key={part.offset}>{part.text}</Fragment>
        ) : (
          <a key={part.offset} href={href} rel="noopener noreferrer nofollow" style={link}>
            {part.text}
          </a>
        );
      })}
    </p>
  );
}

/**
 * Shows a request's text in an email, in the format it was stored in. A
 * Markdown text is formatted, with the people it mentions by name; a text
 * that would cost too much to format (`markdownTree` gives no tree) and a
 * text stored as plain text are shown as they were written. In a text the
 * company reads, a link to one of the staff's pages is its text, without its
 * address, also in a text saved before such links were kept out of it.
 *
 * @param props - Component props.
 * @param props.value - The text, its format and the people it mentions.
 * @param props.id - A name no other text in the email has, for the IDs of its footnotes.
 * @param props.locale - The email's language.
 * @param props.appUrl - Adiutor's own address (the email's `appUrl`), for a text the company
 *   reads; `null` for an internal note, which links to the staff's pages.
 * @param props.colours - The email's colours (`emailColours(props.brand)`).
 */
export default function EmailMarkdown({
  value,
  id,
  locale,
  appUrl,
  colours,
}: {
  value: EmailText;
  id: string;
  locale: Locale;
  appUrl: string | null;
  colours: EmailColours;
}) {
  const { root } = coloured(colours);
  if (value.format !== 'markdown') {
    return (
      <div style={root}>
        <PlainEmailText text={asWritten(value.text, appUrl)} appUrl={appUrl} colours={colours} />
      </div>
    );
  }
  const t = translator(locale, 'common.markdown');
  const tree = markdownTree(value.text, {
    id,
    footnoteLabel: t('footnotes'),
    /**
     * Names the link from a footnote back to the text, which an email doesn't show.
     *
     * @param number - The footnote's number.
     */
    footnoteBackLabel: (number) => t('backToReference', { number }),
  });
  if (tree === null) {
    const named = nameStoredMentions(asWritten(value.text, appUrl), (mentionId) =>
      Object.hasOwn(value.mentions, mentionId) ? (value.mentions[mentionId] ?? null) : null,
    );
    return (
      <div style={root}>
        <PlainEmailText text={named} appUrl={appUrl} colours={colours} />
      </div>
    );
  }
  return (
    <div style={root}>
      {toJsxRuntime(tree, {
        Fragment,
        jsx,
        jsxs,
        components: emailElements({
          mentions: value.mentions,
          locale,
          highest: highestHeading(tree),
          appUrl,
          colours,
          tree,
        }),
        // A block of code reads its code from its node.
        passNode: true,
        // A column's alignment reaches the cell as `align`, which becomes its style here.
        tableCellAlignToStyle: false,
      })}
    </div>
  );
}
