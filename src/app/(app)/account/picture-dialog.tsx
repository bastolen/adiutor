/**
 * @file The dialog that chooses the user's picture, on the Profile tab of the
 * account: the picture of one of their connected GitHub or Google accounts,
 * or their initials. Its text comes from the `account` namespace.
 */
'use client';

import { useTranslations } from 'next-intl';

import Avatar from '@/components/ui/avatar';
import RadioField from '@/components/ui/radio-field';
import SettingDialog from '@/components/ui/setting-dialog';
import { type OAuthProvider, PROVIDER_LABELS } from '@/lib/sign-in/oauth-providers';
import type { AvatarSource } from '@/lib/sign-in/pictures';

import { savePictureAction } from './actions';

/** One connected account whose picture can be chosen. */
export interface PictureOption {
  /** Its provider. */
  providerId: OAuthProvider;
  /**
   * Its name at the provider (a GitHub username), when it's known and the
   * reader gets it: not a staff member signed in as the user who doesn't see
   * it on the user's page. Without it, the option names only the provider.
   */
  accountName: string | null;
  /**
   * Whether it has a picture to choose: not yet when it was connected before
   * pictures were kept.
   */
  hasPicture: boolean;
  /**
   * Its picture's address in Adiutor for the preview, or `null` for initials:
   * while it has none yet, or for a staff member signed in as the user, a
   * picture the user doesn't show.
   */
  picture: string | null;
}

/** Props for {@link PictureDialog}. */
interface PictureDialogProps {
  /** The user's name, for the initials in the previews. */
  name: string;
  /** The connected accounts whose picture can be chosen, each provider once. */
  options: readonly PictureOption[];
  /** What the user shows now: by their choice, or by default until they choose. */
  shown: AvatarSource;
}

/**
 * The Picture row's button and its dialog: a choice of picture, each option
 * with its preview, starting on what's shown now each time it opens. An
 * account without a picture yet (connected before pictures were kept) is
 * offered disabled, with what gives it one. A staff member signed in as the
 * user sees initials in the previews of the pictures the user doesn't show,
 * which they don't get. The page shows the new picture wherever the user
 * appears. The row only has this button when there's an account to choose.
 *
 * @param props - Component props.
 * @param props.name - The user's name.
 * @param props.options - The connected accounts whose picture can be chosen.
 * @param props.shown - What the user shows now.
 */
export default function PictureDialog({ name, options, shown }: PictureDialogProps) {
  const t = useTranslations('account.profile');
  return (
    <SettingDialog
      name={t('pictureTitle')}
      description={t('pictureDescription')}
      action={savePictureAction}
      saveLabel={t('savePicture')}
    >
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-medium text-foreground">{t('pictureLabel')}</legend>
        {options.map(({ providerId, accountName, hasPicture, picture }) => (
          <RadioField
            key={providerId}
            name="picture"
            value={providerId}
            label={t('pictureProvider', {
              provider: PROVIDER_LABELS[providerId],
              hasAccount: accountName ? 'yes' : 'no',
              account: accountName ?? '',
            })}
            description={
              hasPicture ? '' : t('pictureNotYet', { provider: PROVIDER_LABELS[providerId] })
            }
            leading={<Avatar name={name} size="sm" src={picture} />}
            defaultChecked={shown === providerId}
            disabled={!hasPicture}
          />
        ))}
        <RadioField
          name="picture"
          value="initials"
          label={t('pictureInitials')}
          leading={<Avatar name={name} size="sm" />}
          defaultChecked={shown === 'initials'}
        />
      </fieldset>
    </SettingDialog>
  );
}
