/**
 * @file Email telling someone on a project's task what happened to it
 * (decision 0091): who commented, with the comment, who changed its status,
 * what put them on it (assigned to them, a text that mentions them, someone
 * who subscribed them), and the reminders about its due date (tomorrow, or
 * passed). Several pieces of news about one task are one email. A text's
 * files are named under it, never attached or linked: the task's page
 * downloads them. Nobody can answer it by replying.
 */
import type { ReactNode } from 'react';
import { Section, Text } from 'react-email';

import EmailButton from '@/components/email/email-button';
import EmailLayout from '@/components/email/email-layout';
import EmailMarkdown, { type EmailText } from '@/components/email/email-markdown';
import { EmailHeading, EmailLink, EmailNote, EmailParagraph } from '@/components/email/email-text';
import { type EmailColours, emailColours, emailName, small } from '@/components/email/theme';
import type { Email } from '@/lib/email';
import { formatCalendarDay, formatFileSize } from '@/lib/format';
import type { Locale } from '@/lib/i18n/locales';
import translator from '@/lib/i18n/translator';
import { REQUEST_LINK_DAYS } from '@/lib/sign-in/request-link';
import type { TaskStatus } from '@/lib/tasks';

import { type EmailBaseProps, PREVIEW_BASE } from './base-props';
import renderEmail from './render';

/** A text the email shows, with the people it mentions by name and the files attached to it. */
export interface TaskUpdateEmailText extends EmailText {
  /** The files attached to it, oldest first: named, never attached or linked. */
  attachments: readonly { name: string; size: number }[];
}

/**
 * One thing the email tells its reader. Each names who did it by the name the
 * task's page shows (`null` when it shows none: an account that's gone, or a
 * name with nothing to see in it).
 */
export type TaskUpdateEmailItem =
  | {
      /** Someone commented. */
      event: 'comment';
      /** Who. */
      by: string | null;
      /** The comment, with the people it mentions by name and its files. */
      text: TaskUpdateEmailText;
    }
  | {
      /** Someone changed the status. */
      event: 'status';
      /** Who. */
      by: string | null;
      /** The status it had. */
      from: TaskStatus;
      /** The status it got. */
      to: TaskStatus;
    }
  | {
      /** Someone assigned the task to the reader. */
      event: 'assigned';
      /** Who. */
      by: string | null;
    }
  | {
      /** Someone mentioned the reader. */
      event: 'mentioned';
      /** Who. */
      by: string | null;
      /** Where: in the task's description, or a comment. */
      where: 'description' | 'comment';
      /** The text that mentions them, with its files. */
      text: TaskUpdateEmailText;
    }
  | {
      /** Someone subscribed the reader to the task. */
      event: 'subscribed';
      /** Who. */
      by: string | null;
    }
  | {
      /** The task is due tomorrow (`dueSoon`), or its due date passed while it's open (`overdue`). */
      event: 'dueSoon' | 'overdue';
      /** The due date, `YYYY-MM-DD` (a calendar day, the same in every zone). */
      due: string;
    };

/** What the reader is on the task as, which the footer says, with how to stop the emails. */
export type TaskUpdateRole = 'assignee' | 'subscriber';

/** Props for the email about a task. */
export interface TaskUpdateEmailProps extends EmailBaseProps {
  /** The task's number with its project's key, e.g. "WEB-12". */
  reference: string;
  /** The task's title. */
  title: string;
  /** Its project's name. */
  projectName: string;
  /** The reader's own link: it signs them in and opens the task (decision 0091). */
  url: string;
  /** What the reader is on the task as. */
  role: TaskUpdateRole;
  /** What happened, oldest first: never empty. */
  items: readonly TaskUpdateEmailItem[];
}

/**
 * Where someone turns emails about tasks off: the Emails card on their
 * account's Preferences tab.
 */
export const TASK_EMAILS_PATH = '/account/preferences#emails';

/**
 * Makes a name stand out in a sentence, for the `<strong>` tag of a message.
 *
 * @param chunks - The name.
 * @returns It, in bold.
 */
function strongTag(chunks: ReactNode) {
  return <strong>{chunks}</strong>;
}

