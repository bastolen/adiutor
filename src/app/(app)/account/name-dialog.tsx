/**
 * @file The dialog that changes the user's display name, on the Profile tab
 * of the account.
 */
'use client';

import { useTranslations } from 'next-intl';

import SettingDialog from '@/components/ui/setting-dialog';
import TextField from '@/components/ui/text-field';
import { NAME_MAX_LENGTH } from '@/lib/input-rules';

import { updateNameAction } from './actions';

/**
 * The Name row's button and its dialog: a name field, starting on the saved
 * name each time it opens. A user without a name sees "Set up".
 *
 * @param props - Component props.
 * @param props.name - The current name; empty when there is none.
 */
export default function NameDialog({ name }: { name: string }) {
  const t = useTranslations('account.profile');
  return (
    <SettingDialog
      name={t('nameTitle')}
      description={t('nameDescription')}
      action={updateNameAction}
      saveLabel={t('saveName')}
      setUp={name === ''}
    >
      <TextField
        label={t('nameLabel')}
        name="name"
        autoComplete="name"
        defaultValue={name}
        required
        maxLength={NAME_MAX_LENGTH}
      />
    </SettingDialog>
  );
}
