/**
 * @file Email telling whoever asked for a copy of a company's data that it's
 * ready to download, or that it couldn't be made (decision 0102). It links to
 * the company's Data tab, never to the file itself.
 */
import EmailButton from '@/components/email/email-button';
import EmailLayout from '@/components/email/email-layout';
import { EmailHeading, EmailParagraph } from '@/components/email/email-text';
import { emailColours, emailName } from '@/components/email/theme';
import type { Email } from '@/lib/email';
import { formatDateTime } from '@/lib/format';
import type { DefaultTimeFormat } from '@/lib/i18n/time-formats';
import translator from '@/lib/i18n/translator';

import { type EmailBaseProps, PREVIEW_BASE } from './base-props';
import renderEmail from './render';

/**
 * Props for {@link CompanyCopyFinishedEmail}.
 */
export interface CompanyCopyFinishedEmailProps extends EmailBaseProps {
  /** The company's name. */
  company: string;
  /** Whether the copy is ready; otherwise it couldn't be made. */
  ready: boolean;
  /** Until when it can be downloaded (shown in the recipient's language and zone, named). */
  endsAt: Date;
  /** The recipient's time zone, e.g. `Europe/Amsterdam`. */
  timeZone: string;
  /** How the recipient's times are written: their own choice, else the default. */
  timeFormat: DefaultTimeFormat;
  /** Link to the company's Data tab. */
  url: string;
}

/**
 * The subject, which names the company.
 *
 * @param props - The email's props.
 * @param props.locale - The recipient's language.
 * @param props.company - The company's name.
 * @param props.ready - Whether the copy is ready.
 * @returns The subject, in the recipient's language.
 */
function subjectOf({
  locale,
  company,
  ready,
}: Pick<CompanyCopyFinishedEmailProps, 'locale' | 'company' | 'ready'>): string {
  const t = translator(locale, 'emails.companyCopyFinished');
  return ready ? t('ready.subject', { company }) : t('failed.subject', { company });
}

/**
 * Says that the copy is ready and until when, or that it couldn't be made,
 * and links to the Data tab.
 */
export default function CompanyCopyFinishedEmail({
  appUrl,
  company,
  ready,
  endsAt,
  timeZone,
  timeFormat,
  url,
  locale,
  logoSrc = undefined,
  brand = undefined,
}: CompanyCopyFinishedEmailProps) {
  const t = translator(locale, 'emails.companyCopyFinished');
  const colours = emailColours(brand);
  return (
    <EmailLayout
      preview={subjectOf({ locale, company, ready })}
      appUrl={appUrl}
      locale={locale}
      logoSrc={logoSrc}
      brand={brand}
      reason={t('reason', { staff: emailName(brand) })}
    >
      <EmailHeading colours={colours}>
        {ready ? t('ready.heading', { company }) : t('failed.heading', { company })}
      </EmailHeading>
      <EmailParagraph colours={colours}>
        {ready
          ? t('ready.body', { when: formatDateTime(endsAt, locale, timeZone, timeFormat) })
          : t('failed.body')}
      </EmailParagraph>
      {ready && <EmailParagraph colours={colours}>{t('ready.careful')}</EmailParagraph>}
      <EmailButton colours={colours} href={url}>
        {ready ? t('ready.button') : t('failed.button')}
      </EmailButton>
    </EmailLayout>
  );
}

/** Example data for the template preview (`pnpm email:dev`). */
CompanyCopyFinishedEmail.PreviewProps = {
  ...PREVIEW_BASE,
  company: 'Adiutor',
  ready: true,
  endsAt: new Date('2027-01-04T13:00:00Z'),
  timeZone: 'Europe/Amsterdam',
  timeFormat: '24h',
  url: 'https://adiutor.dev/companies/adiutor/data',
} satisfies CompanyCopyFinishedEmailProps;

/**
 * Builds the email about a finished copy.
 *
 * @param to - Recipient address: whoever asked for the copy.
 * @param props - Template props.
 * @returns The email, ready to send.
 */
export function companyCopyFinishedEmail(
  to: string,
  props: CompanyCopyFinishedEmailProps,
): Promise<Email> {
  return renderEmail(to, subjectOf(props), <CompanyCopyFinishedEmail {...props} />);
}
