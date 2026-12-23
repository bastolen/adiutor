/**
 * @file Email telling each staff Admin, the one who made the change too,
 * that signing in with GitHub, Google or Microsoft was set up, changed or turned off in
 * Settings: it decides how people get in, and turning GitHub off ends the
 * second step it gave, so a change nobody recognises gets noticed.
 */
import EmailButton from '@/components/email/email-button';
import EmailLayout from '@/components/email/email-layout';
import { EmailHeading, EmailParagraph } from '@/components/email/email-text';
import { emailColours, emailName } from '@/components/email/theme';
import type { Email } from '@/lib/email';
import translator from '@/lib/i18n/translator';
import type { SignInProviderChangeKind } from '@/lib/sign-in/oauth-providers';

import { type EmailBaseProps, PREVIEW_BASE } from './base-props';
import renderEmail from './render';

/**
 * Props for {@link SignInProviderChangedEmail}.
 */
export interface SignInProviderChangedEmailProps extends EmailBaseProps {
  /** The provider's name, e.g. "GitHub". */
  provider: string;
  /** What happened to its sign-in. */
  change: SignInProviderChangeKind;
  /** Whether the provider's two-factor authentication counts as a second step while it's on. */
  givesMfa: boolean;
  /** The staff Admin who changed it (name or email), if their account still exists. */
  byName: string | null;
  /** Link to the providers' card of Settings. */
  url: string;
}

/**
 * The subject, which says what happened to which provider's sign-in.
 *
 * @param props - The recipient's language, the brand, the provider and the change.
 * @returns The subject, in the recipient's language.
 */
function subjectOf(
  props: Pick<SignInProviderChangedEmailProps, 'locale' | 'brand' | 'provider' | 'change'>,
): string {
  const { locale, brand, provider, change } = props;
  return translator(locale, 'emails.signInProviderChanged')('subject', {
    change,
    provider,
    staff: emailName(brand),
  });
}

/**
 * Names the provider, what happened to its sign-in and who did it, says that
 * the second step it gave is gone when it was turned off, and what to do if
 * the recipient doesn't recognise it, and links to the providers' card.
 * Without the device or IP address of whoever made the change.
 */
export default function SignInProviderChangedEmail({
  appUrl,
  provider,
  change,
  givesMfa,
  byName,
  url,
  locale,
  logoSrc = undefined,
  brand = undefined,
}: SignInProviderChangedEmailProps) {
  const t = translator(locale, 'emails.signInProviderChanged');
  const colours = emailColours(brand);
  const staff = emailName(brand);
  return (
    <EmailLayout
      preview={subjectOf({ locale, brand, provider, change })}
      appUrl={appUrl}
      locale={locale}
      logoSrc={logoSrc}
      brand={brand}
      reason={t('reason', { staff })}
    >
      <EmailHeading colours={colours}>{t('heading', { change, provider })}</EmailHeading>
      <EmailParagraph colours={colours}>
        {byName
          ? t('madeBy', { by: byName, change, provider, staff })
          : t('made', { change, provider, staff })}
      </EmailParagraph>
      {change === 'turned_off' && givesMfa && (
        <EmailParagraph colours={colours}>{t('mfaEnds', { provider })}</EmailParagraph>
      )}
      <EmailParagraph colours={colours}>{t('advice')}</EmailParagraph>
      <EmailButton colours={colours} href={url}>
        {t('button')}
      </EmailButton>
    </EmailLayout>
  );
}

/** Example data for the template preview (`pnpm email:dev`). */
SignInProviderChangedEmail.PreviewProps = {
  ...PREVIEW_BASE,
  provider: 'GitHub',
  change: 'turned_off',
  givesMfa: true,
  byName: 'Alex Doe',
  url: 'https://adiutor.dev/admin/settings#sign-in-providers',
} satisfies SignInProviderChangedEmailProps;

/**
 * Builds the "signing in with a provider changed" email.
 *
 * @param to - Recipient address: a staff Admin.
 * @param props - Template props.
 * @returns The email, ready to send.
 */
export function signInProviderChangedEmail(
  to: string,
  props: SignInProviderChangedEmailProps,
): Promise<Email> {
  return renderEmail(to, subjectOf(props), <SignInProviderChangedEmail {...props} />);
}
