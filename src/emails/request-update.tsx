/**
 * @file Email telling someone on a request what happened to it: who replied,
 * with the reply, who changed its status, and what put them on it (assigned
 * to them, a text that mentions them, someone who subscribed them). Several
 * pieces of news about one request are one email. A text's files are named
 * under it, never attached or linked: the request's page downloads them.
 * While incoming mail is set up, it can be answered by replying to it
 * (`replyAs`).
 */
import type { ReactNode } from 'react';
import { Section, Text } from 'react-email';

import EmailButton from '@/components/email/email-button';
import EmailLayout from '@/components/email/email-layout';
import EmailMarkdown, { type EmailText } from '@/components/email/email-markdown';
import { EmailHeading, EmailLink, EmailNote, EmailParagraph } from '@/components/email/email-text';
import {
  type EmailColours,
  emailColours,
  emailName,
  paragraph,
  small,
} from '@/components/email/theme';
import type { Email } from '@/lib/email';
import { formatFileSize } from '@/lib/format';
import type { Locale } from '@/lib/i18n/locales';
import translator from '@/lib/i18n/translator';
import { replyMarkerLine } from '@/lib/incoming-mail';
import {
  type EmailReplyKind,
  type RequestAudience,
  type RequestParticipantRole,
  type RequestSide,
  type RequestStatus,
  MOST_STARS,
  statusChangeKind,
} from '@/lib/requests';
import { REQUEST_LINK_DAYS } from '@/lib/sign-in/request-link';

import { type EmailBaseProps, PREVIEW_BASE } from './base-props';
import renderEmail from './render';

/** A text the email shows, with the people it mentions by name and the files attached to it. */
export interface RequestUpdateEmailText extends EmailText {
  /** The files attached to it, oldest first: named, never attached or linked. */
  attachments?: readonly { name: string; size: number }[];
}

/** One thing the email tells its reader. Each names who did it, as the request's page names them. */
export type RequestUpdateEmailItem =
  | {
      /** Someone replied. */
      event: 'reply';
      /** Who. */
      by: string;
      /** The reply, with the people it mentions by name and its files. */
      text: RequestUpdateEmailText;
    }
  | {
      /** Someone wrote an internal note: only ever in an email to the staff. */
      event: 'note';
      /** Who. */
      by: string;
      /** The note, with the people it mentions by name and its files. */
      text: RequestUpdateEmailText;
    }
  | {
      /** Someone changed the status. */
      event: 'status';
      /** Who. */
      by: string;
      /** The side they changed it as: the company's answer to a solution reads differently. */
      bySide: RequestSide;
      /** The status it had. */
      from: RequestStatus;
      /** The status it got. */
      to: RequestStatus;
    }
  | {
      /** Someone assigned the request to the reader. */
      event: 'assigned';
      /** Who. */
      by: string;
    }
  | {
      /** Someone mentioned the reader. */
      event: 'mentioned';
      /** Who. */
      by: string;
      /** Where: in the request's description, a reply, or an internal note (for the staff). */
      where: 'description' | 'reply' | 'note';
      /** The text that mentions them, with its files. */
      text: RequestUpdateEmailText;
    }
  | {
      /** Someone subscribed the reader to the request. */
      event: 'subscribed';
      /** Who. */
      by: string;
    }
  | {
      /** A staff member raised the request for the reader. */
      event: 'raised';
      /** Who. */
      by: string;
      /** Its description, with the people it mentions by name. */
      text: EmailText;
    }
  | {
      /** Someone else raised the request, for a staff member who chose to hear of it. */
      event: 'new';
      /** Who the request says raised it. */
      by: string;
      /** Its description, with the people it mentions by name. */
      text: EmailText;
    }
  | {
      /** The staff received the request the reader raised themselves. */
      event: 'received';
      /** The staff, by their name. */
      by: string;
      /** Its description, with the people it mentions by name. */
      text: EmailText;
    }
  | {
      /** The staff merged the request into another one as a duplicate . */
      event: 'merged';
      /** Who. */
      by: string;
      /** The request it was merged into, which the reader follows now. */
      into: {
        /** Its number as people see it, e.g. "AD-12". */
        reference: string;
        /** Its title, as it is by now. */
        title: string;
      };
    }
  | {
      /** Someone at the company rated the request or changed its rating, told only to the staff. */
      event: 'rated';
      /** Who. */
      by: string;
      /** The stars it gave, from one to five. */
      stars: number;
      /** The stars it replaced; `null` for its first rating. */
      previous: number | null;
      /** The rating's comment, as plain text; `null` without one. */
      comment: string | null;
    };

/**
 * Props for {@link RequestUpdateEmail}.
 */
