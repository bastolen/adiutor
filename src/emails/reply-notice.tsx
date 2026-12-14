/**
 * @file Email telling someone about the reply they emailed about a request
 * (decision 0072): that it wasn't added, and why, or that it was added
 * without some of its files, and which. It goes to the person whose reply
 * address the mail answered, at their account's own address, never to
 * whoever the mail says it's from: a faked sender gets nothing back. It
 * doesn't quote the mail, and links to the request only while they may still
 * open it there.
 */
import { Section, Text } from 'react-email';

import EmailButton from '@/components/email/email-button';
import EmailLayout from '@/components/email/email-layout';
import { EmailHeading, EmailParagraph } from '@/components/email/email-text';
import { type EmailColours, emailColours, emailName, small } from '@/components/email/theme';
import type { Email } from '@/lib/email';
import type { Locale } from '@/lib/i18n/locales';
import translator from '@/lib/i18n/translator';
import type { LeftOutFile, LeftOutFiles, ReplyNoticeNews } from '@/lib/incoming-mail';
import { MAX_ATTACHMENTS_PER_TEXT } from '@/lib/requests';

import { type EmailBaseProps, PREVIEW_BASE } from './base-props';
import renderEmail from './render';

/**
 * Props for {@link ReplyNoticeEmail}.
 */
export interface ReplyNoticeEmailProps extends EmailBaseProps {
  /** The request's number, with the saved prefix (e.g. `AD-142`). */
  reference: string;
  /** What it tells: why the reply wasn't added, or which files were left out of it. */
  news: ReplyNoticeNews;
  /** Link to the request, to reply or attach there; `null` when they may no longer open it. */
  url: string | null;
}

/**
 * The subject: which request the reply was for, and what became of it.
 *
 * @param props - The recipient's language, the request's number and the news.
 * @returns The subject, in the recipient's language.
 */
function subjectOf(props: Pick<ReplyNoticeEmailProps, 'locale' | 'reference' | 'news'>): string {
  const t = translator(props.locale, 'emails.replyNotice');
  return props.news.kind === 'refused'
    ? t('subject', { reference: props.reference })
    : t('filesLeftOut.subject', { reference: props.reference });
}

/**
 * One file left out, by name, with why.
 *
 * @param file - The file.
 * @param locale - The recipient's language.
 * @returns The sentence.
 */
function leftOutLine(file: LeftOutFile, locale: Locale): string {
  const t = translator(locale, 'emails.replyNotice.filesLeftOut');
  switch (file.reason) {
    case 'tooLarge':
      return t('reasons.tooLarge', { name: file.name, maximum: file.maximum });
    case 'tooMany':
      return t('reasons.tooMany', { name: file.name, maximum: MAX_ATTACHMENTS_PER_TEXT });
    default:
      return t(`reasons.${file.reason}`, { name: file.name });
  }
}

/**
 * The files left out of a reply that was added: each by name with why, and
 * how many more.
 */
function LeftOutList({
  leftOut,
  reference,
  staff,
  locale,
  colours,
}: {
  leftOut: LeftOutFiles;
  reference: string;
  staff: string;
  locale: Locale;
  colours: EmailColours;
}) {
  const t = translator(locale, 'emails.replyNotice.filesLeftOut');
  const count = leftOut.files.length + leftOut.more;
  return (
    <>
      <EmailParagraph colours={colours}>{t('added', { count, reference, staff })}</EmailParagraph>
      <Section style={{ margin: '0 0 16px' }}>
        {leftOut.files.map((file, index) => (
          // eslint-disable-next-line react/no-array-index-key -- a fixed list, rendered once; names can repeat
          <Text key={index} style={{ ...small(colours), margin: '0', overflowWrap: 'anywhere' }}>
            {leftOutLine(file, locale)}
          </Text>
        ))}
        {leftOut.more > 0 && (
          <Text style={{ ...small(colours), margin: '0' }}>
            {t('more', { count: leftOut.more })}
          </Text>
        )}
      </Section>
      <EmailParagraph colours={colours}>{t('addThere', { count })}</EmailParagraph>
    </>
  );
}

/**
 * Says the reply to an email about a request wasn't added, why, and what to
 * do instead, or that it was added without some files, and which; with a
 * button to the request while they may open it.
 */
export default function ReplyNoticeEmail({
  appUrl,
  reference,
  news,
  url,
  locale,
  logoSrc = undefined,
  brand = undefined,
}: ReplyNoticeEmailProps) {
  const t = translator(locale, 'emails.replyNotice');
  const colours = emailColours(brand);
  const staff = emailName(brand);
  return (
    <EmailLayout
      preview={subjectOf({ locale, reference, news })}
      appUrl={appUrl}
      locale={locale}
      logoSrc={logoSrc}
      brand={brand}
      reason={t('reason', { staff })}
    >
      {news.kind === 'refused' ? (
        <>
          <EmailHeading colours={colours}>{t('heading')}</EmailHeading>
          <EmailParagraph colours={colours}>{t('notAdded', { reference, staff })}</EmailParagraph>
          <EmailParagraph colours={colours}>{t(`reasons.${news.reason}`)}</EmailParagraph>
          {url && <EmailParagraph colours={colours}>{t('replyThere')}</EmailParagraph>}
        </>
      ) : (
        <>
          <EmailHeading colours={colours}>{t('filesLeftOut.heading')}</EmailHeading>
          <LeftOutList
            leftOut={news.leftOut}
            reference={reference}
            staff={staff}
            locale={locale}
            colours={colours}
          />
        </>
      )}
      {url && (
        <EmailButton colours={colours} href={url}>
          {t('button')}
        </EmailButton>
      )}
    </EmailLayout>
  );
}

/** Example data for the template preview (`pnpm email:dev`). */
ReplyNoticeEmail.PreviewProps = {
  ...PREVIEW_BASE,
  reference: 'AD-142',
  news: {
    kind: 'filesLeftOut',
    leftOut: {
      files: [
        { name: 'winmail.dat', reason: 'type' },
        { name: 'Screen recording.mov', reason: 'tooLarge', maximum: 25 },
      ],
      more: 0,
    },
  },
  url: 'https://adiutor.dev/requests/AD-142',
} satisfies ReplyNoticeEmailProps;

/**
 * Builds the email about a reply by email: not added, or added without some files.
 *
 * @param to - Recipient address: the account's own.
 * @param props - Template props.
 * @returns The email, ready to send.
 */
export function replyNoticeEmail(to: string, props: ReplyNoticeEmailProps): Promise<Email> {
  return renderEmail(to, subjectOf(props), <ReplyNoticeEmail {...props} />);
}
