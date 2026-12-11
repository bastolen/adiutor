/**
 * @file Email telling each staff Admin, the one who made the change too,
 * that the mailbox emailed replies are read from changed, or that replies by
 * email were turned off: whoever controls that mailbox reads every reply, so
 * a change nobody recognises gets noticed.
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
 * Props for {@link IncomingMailChangedEmail}.
 */
export interface IncomingMailChangedEmailProps extends EmailBaseProps {
  /** The new mailbox, as `host:port`, or `null` when replies by email were turned off. */
  mailbox: string | null;
  /**
   * The address replies go to, read when the email is sent: what the change
   * pointed replies at. `null` when replies by email are off by then.
   */
  replyAddress: string | null;
  /** Whether the change gave replies another address than before. */
  replyAddressChanged: boolean;
  /** The staff Admin who changed it (name or email), if their account still exists. */
  byName: string | null;
  /** Link to the Incoming mail card of Settings. */
  url: string;
}

/**
 * The subject: another mailbox, or replies by email turned off.
 *
 * @param props - The recipient's language, the brand and the new mailbox.
 * @returns The subject, in the recipient's language.
 */
function subjectOf(
  props: Pick<IncomingMailChangedEmailProps, 'locale' | 'brand' | 'mailbox'>,
): string {
  const t = translator(props.locale, 'emails.incomingMailChanged');
  const staff = emailName(props.brand);
  return props.mailbox === null ? t('subjectOff', { staff }) : t('subject', { staff });
}

/**
 * The sentence naming the change: who made it, when their account still
 * exists, and the new mailbox, or that replies by email were turned off.
 *
 * @param props - The recipient's language, the brand, the new mailbox and who changed it.
 * @returns The sentence, in the recipient's language.
 */
function changeOf(
  props: Pick<IncomingMailChangedEmailProps, 'locale' | 'brand' | 'mailbox' | 'byName'>,
): string {
  const t = translator(props.locale, 'emails.incomingMailChanged');
  const staff = emailName(props.brand);
  const { mailbox, byName } = props;
  if (mailbox === null) {
    return byName ? t('turnedOffBy', { by: byName, staff }) : t('turnedOff', { staff });
  }
  return byName ? t('changedBy', { by: byName, mailbox, staff }) : t('changed', { mailbox, staff });
}

/**
 * Names who changed the mailbox and the new one, and the address replies go
 * to, saying when that changed too (or that replies by email were turned
 * off), says why it matters and what to do if the recipient
 * doesn't recognise it, and links to the Incoming mail card. Without the
 * device or IP address of whoever made the change.
 */
export default function IncomingMailChangedEmail({
  appUrl,
  mailbox,
  replyAddress,
  replyAddressChanged,
  byName,
  url,
  locale,
  logoSrc = undefined,
  brand = undefined,
}: IncomingMailChangedEmailProps) {
  const t = translator(locale, 'emails.incomingMailChanged');
  const colours = emailColours(brand);
  const staff = emailName(brand);
  return (
    <EmailLayout
      preview={subjectOf({ locale, brand, mailbox })}
      appUrl={appUrl}
      locale={locale}
      logoSrc={logoSrc}
      brand={brand}
      reason={t('reason', { staff })}
    >
      <EmailHeading colours={colours}>
        {mailbox === null ? t('headingOff') : t('heading')}
      </EmailHeading>
      <EmailParagraph colours={colours}>
        {changeOf({ locale, brand, mailbox, byName })}
      </EmailParagraph>
      {mailbox !== null && replyAddress !== null && (
        <EmailParagraph colours={colours}>
          {replyAddressChanged
            ? t('replyAddressChanged', { replyAddress })
            : t('repliesGoTo', { replyAddress })}
        </EmailParagraph>
      )}
      <EmailParagraph colours={colours}>
        {mailbox === null ? t('adviceOff', { staff }) : t('advice', { staff })}
      </EmailParagraph>
      <EmailButton colours={colours} href={url}>
        {t('button')}
      </EmailButton>
    </EmailLayout>
  );
}

/** Example data for the template preview (`pnpm email:dev`). */
IncomingMailChangedEmail.PreviewProps = {
  ...PREVIEW_BASE,
  mailbox: 'imap.adiutor.dev:993',
  replyAddress: 'support@adiutor.dev',
  replyAddressChanged: true,
  byName: 'Alex Doe',
  url: 'https://adiutor.dev/admin/settings/integrations#incoming-mail',
} satisfies IncomingMailChangedEmailProps;

/**
 * Builds the "the mailbox for replies changed" email.
 *
 * @param to - Recipient address: a staff Admin.
 * @param props - Template props.
 * @returns The email, ready to send.
 */
export function incomingMailChangedEmail(
  to: string,
  props: IncomingMailChangedEmailProps,
): Promise<Email> {
  return renderEmail(to, subjectOf(props), <IncomingMailChangedEmail {...props} />);
}
