/**
 * @file Email telling the other staff Admins that one of them planned to
 * delete a project (decision 0100) or a company (decision 0104) for good:
 * what goes, when, and that any staff Admin can cancel it until then.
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

/** What's to be deleted: a project, by its key and name, or a company, by its name. */
export type DeletionTarget =
  { kind: 'project'; key: string; name: string } | { kind: 'company'; name: string };

/**
 * Props for {@link DeletionPlannedEmail}.
 */
export interface DeletionPlannedEmailProps extends EmailBaseProps {
  /** What's to be deleted. */
  target: DeletionTarget;
  /** When it's due (shown in the recipient's language and zone, naming the zone). */
  dueAt: Date;
  /** The recipient's time zone, e.g. `Europe/Amsterdam`. */
  timeZone: string;
  /** How the recipient's times are written: their own choice, else the default. */
  timeFormat: DefaultTimeFormat;
  /** The staff Admin who planned it (name or email), if their account still exists. */
  byName: string | null;
  /** Link to the project's or the company's Settings, where it can be cancelled. */
  url: string;
}

/**
 * The messages for what's to be deleted: a company's have a namespace of
 * their own, since every sentence says something else.
 *
 * @param locale - The recipient's language.
 * @param target - What's to be deleted.
 * @returns The translator.
 */
function messagesFor(locale: DeletionPlannedEmailProps['locale'], target: DeletionTarget) {
  return translator(
    locale,
    target.kind === 'company' ? 'emails.deletionPlanned.company' : 'emails.deletionPlanned',
  );
}

/**
 * The subject, which names the project by its key and name, or the company
 * by its name.
 *
 * @param props - The email's props.
 * @param props.locale - The recipient's language.
 * @param props.target - What's to be deleted.
 * @returns The subject, in the recipient's language.
 */
function subjectOf({
  locale,
  target,
}: Pick<DeletionPlannedEmailProps, 'locale' | 'target'>): string {
  return messagesFor(locale, target)('subject', target);
}

/**
 * Says who planned to delete which project or company and when it's due,
 * what goes with it, and that it can still be cancelled, and links to where.
 */
export default function DeletionPlannedEmail({
  appUrl,
  target,
  dueAt,
  timeZone,
  timeFormat,
  byName,
  url,
  locale,
  logoSrc = undefined,
  brand = undefined,
}: DeletionPlannedEmailProps) {
  const t = messagesFor(locale, target);
  const colours = emailColours(brand);
  const when = formatDateTime(dueAt, locale, timeZone, timeFormat);
  return (
    <EmailLayout
      preview={subjectOf({ locale, target })}
      appUrl={appUrl}
      locale={locale}
      logoSrc={logoSrc}
      brand={brand}
      reason={t('reason', { staff: emailName(brand) })}
    >
      <EmailHeading colours={colours}>{t('heading', target)}</EmailHeading>
      <EmailParagraph colours={colours}>
        {byName
          ? t('plannedBy', { ...target, by: byName, when })
          : t('planned', { ...target, when })}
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
  target: { kind: 'project', key: 'WEB', name: 'New website' },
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
