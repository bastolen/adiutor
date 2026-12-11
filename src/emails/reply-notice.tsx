/**
 * @file Email telling someone their emailed reply wasn't added to its
 * request, and why (decision 0072). It goes to the person whose reply address
 * the mail answered, at their account's own address, never to whoever the
 * mail says it's from: a faked sender gets nothing back. It doesn't quote the
 * mail, and links to the request only while they may still open it there.
 */
import EmailButton from '@/components/email/email-button';
import EmailLayout from '@/components/email/email-layout';
import { EmailHeading, EmailParagraph } from '@/components/email/email-text';
import { emailColours, emailName } from '@/components/email/theme';
import type { Email } from '@/lib/email';
import translator from '@/lib/i18n/translator';
import type { ReplyRefusal } from '@/lib/incoming-mail';

import { type EmailBaseProps, PREVIEW_BASE } from './base-props';
import renderEmail from './render';

/**
 * Props for {@link ReplyNoticeEmail}.
 */
export interface ReplyNoticeEmailProps extends EmailBaseProps {
  /** The request's number, with the saved prefix (e.g. `AD-142`). */
  reference: string;
  /** Why the reply wasn't added. */
  reason: ReplyRefusal;
  /** Link to the request, to reply there; `null` when they may no longer open it. */
  url: string | null;
}

/**
 * The subject: which request the reply was for.
 *
 * @param props - The recipient's language and the request's number.
 * @returns The subject, in the recipient's language.
 */
function subjectOf(props: Pick<ReplyNoticeEmailProps, 'locale' | 'reference'>): string {
  return translator(props.locale, 'emails.replyNotice')('subject', { reference: props.reference });
}

/**
 * Says the reply to an email about a request wasn't added, why, and what to
 * do instead, with a button to the request while they may open it.
 */
export default function ReplyNoticeEmail({
  appUrl,
  reference,
  reason,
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
      preview={subjectOf({ locale, reference })}
      appUrl={appUrl}
      locale={locale}
      logoSrc={logoSrc}
      brand={brand}
      reason={t('reason', { staff })}
    >
      <EmailHeading colours={colours}>{t('heading')}</EmailHeading>
      <EmailParagraph colours={colours}>{t('notAdded', { reference, staff })}</EmailParagraph>
      <EmailParagraph colours={colours}>{t(`reasons.${reason}`)}</EmailParagraph>
      {url && (
        <>
          <EmailParagraph colours={colours}>{t('replyThere')}</EmailParagraph>
          <EmailButton colours={colours} href={url}>
            {t('button')}
          </EmailButton>
        </>
      )}
    </EmailLayout>
  );
}

/** Example data for the template preview (`pnpm email:dev`). */
ReplyNoticeEmail.PreviewProps = {
  ...PREVIEW_BASE,
  reference: 'AD-142',
  reason: 'empty',
  url: 'https://adiutor.dev/requests/142',
} satisfies ReplyNoticeEmailProps;

/**
 * Builds the "your reply wasn't added" email.
 *
 * @param to - Recipient address: the account's own.
 * @param props - Template props.
 * @returns The email, ready to send.
 */
export function replyNoticeEmail(to: string, props: ReplyNoticeEmailProps): Promise<Email> {
  return renderEmail(to, subjectOf(props), <ReplyNoticeEmail {...props} />);
}