/**
 * The link to the task, for the `<link>` tag of a message.
 *
 * @param href - The task's address.
 * @param colours - The email's colours.
 */
function taskLinkTag(href: string, colours: EmailColours) {
  return function linkTag(chunks: ReactNode) {
    return (
      <EmailLink href={href} tone="primary" bold colours={colours}>
        {chunks}
      </EmailLink>
    );
  };
}

/**
 * The link to the account's setting, for the `<account>` tag of the footer.
 *
 * @param href - The setting's address.
 * @param colours - The email's colours.
 */
function accountLinkTag(href: string, colours: EmailColours) {
  return function accountTag(chunks: ReactNode) {
    return (
      <EmailLink href={href} tone="muted" underline colours={colours}>
        {chunks}
      </EmailLink>
    );
  };
}

/**
 * A text someone wrote, set apart from the email's own words by a line on
 * its left, formatted as on the task's page (`EmailMarkdown`), with the
 * names and sizes of its files below it.
 *
 * @param props - Component props.
 * @param props.text - The text.
 * @param props.id - A name no other text in the email has.
 * @param props.locale - The email's language.
 * @param props.appUrl - Adiutor's own address (the text's links to the staff's pages show as text).
 * @param props.colours - The email's colours.
 */
function WrittenText({
  text,
  id,
  locale,
  appUrl,
  colours,
}: {
  text: TaskUpdateEmailText;
  id: string;
  locale: Locale;
  appUrl: string;
  colours: EmailColours;
}) {
  const t = translator(locale, 'emails.taskUpdate');
  const { attachments: files } = text;
  return (
    <Section
      style={{
        borderLeft: `3px solid ${colours.border}`,
        margin: '0 0 20px',
        padding: '0 0 0 16px',
      }}
    >
      <EmailMarkdown value={text} id={id} locale={locale} appUrl={appUrl} colours={colours} />
      {files.length > 0 && (
        <>
          <Text style={{ ...small(colours), margin: '4px 0' }}>
            {t('files', { count: files.length })}
          </Text>
          {files.map((file, index) => (
            // eslint-disable-next-line react/no-array-index-key -- a fixed list, rendered once; names can repeat
            <Text key={index} style={{ ...small(colours), margin: '0', overflowWrap: 'anywhere' }}>
              {t('file', { name: file.name, size: formatFileSize(file.size, locale) })}
            </Text>
          ))}
        </>
      )}
    </Section>
  );
}

/**
 * Who did something, as the arguments of a message: a name, or "Someone"
 * when the task's page shows none (`known`), so each language words it whole.
 *
 * @param item - The news.
 * @returns `known` ("yes" or "no") and `name` (empty for a reminder or no name).
 */
function whoOf(item: TaskUpdateEmailItem) {
  const by = 'by' in item ? item.by : null;
  return { known: by === null ? 'no' : 'yes', name: by ?? '' };
}

/**
 * One piece of news: a sentence that says who did what or what is due, and
 * for a comment or a mention the text itself.
 *
 * @param props - Component props.
 * @param props.item - The news.
 * @param props.id - A name no other piece of news in the email has, for its text.
 * @param props.locale - The email's language.
 * @param props.appUrl - Adiutor's own address.
 * @param props.reference - The task's number with its project's key.
 * @param props.colours - The email's colours.
 */
function UpdateItem({
  item,
  id,
  locale,
  appUrl,
  reference,
  colours,
}: {
  item: TaskUpdateEmailItem;
  id: string;
  locale: Locale;
  appUrl: string;
  reference: string;
  colours: EmailColours;
}) {
  const t = translator(locale, 'emails.taskUpdate');
  if (item.event === 'dueSoon' || item.event === 'overdue') {
    return (
      <EmailParagraph colours={colours}>
        {t.rich(item.event, {
          reference,
          date: formatCalendarDay(item.due, locale),
          strong: strongTag,
        })}
      </EmailParagraph>
    );
  }
  const who = { ...whoOf(item), strong: strongTag };
  if (item.event === 'comment' || item.event === 'mentioned') {
    return (
      <Section>
        <EmailParagraph colours={colours}>
          {t.rich(item.event, { ...who, where: item.event === 'mentioned' ? item.where : '' })}
        </EmailParagraph>
        <WrittenText colours={colours} text={item.text} id={id} locale={locale} appUrl={appUrl} />
      </Section>
    );
  }
  if (item.event === 'status') {
    return (
      <EmailParagraph colours={colours}>
        {t.rich('status', {
          ...who,
          // The statuses in the words of the task's page.
          from: t('statusName', { status: item.from }),
          to: t('statusName', { status: item.to }),
        })}
      </EmailParagraph>
    );
  }
  return <EmailParagraph colours={colours}>{t.rich(item.event, who)}</EmailParagraph>;
}

