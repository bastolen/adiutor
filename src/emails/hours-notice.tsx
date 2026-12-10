/**
 * @file Email about a company's reserved hours (decision 0071), one template
 * with a wording per kind (`HOURS_NOTICE_KINDS`): its hours are running low
 * or used up by logged time, a bundle of them is about to expire, or hours
 * were added. It goes to the company's Admins and to the staff who chose
 * these emails, in their language (`emails.hoursNotice`). The company is
 * named in the text, so the same sentences read right for both; only the
 * footer, which says why they get it and links to the switch that turns them
 * off, differs. No prices or invoices: those stay outside Adiutor.
 */
import type { ReactNode } from 'react';

import EmailButton from '@/components/email/email-button';
import EmailLayout from '@/components/email/email-layout';
import { EmailHeading, EmailLink, EmailNote, EmailParagraph } from '@/components/email/email-text';
import { type EmailColours, emailColours } from '@/components/email/theme';
import { hoursAndMinutes } from '@/lib/calendar';
import type { Email } from '@/lib/email';
import { formatCalendarDay } from '@/lib/format';
import type { HoursNoticeAudience, HoursNoticeKind } from '@/lib/hours';
import type { Locale } from '@/lib/i18n/locales';
import translator from '@/lib/i18n/translator';

import { type EmailBaseProps, PREVIEW_BASE } from './base-props';
import renderEmail from './render';

/**
 * Where someone turns the emails about reserved hours off: their card on the
 * Preferences page (`HOURS_EMAILS_SECTION` in `src/app/(app)/account/account-messages.ts`).
 */
export const HOURS_EMAILS_PATH = '/account/preferences#hours-emails';

/** The bundle an email about one tells of: one about to expire, or one just added. */
export interface HoursNoticeBundle {
  /** The hours reserved, in minutes. */
  minutes: number;
  /** Its first day, `YYYY-MM-DD`. */
  startsOn: string;
  /** Its last day, `YYYY-MM-DD`, or `null` when it doesn't end. */
  endsOn: string | null;
  /** Its reference, such as a project code, or `null`. */
  reference: string | null;
  /** The minutes left of it today. */
  left: number;
}

/**
 * Props for {@link HoursNoticeEmail}.
 */
export interface HoursNoticeEmailProps extends EmailBaseProps {
  /** What the email tells of. */
  kind: HoursNoticeKind;
  /** Who it's for, which only the footer follows. */
  audience: HoursNoticeAudience;
  /** The company's name. */
  company: string;
  /**
   * The minutes the company has left today, below zero when it went over;
   * `null` before a bundle has started, when there's no balance to tell.
   */
  left: number | null;
  /** What reserved hours are low below, in minutes (`hours.low_minutes`). */
  lowMinutes: number;
  /** The bundle, for an email about one (`expiring`, `added`); `null` otherwise. */
  bundle: HoursNoticeBundle | null;
  /** Link to the company's Hours tab. */
  url: string;
}

/**
 * Writes an amount of time as the app does ("1 h 30 min"), in a language.
 *
 * @param locale - The language.
 * @param minutes - The minutes, never below zero.
 * @returns The text.
 */
function duration(locale: Locale, minutes: number): string {
  return translator(locale, 'common.duration')('text', hoursAndMinutes(minutes));
}

/**
 * The link to the account's switch, for the `<account>` tag of the footer.
 *
 * @param href - The switch's address.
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
 * The subject of an email about reserved hours, which is also its preview.
 *
 * @param props - The email's props.
 * @returns The subject.
 */
function hoursNoticeSubject(props: HoursNoticeEmailProps): string {
  const t = translator(props.locale, 'emails.hoursNotice');
  const day = props.bundle?.endsOn ?? props.bundle?.startsOn ?? '';
  return t('subject', {
    kind: props.kind,
    company: props.company,
    day: day === '' ? '' : formatCalendarDay(day, props.locale),
  });
}

/** What {@link hoursNoticeBody} reads of the email's props. */
type BodyProps = Pick<
  HoursNoticeEmailProps,
  'kind' | 'company' | 'left' | 'lowMinutes' | 'bundle' | 'locale'
