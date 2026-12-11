/**
 * @file Form for whether people may use the API with access tokens (decision
 * 0081), on the Integrations tab of Settings. Its text comes from
 * `admin.settings.api`, which the card passes through
 * `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import Button from '@/components/ui/button';
import CheckboxField from '@/components/ui/checkbox-field';
import ResultAlert from '@/components/ui/result-alert';
import { ChangesFieldset, useSignedInAs } from '@/components/ui/signed-in-as';
import { useTransientActionState } from '@/components/ui/use-transient-state';

import { setApiEnabledAction } from './actions';

/**
 * A checkbox that turns the API on or off, with a save button. Saving says
 * so in a toast; errors stay in the form, as alert and toast. The form
 * isn't cleared after a save (`resetOnSuccess: false`): it edits a saved
 * setting.
 *
 * @param props - Component props.
 * @param props.enabled - Whether access tokens work now.
 */
export default function ApiSettingsForm({ enabled }: { enabled: boolean }) {
  const t = useTranslations('admin.settings.api');
  // Changes are turned off while a staff member is signed in as the user.
  const changesOff = useSignedInAs();
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    setApiEnabledAction,
    null,
    { resetOnSuccess: false },
  );

  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-5">
      <ChangesFieldset>
        <ResultAlert result={result} />
        <CheckboxField
          name="enabled"
          value="yes"
          label={t('enabledLabel')}
          description={t('enabledHint')}
          defaultChecked={enabled}
          disabled={changesOff}
        />
        <div>
          <Button type="submit" loading={pending} disabled={changesOff}>
            {t('save')}
          </Button>
        </div>
      </ChangesFieldset>
    </form>
  );
}