export interface RequestUpdateEmailProps extends EmailBaseProps {
  /** The request's number as people see it, e.g. "AD-142". */
  reference: string;
  /** The request's title. */
  title: string;
  /**
   * The name of the request's company; `null` for an internal request
   * (decision 0048), which only the staff read.
   */
  companyName: string | null;
  /**
   * The reader's link that signs them in to Adiutor and opens the request
   * (`requestLinkPath`, decision 0036).
   */
  url: string;
  /**
   * Why the reader gets the email: the request is assigned to them, they're
   * subscribed, or they chose emails about new requests (`new`, decision 0064).
   */
  role: RequestUpdateRole;
  /** How to word the request's statuses for the reader. */
  audience: RequestAudience;
  /** What happened, in the order it happened. */
  items: readonly RequestUpdateEmailItem[];
  /**
   * The reader's links that approve or deny the solution the email tells of
   * (decision 0033): only for someone at the company who may answer it.
   */
  answerLinks?: { approve: string; deny: string };
  /**
   * The reader's links that ask for a rating (decision 0079), one per number
   * of stars from 1 to 5: only for someone at the company who may rate the
   * request the email says is done. Each opens the request's rating dialog
   * with those stars chosen; nothing is saved from the email.
   */
  rateLinks?: readonly string[];
  /**
   * What a reply to the email becomes, when it has a reply address (replies
   * by email): a reply, or an internal note for an email that shows one. It
   * then opens with the marker line and says so instead of "replies aren't
   * read".
   */
  replyAs?: EmailReplyKind;
}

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
 * The link to the request, for the `<link>` tag of a message.
 *
 * @param href - The request's address.
 * @param colours - The email's colours.
 */
function requestLinkTag(href: string, colours: EmailColours) {
  return function linkTag(chunks: ReactNode) {
    return (
      <EmailLink href={href} tone="primary" bold colours={colours}>
        {chunks}
      </EmailLink>
    );
  };
}

/**
 * Where someone turns emails about requests off: their account's Preferences
 * tab, at its card for them.
 */
export const REQUEST_EMAILS_PATH = '/account/preferences#request-emails';

/** Where a staff member turns off emails about new requests: their card on the Preferences page. */
export const NEW_REQUEST_EMAILS_PATH = '/account/preferences#new-request-emails';

/** Why someone gets an email about a request: their part in it, or their choice of new requests. */
export type RequestUpdateRole = RequestParticipantRole | 'new';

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
 * its left, formatted as on the request's page (`EmailMarkdown`), with the
 * names and sizes of its files below it.
 *
 * @param props - Component props.
 * @param props.text - The text.
 * @param props.id - A name no other text in the email has.
 * @param props.locale - The email's language.
 * @param props.appUrl - Adiutor's own address, for a text the company reads (its links to the
 *   staff's pages show as text); `null` for an internal note.
 * @param props.colours - The email's colours.
 */
function WrittenText({
  text,
  id,
  locale,
  appUrl,
  colours: colors,
}: {
  text: RequestUpdateEmailText;
  id: string;
  locale: Locale;
  appUrl: string | null;
  colours: EmailColours;
}) {
  const t = translator(locale, 'emails.requestUpdate');
  const files = text.attachments ?? [];
  return (
    <Section
      style={{
        borderLeft: `3px solid ${colors.border}`,
        margin: '0 0 20px',
        padding: '0 0 0 16px',
      }}
    >
      <EmailMarkdown value={text} id={id} locale={locale} appUrl={appUrl} colours={colors} />
      {files.length > 0 && (
        <>
          <Text style={{ ...small(colors), margin: '4px 0' }}>
            {t('files', { count: files.length })}
          </Text>
          {files.map((file, index) => (
            // eslint-disable-next-line react/no-array-index-key -- a fixed list, rendered once; names can repeat
            <Text key={index} style={{ ...small(colors), margin: '0', overflowWrap: 'anywhere' }}>
              {t('file', { name: file.name, size: formatFileSize(file.size, locale) })}
            </Text>
          ))}
        </>
      )}
    </Section>
  );
}

/**
 * One piece of news: a sentence that says who did what, and for a reply or
 * a mention the text itself.
 *
 * @param props - Component props.
 * @param props.item - The news.
 * @param props.id - A name no other piece of news in the email has, for its text.
 * @param props.audience - How to word the request's statuses for the reader.
 * @param props.locale - The email's language.
 * @param props.textAppUrl - Adiutor's own address, for a text the company reads (its links to
 *   the staff's pages show as their text); `null` for a text only the staff read (an internal
 *   request's).
 * @param props.colours - The email's colours.
 */