>;

/**
 * What the email says about the balance or the bundle, a paragraph each.
 *
 * @param props - What it reads of the email's props.
 * @returns The paragraphs' texts.
 */
function hoursNoticeBody(props: BodyProps): string[] {
  const { kind, company, left, lowMinutes, bundle, locale } = props;
  const t = translator(locale, 'emails.hoursNotice');
  /**
   * Writes an amount of time, never below zero.
   *
   * @param minutes - The minutes.
   * @returns The text.
   */
  const time = (minutes: number) => duration(locale, Math.max(0, minutes));
  const balance = left !== null && left > 0 ? [t('balance', { company, left: time(left) })] : [];
  if (kind === 'low') {
    return [t('low', { company, left: time(left ?? 0), limit: time(lowMinutes) })];
  }
  if (kind === 'usedUp') {
    return [
      t('usedUp', { company }),
      ...(left !== null && left < 0 ? [t('over', { over: time(-left) })] : []),
    ];
  }
  if (bundle === null) {
    return balance;
  }
  if (kind === 'expiring') {
    return [
      t('expiring', {
        hours: time(bundle.minutes),
        day: formatCalendarDay(bundle.endsOn ?? bundle.startsOn, locale),
        left: time(bundle.left),
      }),
    ];
  }
  return [
    t('added', {
      company,
      hours: time(bundle.minutes),
      start: formatCalendarDay(bundle.startsOn, locale),
      ends: bundle.endsOn === null ? 'no' : 'yes',
      end: bundle.endsOn === null ? '' : formatCalendarDay(bundle.endsOn, locale),
    }),
    ...balance,
  ];
}

/**
 * Says what happened to the company's reserved hours, with the bundle's
 * reference where there is one and a link to its Hours tab.
 */
export default function HoursNoticeEmail(props: HoursNoticeEmailProps) {
  const {
    appUrl,
    kind,
    audience,
    company,
    left,
    lowMinutes,
    bundle,
    url,
    locale,
    logoSrc = undefined,
    brand = undefined,
  } = props;
  const t = translator(locale, 'emails.hoursNotice');
  const colours = emailColours(brand);
  return (
    <EmailLayout
      preview={hoursNoticeSubject(props)}
      appUrl={appUrl}
      locale={locale}
      logoSrc={logoSrc}
      brand={brand}
      reason={t.rich('reason', {
        audience,
        company,
        account: accountLinkTag(`${appUrl}${HOURS_EMAILS_PATH}`, colours),
      })}
    >
      <EmailHeading colours={colours}>{t('heading', { kind })}</EmailHeading>
      {hoursNoticeBody({ kind, company, left, lowMinutes, bundle, locale }).map((text) => (
        <EmailParagraph key={text} colours={colours}>
          {text}
        </EmailParagraph>
      ))}
      {bundle?.reference && (kind === 'expiring' || kind === 'added') && (
        <EmailNote colours={colours}>{t('reference', { reference: bundle.reference })}</EmailNote>
      )}
      <EmailButton colours={colours} href={url}>
        {t('button')}
      </EmailButton>
    </EmailLayout>
  );
}

/** Example data for the template preview (`pnpm email:dev`). */
HoursNoticeEmail.PreviewProps = {
  ...PREVIEW_BASE,
  kind: 'expiring',
  audience: 'company',
  company: 'Adiutor Alpha',
  left: 13 * 60 + 15,
  lowMinutes: 120,
  bundle: {
    minutes: 10 * 60,
    startsOn: '2026-10-01',
    endsOn: '2026-12-31',
    reference: 'RES-0042',
    left: 3 * 60 + 15,
  },
  url: 'https://adiutor.dev/companies/adiutor-alpha/hours',
} satisfies HoursNoticeEmailProps;

/**
 * Builds an email about a company's reserved hours.
 *
 * @param to - Recipient address.
 * @param props - Template props.
 * @returns The email, ready to send.
 */
export function hoursNoticeEmail(to: string, props: HoursNoticeEmailProps): Promise<Email> {
  return renderEmail(to, hoursNoticeSubject(props), <HoursNoticeEmail {...props} />);
}
