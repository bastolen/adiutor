/**
 * @file Shows a text someone wrote on a task (decision 0088): its
 * description, a comment, or an earlier version of one. Every such text goes
 * through this component. Everyone who reads the project reads it, so a link
 * to one of the staff's pages shows as its text. The people it mentions are
 * named as the task's page names them (their name, or "Someone"), from the
 * mentions the service gave with the text; a marker the text doesn't own
 * (one typed in, or another text's) names nobody and stays text. An earlier
 * version names its mentions in its own words ("@Name"), so it has none.
 */
import { useLocale, useTranslations } from 'next-intl';

import ExternalLink from '@/components/ui/external-link';
import type { ShownMention } from '@/components/ui/markdown/elements';
import MarkdownText from '@/components/ui/markdown/markdown-text';
import cn from '@/lib/cn';
import { appUrl } from '@/lib/env';
import formatDate from '@/lib/format';
import useReaderTimeZone from '@/lib/i18n/use-reader-time-zone';
import {
  nameStoredMentions,
  type RequestTextFormat,
  splitLinks,
  staffLinksAsLabels,
  type TextPart,
  textLinkTarget,
} from '@/lib/requests';
import type { TaskMentionedPerson } from '@/server/tasks';

import { taskPersonHref, useTaskPersonName } from './task-person';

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
  /**
   * The people it mentions, by the ID their marker names, as the service
   * gives them (`TaskTextView.mentions`); left out for a text that mentions
   * nobody, and for an earlier version.
   */
  mentions?: Readonly<Record<string, TaskMentionedPerson>>;
}

/**
 * The people a text mentions, as the text shows them: by the name the page
 * gives them ("Someone" for an account without one, or gone), set apart
 * when it's the reader, and linked to the user's page for a reader who got
 * their ID (the staff). A reader who may write in the task got each
 * person's key, which the mention carries for the editor
 * (`data-mention-key`), so a mention they copy into a text stays one.
 *
 * @param mentions - The text's mentions, as the service gave them.
 * @param nameOf - Names a person as the page does.
 * @returns The mentions, by the ID their marker in the text names.
 */
function shownMentions(
  mentions: StoredTaskText['mentions'],
  nameOf: (person: TaskMentionedPerson) => string,
): Record<string, ShownMention> {
  return Object.fromEntries(
    Object.entries(mentions ?? {}).map(([id, person]) => [
      id,
      {
        name: nameOf(person),
        isViewer: person.isViewer,
        href: taskPersonHref(person),
        key: person.key,
      },
    ]),
  );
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
 * Markdown text that would cost too much to format, whose mentions then read
 * "@Name": named after the links to the staff's pages lost their addresses,
 * so no name can change how the text's links read.
 *
 * @param props - Component props.
 * @param props.text - The text as it's stored.
 * @param props.className - Extra classes for the paragraph.
 * @param props.mentionName - Gives the name of who a stored mention names, or `null` for a
 *   marker the text doesn't own; left out for a text without mentions.
 */
function WrittenText({
  text,
  className,
  mentionName = undefined,
}: {
  text: string;
  className: string;
  mentionName?: (mention: string) => string | null;
}) {
  const withoutStaffLinks = staffLinksAsLabels(text, appUrl);
  const shown = mentionName
    ? nameStoredMentions(withoutStaffLinks, mentionName)
    : withoutStaffLinks;
  return (
    <p dir="auto" className={cn('wrap-anywhere whitespace-pre-wrap', className)}>
      {placed(splitLinks(shown)).map((part) => {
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
 * (`MarkdownText`, with the people it mentions), unless formatting it would
 * cost too much (a text nested hundreds of levels deep), and plain text as it
 * was written, with its mentions named ("@Name"). Code copied from it starts
 * with a note of where it's from: the task's address, then who wrote the
 * text and on which day, in the reader's language.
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
  const nameOf = useTaskPersonName();
  if (text.format !== 'markdown') {
    return <WrittenText text={text.text} className={className} />;
  }
  const mentions = shownMentions(text.mentions, nameOf);
  return (
    <MarkdownText
      text={text.text}
      id={id}
      className={className}
      codeNote={[
        t('source', { url: source.url }),
        t('writtenBy', { name: source.writer, date: formatDate(source.at, locale, timeZone) }),
      ]}
      mentions={mentions}
      fallback={
        <WrittenText
          text={text.text}
          className={className}
          // The mentions the text owns read "@Name"; any other marker stays as it is.
          mentionName={(mention) =>
            Object.hasOwn(mentions, mention) ? (mentions[mention]?.name ?? null) : null
          }
        />
      }
    />
  );
}
