/**
 * @file Email asking someone whether to raise the mail they sent to the
 * support address as a request, or, when its subject named a request they
 * may reply to, whether to add it to that request as a reply (decision
 * 0075). Anyone can fake a `From` line, so a mail from an account's address
 * raises or adds nothing: this email goes to the account's own address and
 * its link opens the page where a button does it as them. It never quotes
 * the mail (its subject, text or file names) and says only that a mail came
 * from their address, where to and when, and for a reply which request it
 * named, by its number.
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
import type { DefaultTimeFormat } from '@/lib/i18n/time-formats';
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
  /** How the recipient's times are written: their own choice, else the default (`recipientTimeFormat`). */
  timeFormat: DefaultTimeFormat;
  /** Link to the page where the mail is reviewed and raised or added. */
  url: string;
  /**
   * For a mail held as a reply, the request it's added to, as people read
   * its number (`AD-12`); `null` or left out for a new request.
   */
  reference?: string | null;
}

/**
 * Tells someone a mail came from their address at the support address, and
 * that nothing is raised (or, for a reply, added to the request it named)
 * until they review it on the page the button opens.
 */
export default function HeldMailEmail({
  appUrl,
  supportAddress,
  receivedAt,
  timeZone,
  timeFormat,
  url,
  reference = null,
  locale,
  logoSrc = undefined,
  brand = undefined,
}: HeldMailEmailProps) {
  const t = translator(locale, 'emails.heldMail');
  const colours = emailColours(brand);
  const staff = emailName(brand);
  const when = formatDateTime(receivedAt, locale, timeZone, timeFormat);
  return (
    <EmailLayout
      preview={reference === null ? t('subject') : t('subjectReply', { reference })}
      appUrl={appUrl}
      locale={locale}
      logoSrc={logoSrc}
      brand={brand}
      reason={t('reason', { staff, supportAddress })}
    >
      <EmailHeading colours={colours}>
        {reference === null ? t('heading') : t('headingReply', { reference })}
      </EmailHeading>
      <EmailParagraph colours={colours}>
        {reference === null
          ? t('body', { staff, supportAddress, when })
          : t('bodyReply', { staff, supportAddress, when, reference })}
      </EmailParagraph>
      <EmailButton colours={colours} href={url}>
        {t('button')}
      </EmailButton>
      <EmailNote colours={colours}>
        {reference === null
          ? t('note', { days: HELD_MAIL_DAYS })
          : t('noteReply', { days: HELD_MAIL_DAYS })}
      </EmailNote>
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
  timeFormat: '24h',
  url: 'https://adiutor.dev/mail/example',
} satisfies HeldMailEmailProps;

/**
 * Builds the email that asks whether to raise a mail as a request, or to add
 * it to the request it named as a reply.
 *
 * @param to - Recipient address: the account's own.
 * @param props - Template props.
 * @returns The email, ready to send.
 */
export function heldMailEmail(to: string, props: HeldMailEmailProps): Promise<Email> {
  const t = translator(props.locale, 'emails.heldMail');
  const { reference = null } = props;
  return renderEmail(
    to,
    reference === null ? t('subject') : t('subjectReply', { reference }),
    <HeldMailEmail {...props} />,
  );
}
