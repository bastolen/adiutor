/**
 * @file The Sign-in card of the Security page, with a row for the user's
 * password and one for whether staff may sign in as them ("Sign in as", see
 * docs/decisions/0017-staff-sign-in-as-users.md). Setting a first password
 * may need a confirmation, which comes back here (`#sign-in`), and the
 * security email after a staff member signed in as the user links here too.
 * Text from `account.security`.
 */
import { useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import SettingSwitch, { OnOffBadge } from '@/components/ui/setting-switch';
import { IMPERSONATION_MINUTES } from '@/lib/authz/impersonation';

import { FORMER_SIGN_IN_SECTIONS, SIGN_IN_SECTION } from '../account-sections';
import { staffSignInAction } from './actions';
import PasswordDialog from './password-dialog';

/** Props for {@link SignInCard}. */
interface SignInCardProps {
  /** Whether the user has a password. */
  hasPassword: boolean;
  /**
   * Why a first password can't be set (it would take away the MFA the user's
   * role requires, see `mfaDowngradeBlocks`), or `null` when it can.
   */
  passwordBlockedReason: string | null;
  /** Whether staff may sign in as the user now. */
  staffAllowed: boolean;
}

/**
 * The two rows, each saying what it's set to. A first password that can't be
 * set has no button, only the reason.
 */
export default function SignInCard({
  hasPassword,
  passwordBlockedReason,
  staffAllowed,
}: SignInCardProps) {
  const t = useTranslations('account.security');
  const passwordBlocked = !hasPassword && passwordBlockedReason !== null;
  return (
    <Card
      id={SIGN_IN_SECTION}
      formerIds={FORMER_SIGN_IN_SECTIONS}
      title={t('signIn.title')}
      description={t('signIn.description')}
      flush
    >
      <SettingList>
        <SettingRow
          name={t('password.title')}
          value={
            hasPassword ? (
              <>
                {/* Always twelve: never how long the password is. */}
                <span aria-hidden>{'•'.repeat(12)}</span>
                <span className="sr-only">{t('password.isSet')}</span>
              </>
            ) : (
              t('password.notSet')
            )
          }
          note={
            passwordBlocked
              ? passwordBlockedReason
              : t(hasPassword ? 'password.descriptionChange' : 'password.descriptionSet')
          }
        >
          {!passwordBlocked && <PasswordDialog hasPassword={hasPassword} />}
        </SettingRow>
        <SettingRow
          name={t('staffSignIn.title')}
          value={<OnOffBadge on={staffAllowed} />}
          note={t('staffSignIn.description', { minutes: IMPERSONATION_MINUTES })}
        >
          <SettingSwitch
            name={t('staffSignIn.title')}
            on={staffAllowed}
            action={staffSignInAction}
            turnOff={{
              title: t('staffSignIn.turnOffTitle'),
              description: t('staffSignIn.turnOffDescription'),
            }}
          />
        </SettingRow>
      </SettingList>
    </Card>
  );
}
