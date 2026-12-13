/**
 * @file The dialog that sets or changes the user's password, on the Sign-in
 * card of the Security page. Setting a first password on an account with a
 * second step needs a confirmation with that step from the last 15 minutes,
 * so without one the button sends the user to confirm first.
 */
'use client';

import { useTranslations } from 'next-intl';

import SettingDialog from '@/components/ui/setting-dialog';
import TextField from '@/components/ui/text-field';
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '@/lib/input-rules';

import { passwordAction } from './actions';

/**
 * The Password row's button and its dialog: new password fields, plus the
 * current password when one is already set.
 *
 * @param props - Component props.
 * @param props.hasPassword - Whether the user already has a password.
 */
export default function PasswordDialog({ hasPassword }: { hasPassword: boolean }) {
  const t = useTranslations('account.security');
  return (
    <SettingDialog
      name={t('password.title')}
      description={hasPassword ? t('password.descriptionChange') : t('password.descriptionSet')}
      action={passwordAction}
      saveLabel={hasPassword ? t('password.change') : t('password.set')}
      setUp={!hasPassword}
      confirmFirst={!hasPassword}
    >
      {hasPassword && (
        <TextField
          label={t('currentPassword')}
          type="password"
          name="currentPassword"
          autoComplete="current-password"
          required
        />
      )}
      <TextField
        label={t('password.newPassword')}
        type="password"
        name="newPassword"
        autoComplete="new-password"
        minLength={MIN_PASSWORD_LENGTH}
        maxLength={MAX_PASSWORD_LENGTH}
        description={t('password.hint', { min: MIN_PASSWORD_LENGTH })}
        required
      />
      <TextField
        label={t('password.confirmNew')}
        type="password"
        name="confirmation"
        autoComplete="new-password"
        minLength={MIN_PASSWORD_LENGTH}
        maxLength={MAX_PASSWORD_LENGTH}
        required
      />
    </SettingDialog>
  );
}