function UpdateItem({
  item,
  id,
  audience,
  locale,
  textAppUrl,
  colours,
}: {
  item: RequestUpdateEmailItem;
  id: string;
  audience: RequestAudience;
  locale: Locale;
  textAppUrl: string | null;
  colours: EmailColours;
}) {
  const t = translator(locale, 'emails.requestUpdate');
  const tRequests = translator(locale, 'requests');
  const who = { name: item.by, strong: strongTag };
  if (item.event === 'reply') {
    return (
      <Section>
        <EmailParagraph colours={colours}>{t.rich('reply', who)}</EmailParagraph>
        <WrittenText
          colours={colours}
          text={item.text}
          id={id}
          locale={locale}
          appUrl={textAppUrl}
        />
      </Section>
    );
  }
  if (item.event === 'note') {
    // Only the staff read a note: its links to their pages stay links.
    return (
      <Section>
        <EmailParagraph colours={colours}>{t.rich('note', who)}</EmailParagraph>
        <WrittenText colours={colours} text={item.text} id={id} locale={locale} appUrl={null} />
        <EmailNote colours={colours}>{t('noteOnlyStaff')}</EmailNote>
      </Section>
    );
  }
  if (item.event === 'mentioned') {
    return (
      <Section>
        <EmailParagraph colours={colours}>
          {t.rich('mentioned', { ...who, where: item.where })}
        </EmailParagraph>
        <WrittenText
          colours={colours}
          text={item.text}
          id={id}
          locale={locale}
          appUrl={item.where === 'note' ? null : textAppUrl}
        />
        {item.where === 'note' && <EmailNote colours={colours}>{t('noteOnlyStaff')}</EmailNote>}
      </Section>
    );
  }
  if (item.event === 'raised' || item.event === 'new' || item.event === 'received') {
    return (
      <Section>
        <EmailParagraph colours={colours}>{t.rich(item.event, who)}</EmailParagraph>
        <WrittenText
          text={item.text}
          id={id}
          locale={locale}
          appUrl={textAppUrl}
          colours={colours}
        />
      </Section>
    );
  }
  if (item.event === 'status') {
    return (
      <EmailParagraph colours={colours}>
        {t.rich('status', {
          ...who,
          change: statusChangeKind(item.from, item.to, item.bySide),
          // The statuses in the reader's words.
          from: tRequests('status', { status: item.from, audience }),
          to: tRequests('status', { status: item.to, audience }),
        })}
      </EmailParagraph>
    );
  }
  if (item.event === 'merged') {
    return (
      <EmailParagraph colours={colours}>
        {t.rich('merged', { ...who, reference: item.into.reference, title: item.into.title })}
      </EmailParagraph>
    );
  }
  if (item.event === 'rated') {
    let change: 'first' | 'changed' | 'comment' = 'first';
    if (item.previous !== null) {
      change = item.previous === item.stars ? 'comment' : 'changed';
    }
    return (
      <Section>
        <EmailParagraph colours={colours}>
          {t.rich('rated', {
            ...who,
            change,
            from: item.previous ?? 0,
            to: item.stars,
            most: MOST_STARS,
          })}
        </EmailParagraph>
        {item.comment !== null && (
          <Section
            style={{
              borderLeft: `3px solid ${colours.border}`,
              margin: '0 0 20px',
              padding: '0 0 0 16px',
            }}
          >
            {/* Plain text, as it was typed: never Markdown or HTML. */}
            <Text
              style={{
                ...paragraph(colours),
                margin: '0',
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
              }}
            >
              {item.comment}
            </Text>
          </Section>
        )}
      </Section>
    );
  }
  return <EmailParagraph colours={colours}>{t.rich(item.event, who)}</EmailParagraph>;
}

/**
 * Tells the reader what happened to a request they're on: its title and
 * number (a link to it), then each piece of news in the order it happened.
 * A reply, an internal note (only ever in an email to the staff, marked as
 * one), a text that mentions the reader and the description of a request
 * raised for them are shown in full, formatted as
 * on the request's page (`EmailMarkdown`); a status change, an assignment,
 * a subscription and a merge into another request in a sentence, with the statuses worded for the reader.
 * Only the staff read an internal request, so its texts keep their links to
 * the staff's pages, as a note does, and its company reads "Internal".
 * A button opens the request; for someone at the company who may answer a
 * solution the email tells of, Approve and Deny buttons (`answerLinks`, links
 * that work once and only for them) take its place. For someone at the
 * company who may rate a request the email says is done, links for one to
 * five stars ask for a rating (`rateLinks`), each opening the request's
 * rating dialog with those stars chosen. A note says replies to
 * the email aren't read, or, for an email with a reply address (`replyAs`),
 * which opens with the marker line, what a reply becomes. The links to the
 * request sign the reader in (`url`,
 * decision 0036), so a last note says so, and not to forward the email.
 */
