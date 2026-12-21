/**
 * @file Email telling the other staff Admins that one of them planned to
 * delete a project for good (decision 0100): what goes, when, and that any
 * staff Admin can cancel it until then.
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
 * Props for {@link DeletionPlannedEmail}.
 */
export interface DeletionPlannedEmailProps extends EmailBaseProps {
  /** The project that's to be deleted. */
  project: { key: string; name: string };
  /** When it's due (shown in the recipient's language and zone, naming the zone). */
  dueAt: Date;
  /** The recipient's time zone, e.g. `Europe/Amsterdam`. */
  timeZone: string;
  /** How the recipient's times are written: their own choice, else the default. */
  timeFormat: DefaultTimeFormat;
  /** The staff Admin who planned it (name or email), if their account still exists. */
  byName: string | null;
  /** Link to the project's Settings, where it can be cancelled. */
  url: string;
}

/**
 * The subject, which names the project by its key and name.
 *
 * @param props - The email's props.
 * @param props.locale - The recipient's language.
 * @param props.project - The project.
 * @returns The subject, in the recipient's language.
 */
function subjectOf({
  locale,
  project,
}: Pick<DeletionPlannedEmailProps, 'locale' | 'project'>): string {
  return translator(locale, 'emails.deletionPlanned')('subject', project);
}

/**
 * Says who planned to delete which project and when it's due, what goes with
 * it, and that it can still be cancelled, and links to where.
 */
export default function DeletionPlannedEmail({
  appUrl,
  project,
  dueAt,
  timeZone,
  timeFormat,
  byName,
  url,
  locale,
  logoSrc = undefined,
  brand = undefined,
}: DeletionPlannedEmailProps) {
  const t = translator(locale, 'emails.deletionPlanned');
  const colours = emailColours(brand);
  const when = formatDateTime(dueAt, locale, timeZone, timeFormat);
  return (
    <EmailLayout
      preview={subjectOf({ locale, project })}
      appUrl={appUrl}
      locale={locale}
      logoSrc={logoSrc}
      brand={brand}
      reason={t('reason', { staff: emailName(brand) })}
    >
      <EmailHeading colours={colours}>{t('heading', project)}</EmailHeading>
      <EmailParagraph colours={colours}>
        {byName
          ? t('plannedBy', { ...project, by: byName, when })
          : t('planned', { ...project, when })}
      </EmailParagraph>
      <EmailParagraph colours={colours}>{t('goes')}</EmailParagraph>
      <EmailParagraph colours={colours}>{t('cancel')}</EmailParagraph>
      <EmailButton colours={colours} href={url}>
        {t('button')}
      </EmailButton>
    </EmailLayout>
  );
}

/** Example data for the template preview (`pnpm email:dev`). */
DeletionPlannedEmail.PreviewProps = {
  ...PREVIEW_BASE,
  project: { key: 'WEB', name: 'New website' },
  dueAt: new Date('2027-01-04T13:00:00Z'),
  timeZone: 'Europe/Amsterdam',
  timeFormat: '24h',
  byName: 'Alex Doe',
  url: 'https://adiutor.dev/projects/WEB/settings',
} satisfies DeletionPlannedEmailProps;

/**
 * Builds the "a deletion was planned" email.
 *
 * @param to - Recipient address: a staff Admin.
 * @param props - Template props.
 * @returns The email, ready to send.
 */
export function deletionPlannedEmail(to: string, props: DeletionPlannedEmailProps): Promise<Email> {
  return renderEmail(to, subjectOf(props), <DeletionPlannedEmail {...props} />);
}
