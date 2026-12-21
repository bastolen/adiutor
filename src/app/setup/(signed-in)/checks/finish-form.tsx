/**
 * @file The buttons under the setup's last step (decision 0097).
 */
'use client';

import { useTranslations } from 'next-intl';

import ResultAlert from '@/components/ui/result-alert';
import StepActions from '@/components/ui/step-actions';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import { setupPath } from '@/lib/setup';

import { finishSetupAction } from './actions';

/** Back, and Finish setup, which works whatever the checks say. */
export default function FinishForm() {
  const t = useTranslations('setup');
  const [result, formAction, pending, onSubmit] = useTransientActionState(finishSetupAction, null);
  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-4">
      <ResultAlert result={result} errorsOnly />
      <StepActions
        back={{ href: setupPath('people'), label: t('actions.back') }}
        forwardLabel={t('checks.finish')}
        loading={pending}
      />
    </form>
  );
}