export default function RequestUpdateEmail({
  appUrl,
  reference,
  title,
  companyName,
  url,
  role,
  audience,
  items,
  answerLinks = undefined,
  rateLinks = undefined,
  replyAs = undefined,
  locale,
  logoSrc = undefined,
  brand = undefined,
}: RequestUpdateEmailProps) {
  const colours = emailColours(brand);
  const t = translator(locale, 'emails.requestUpdate');
  const [first] = items;
  return (
    <EmailLayout
      preview={first ? t('preview', { event: first.event, name: first.by }) : title}
      appUrl={appUrl}
      locale={locale}
      logoSrc={logoSrc}
      brand={brand}
      {...(replyAs && { replyMarker: replyMarkerLine(t('replyMarker', { kind: replyAs })) })}
      reason={t.rich('reason', {
        role,
        account: accountLinkTag(
          `${appUrl}${role === 'new' ? NEW_REQUEST_EMAILS_PATH : REQUEST_EMAILS_PATH}`,
          colours,
        ),
      })}
    >
      <EmailHeading colours={colours}>{title}</EmailHeading>
      <EmailNote colours={colours}>
        {companyName === null
          ? t.rich('whereInternal', { reference, link: requestLinkTag(url, colours) })
          : t.rich('where', {
              reference,
              company: companyName,
              link: requestLinkTag(url, colours),
            })}
      </EmailNote>
      {items.map((item, index) => (
        <UpdateItem
          // eslint-disable-next-line react/no-array-index-key -- the news is a fixed list, rendered once
          key={index}
          item={item}
          id={`text-${index}`}
          audience={audience}
          locale={locale}
          // Only the staff read an internal request: its links to their pages stay links.
          textAppUrl={companyName === null ? null : appUrl}
          colours={colours}
        />
      ))}
      {rateLinks && rateLinks.length > 0 && (
        <Section>
          <EmailParagraph colours={colours}>{t('rateQuestion')}</EmailParagraph>
          <Text style={{ ...paragraph(colours), margin: '0 0 16px' }}>
            {rateLinks.map((href, index) => (
              <span key={href}>
                {index > 0 && ' · '}
                <EmailLink href={href} tone="primary" bold colours={colours}>
                  {t('rateStars', { stars: index + 1 })}
                </EmailLink>
              </span>
            ))}
          </Text>
          <EmailNote colours={colours}>{t('rateNote')}</EmailNote>
        </Section>
      )}
      {answerLinks ? (
        <Section>
          <EmailParagraph colours={colours}>{t('answerQuestion')}</EmailParagraph>
          <EmailButton colours={colours} href={answerLinks.approve}>
            {t('approve')}
          </EmailButton>
          <EmailButton colours={colours} href={answerLinks.deny} variant="secondary">
            {t('deny')}
          </EmailButton>
          <EmailNote colours={colours}>{t('answerNote')}</EmailNote>
        </Section>
      ) : (
        <EmailButton colours={colours} href={url}>
          {t('button')}
        </EmailButton>
      )}
      <EmailNote colours={colours}>
        {replyAs ? t('replyNote', { kind: replyAs }) : t('noReply')}
      </EmailNote>
      <EmailNote colours={colours}>
        {t('signInNote', { days: REQUEST_LINK_DAYS, staff: emailName(brand) })}
      </EmailNote>
    </EmailLayout>
  );
}

/** Example data for the template preview (`pnpm email:dev`). */
RequestUpdateEmail.PreviewProps = {
  ...PREVIEW_BASE,
  reference: 'AD-142',
  title: 'The printer on the second floor prints blank pages',
  companyName: 'Adiutor',
  url: 'https://adiutor.dev/api/auth/request-link/sign-in?token=example',
  role: 'subscriber',
  audience: 'contributor',
  items: [
    {
      event: 'reply',
      by: 'Sam Doe',
      text: {
        text: [
          'Thanks for the photo. Could you try these two things?',
          '',
          '1. Print the **test page** from the printer’s own menu.',
          '2. Tell us the number on the toner, e.g. `TN-2420`.',
          '',
          '> It worked until Friday.',
          '',
          'That helps: it rules out the driver.',
        ].join('\n'),
        format: 'markdown',
        mentions: {},
        attachments: [
          { name: 'test-page.pdf', size: 184_000 },
          { name: 'printer.log', size: 3_200 },
        ],
      },
    },
    { event: 'status', by: 'Sam Doe', bySide: 'staff', from: 'in_progress', to: 'waiting' },
    { event: 'assigned', by: 'Alex Doe' },
  ],
} satisfies RequestUpdateEmailProps;

/**
 * Builds the email about what happened to a request.
 *
 * @param to - Recipient address.
 * @param props - Template props.
 * @returns The email, ready to send.
 */
export function requestUpdateEmail(to: string, props: RequestUpdateEmailProps): Promise<Email> {
  return renderEmail(
    to,
    translator(props.locale, 'emails.requestUpdate')('subject', {
      reference: props.reference,
      title: props.title,
    }),
    <RequestUpdateEmail {...props} />,
  );
}
