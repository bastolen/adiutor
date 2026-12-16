/**
 * @file Shows a text someone wrote on a task (decision 0088): its
 * description, a comment, or an earlier version of one. Every such text goes
 * through this component. Everyone who reads the project reads it, so a link
 * to one of the staff's pages shows as its text, and nothing in it is a
 * mention: tasks have none, so a marker typed in one (`[@](mention:…)`)
 * stays text and never names anyone.
 */
import { useLocale, useTranslations } from 'next-intl';

import ExternalLink from '@/components/ui/external-link';
import MarkdownText from '@/components/ui/markdown/markdown-text';
import cn from '@/lib/cn';
import { appUrl } from '@/lib/env';
import formatDate from '@/lib/format';
import useReaderTimeZone from '@/lib/i18n/use-reader-time-zone';
import {
  type RequestTextFormat,
  splitLinks,
  staffLinksAsLabels,
  type TextPart,
  textLinkTarget,
} from '@/lib/requests';

/**
 * Where a text is from: what the note above code copied from it says, so
 * the code can be traced back to the task once it's pasted somewhere.
 */
export interface TaskTextSource {
  /** The whole address of the task's page. */
  url: string;
  /** Who wrote it, as the page names them: what the reader sees next to the text already. */
  writer: string;
  /** When they wrote it. */
  at: Date;
}

/** A task's text as it's stored: what was written, and its format. */
export interface StoredTaskText {
  /** The text. */
  text: string;
  /** Its format: Markdown for every text written now. */
  format: RequestTextFormat;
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
 * @returns The pieces with their offsets.
 */
function placed(parts: readonly TextPart[]): PlacedPart[] {
  return parts.reduce<PlacedPart[]>((all, part) => {
    const last = all.at(-1);
    return [...all, { ...part, offset: last ? last.offset + last.text.length : 0 }];
  }, []);
}

/**
 * A text as it was written: plain text with its line breaks, in its own
 * writing direction (`dir="auto"`, so a text in a right-to-left script can't
 * reorder the page around it). A link written in Markdown to one of the
 * staff's pages keeps only its label (`staffLinksAsLabels`), and web
 * addresses written with `http://` or `https://` are links, but never one of
 * the staff's pages (`textLinkTarget`). For a text in plain text, and for a
 * Markdown text that would cost too much to format.
 *
 * @param props - Component props.
 * @param props.text - The text as it's stored.
 * @param props.className - Extra classes for the paragraph.
 */
function WrittenText({ text, className }: { text: string; className: string }) {
  return (
    <p dir="auto" className={cn('wrap-anywhere whitespace-pre-wrap', className)}>
      {placed(splitLinks(staffLinksAsLabels(text, appUrl))).map((part) => {
        const href = part.href === null ? null : textLinkTarget(part.href, appUrl);
        return href === null ? (
          part.text
        ) : (
          <ExternalLink key={part.offset} href={href}>
            {part.text}
          </ExternalLink>
        );
      })}
    </p>
  );
}

/**
 * A task's text, in the format it was stored with: Markdown formatted
 * (`MarkdownText`, given no mentions), unless formatting it would cost too
 * much (a text nested hundreds of levels deep), and plain text as it was
 * written. Code copied from it starts with a note of where it's from: the
 * task's address, then who wrote the text and on which day, in the reader's
 * language.
 *
 * @param props - Component props.
 * @param props.text - The text and its format.
 * @param props.id - A name no other text on the page has, for the IDs inside a formatted text.
 * @param props.className - Extra classes for the element around the text.
 * @param props.source - Where the text is from, for the note above code copied from it.
 */
export default function TaskText({
  text,
  id,
  className = '',
  source,
}: {
  text: StoredTaskText;
  id: string;
  className?: string;
  source: TaskTextSource;
}) {
  const t = useTranslations('tasks.detail.codeNote');
  const locale = useLocale();
  const timeZone = useReaderTimeZone();
  const written = <WrittenText text={text.text} className={className} />;
  if (text.format !== 'markdown') {
    return written;
  }
  return (
    <MarkdownText
      text={text.text}
      id={id}
      className={className}
      codeNote={[
        t('source', { url: source.url }),
        t('writtenBy', { name: source.writer, date: formatDate(source.at, locale, timeZone) }),
      ]}
      fallback={written}
    />
  );
}
