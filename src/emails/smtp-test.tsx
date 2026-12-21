/**
 * @file Email that tries a mail server before the mail server card of Settings
 * saves it: sent through that server to the staff Admin who's saving it, so
 * it only counts once the server took it.
 */
import EmailButton from '@/components/email/email-button';
import EmailLayout from '@/components/email/email-layout';
import { EmailHeading, EmailParagraph } from '@/components/email/email-text';
import { emailColours, emailName } from '@/components/email/theme';
import type { Email } from '@/lib/email';
import translator from '@/lib/i18n/translator';

import { type EmailBaseProps, PREVIEW_BASE } from './base-props';
import renderEmail from './render';

/**
 * Why the test email is sent: a staff Admin is saving the mail server
 * (Settings), or checks the one in use (the setup's server check).
 */
export type SmtpTestPurpose = 'saving' | 'checking';

/**
 * Props for {@link SmtpTestEmail}.
 */
export interface SmtpTestEmailProps extends EmailBaseProps {
  /** Why it's sent: to try a mail server before it's saved, or the one in use. */
  purpose: SmtpTestPurpose;
  /** The mail server being tried, as `host:port`. */
  server: string;
  /** Link to the mail server card of Settings. */
  url: string;
}

/**
 * Says the email came through the mail server being tried, so it can be
 * saved, and links back to the mail server card.
 */
export default function SmtpTestEmail({
  appUrl,
  server,
  purpose,
  url,
  locale,
  logoSrc = undefined,
  brand = undefined,
}: SmtpTestEmailProps) {
  const t = translator(locale, 'emails.smtpTest');
  const colours = emailColours(brand);
  const staff = emailName(brand);
  return (
    <EmailLayout
      preview={t('subject', { staff })}
      appUrl={appUrl}
      locale={locale}
      logoSrc={logoSrc}
      brand={brand}
      reason={purpose === 'checking' ? t('checking.reason') : t('reason', { staff })}
    >
      <EmailHeading colours={colours}>{t('heading')}</EmailHeading>
      <EmailParagraph colours={colours}>
        {purpose === 'checking'
          ? t('checking.body', { server, staff })
          : t('body', { server, staff })}
      </EmailParagraph>
      <EmailButton colours={colours} href={url}>
        {t('button')}
      </EmailButton>
    </EmailLayout>
  );
}

/** Example data for the template preview (`pnpm email:dev`). */
SmtpTestEmail.PreviewProps = {
  ...PREVIEW_BASE,
  server: 'smtp.adiutor.dev:587',
  purpose: 'saving',
  url: 'https://adiutor.dev/admin/settings#email-settings',
} satisfies SmtpTestEmailProps;

/**
 * Builds the mail server's test email.
 *
 * @param to - Recipient address: the staff Admin who's trying the mail server.
 * @param props - Template props.
 * @returns The email, ready to send.
 */
export function smtpTestEmail(to: string, props: SmtpTestEmailProps): Promise<Email> {
  return renderEmail(
    to,
    translator(props.locale, 'emails.smtpTest')('subject', { staff: emailName(props.brand) }),
    <SmtpTestEmail {...props} />,
  );
}
