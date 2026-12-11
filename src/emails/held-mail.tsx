/**
 * @file Email asking someone whether to raise the mail they sent to the
 * support address as a request (decision 0075). Anyone can fake a `From`
 * line, so a mail from an account's address raises nothing: this email goes
 * to the account's own address and its link opens the page where a button
 * raises the mail as them. It never quotes the mail (its subject, text or
 * file names) and says only that a mail came from their address, where to
 * and when.
 */
import EmailButton from '@/components/email/email-button';
import EmailLayout from '@/components/email/email-layout';
import {
  EmailHeading,
  EmailNote,
  EmailParagraph,
  LinkFallback,
} from '@/components/email/email-text';
import { emailColours, emailName } from '@/components/email/theme';
import type { Email } from '@/lib/email';
import { formatDateTime } from '@/lib/format';
import translator from '@/lib/i18n/translator';
import { HELD_MAIL_DAYS } from '@/lib/incoming-mail';

import { type EmailBaseProps, PREVIEW_BASE } from './base-props';
import renderEmail from './render';

/**
 * Props for {@link HeldMailEmail}.
 */
export interface HeldMailEmailProps extends EmailBaseProps {
  /** The support address the mail was sent to. */
  supportAddress: string;
  /** When the mail came (shown in the recipient's language and zone, naming the zone). */
  receivedAt: Date;
  /**
   * The recipient's time zone, e.g. `Europe/Amsterdam`: their own when they
   * saved one, else Adiutor's default (`recipientTimeZone`).
   */
  timeZone: string;
  /** Link to the page where the mail is reviewed and raised. */
  url: string;
}

/**
 * Tells someone a mail came from their address at the support address, and
 * that nothing is raised until they review it on the page the button opens.
 */
export default function HeldMailEmail({
  appUrl,
  supportAddress,
  receivedAt,
  timeZone,
  url,
  locale,
  logoSrc = undefined,
  brand = undefined,
}: HeldMailEmailProps) {
  const t = translator(locale, 'emails.heldMail');
  const colours = emailColours(brand);
  const staff = emailName(brand);
  return (
    <EmailLayout
      preview={t('subject')}
      appUrl={appUrl}
      locale={locale}
      logoSrc={logoSrc}
      brand={brand}
      reason={t('reason', { staff, supportAddress })}
    >
      <EmailHeading colours={colours}>{t('heading')}</EmailHeading>
      <EmailParagraph colours={colours}>
        {t('body', {
          staff,
          supportAddress,
          when: formatDateTime(receivedAt, locale, timeZone, { zoneName: true }),
        })}
      </EmailParagraph>
      <EmailButton colours={colours} href={url}>
        {t('button')}
      </EmailButton>
      <EmailNote colours={colours}>{t('note', { days: HELD_MAIL_DAYS })}</EmailNote>
      <LinkFallback colours={colours} url={url} locale={locale} />
    </EmailLayout>
  );
}

/** Example data for the template preview (`pnpm email:dev`). */
HeldMailEmail.PreviewProps = {
  ...PREVIEW_BASE,
  supportAddress: 'support@adiutor.dev',
  receivedAt: new Date('2026-10-23T14:05:00Z'),
  timeZone: 'Europe/Amsterdam',
  url: 'https://adiutor.dev/mail/example',
} satisfies HeldMailEmailProps;

/**
 * Builds the email that asks whether to raise a mail as a request.
 *
 * @param to - Recipient address: the account's own.
 * @param props - Template props.
 * @returns The email, ready to send.
 */
export function heldMailEmail(to: string, props: HeldMailEmailProps): Promise<Email> {
  return renderEmail(
    to,
    translator(props.locale, 'emails.heldMail')('subject'),
    <HeldMailEmail {...props} />,
  );
}