/**
 * Tells the reader what happened to a task they're on: its title, its number
 * and project (a link to it), then each piece of news in the order it
 * happened. A comment and a text that mentions the reader are shown in full,
 * formatted as on the task's page (`EmailMarkdown`); a status change, an
 * assignment, a subscription and the reminders about the due date in a
 * sentence. A button opens the task; its link signs the reader in (`url`,
 * decision 0091), so a last note says so, and not to forward the email.
 */
export default function TaskUpdateEmail({
  appUrl,
  reference,
  title,
  projectName,
  url,
  role,
  items,
  locale,
  logoSrc = undefined,
  brand = undefined,
}: TaskUpdateEmailProps) {
  const colours = emailColours(brand);
  const t = translator(locale, 'emails.taskUpdate');
  const [first] = items;
  return (
    <EmailLayout
      preview={first ? t('preview', { event: first.event, ...whoOf(first) }) : title}
      appUrl={appUrl}
      locale={locale}
      logoSrc={logoSrc}
      brand={brand}
      reason={t.rich('reason', {
        role,
        account: accountLinkTag(`${appUrl}${TASK_EMAILS_PATH}`, colours),
      })}
    >
      <EmailHeading colours={colours}>{title}</EmailHeading>
      <EmailNote colours={colours}>
        {t.rich('where', { reference, project: projectName, link: taskLinkTag(url, colours) })}
      </EmailNote>
      {items.map((item, index) => (
        <UpdateItem
          // eslint-disable-next-line react/no-array-index-key -- the news is a fixed list, rendered once
          key={index}
          item={item}
          id={`text-${index}`}
          locale={locale}
          appUrl={appUrl}
          reference={reference}
          colours={colours}
        />
      ))}
      <EmailButton colours={colours} href={url}>
        {t('button')}
      </EmailButton>
      <EmailNote colours={colours}>{t('noReply')}</EmailNote>
      <EmailNote colours={colours}>
        {t('signInNote', { days: REQUEST_LINK_DAYS, staff: emailName(brand) })}
      </EmailNote>
    </EmailLayout>
  );
}

/** Example data for the template preview (`pnpm email:dev`). */
TaskUpdateEmail.PreviewProps = {
  ...PREVIEW_BASE,
  reference: 'WEB-12',
  title: 'Update the opening hours on the contact page',
  projectName: 'Website',
  url: 'https://adiutor.dev/api/auth/request-link/sign-in?token=example',
  role: 'assignee',
  items: [
    {
      event: 'comment',
      by: 'Sam Rivera',
      text: {
        text: 'The new hours are in the **attached file**. Can you check them, [@](mention:019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b)?',
        format: 'markdown',
        mentions: { '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b': 'Alex Doe' },
        attachments: [{ name: 'opening-hours.pdf', size: 184_000 }],
      },
    },
    { event: 'status', by: 'Sam Rivera', from: 'todo', to: 'in_progress' },
    { event: 'dueSoon', due: '2026-12-18' },
  ],
} satisfies TaskUpdateEmailProps;

/**
 * Builds the email about what happened to a task.
 *
 * @param to - Recipient address.
 * @param props - Template props.
 * @returns The email, ready to send.
 */
export function taskUpdateEmail(to: string, props: TaskUpdateEmailProps): Promise<Email> {
  return renderEmail(
    to,
    translator(props.locale, 'emails.taskUpdate')('subject', {
      reference: props.reference,
      title: props.title,
    }),
    <TaskUpdateEmail {...props} />,
  );
}
