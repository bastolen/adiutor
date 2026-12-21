/**
 * @file The buttons under a setup step that can be skipped (decision 0097).
 */
'use client';

import { useTranslations } from 'next-intl';

import ResultAlert from '@/components/ui/result-alert';
import StepActions from '@/components/ui/step-actions';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import { type OptionalStepKey, setupPath, setupPathBefore } from '@/lib/setup';

import passStepAction from './actions';

/**
 * Back, and the one button that goes on: "Skip for now" while nothing in the
 * step is set, "Continue" once something is. What was set is saved already,
 * so both only note how the step was left.
 *
 * @param props - Component props.
 * @param props.step - The step.
 * @param props.isSet - Whether anything in it is set (`isSetupStepSet`).
 */
export default function PassStepForm({ step, isSet }: { step: OptionalStepKey; isSet: boolean }) {
  const t = useTranslations('setup.actions');
  const [result, formAction, pending, onSubmit] = useTransientActionState(passStepAction, null);
  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-4">
      <input type="hidden" name="step" value={step} />
      <ResultAlert result={result} errorsOnly />
      <StepActions
        back={{ href: setupPathBefore(step) ?? setupPath('basics'), label: t('back') }}
        forwardLabel={isSet ? t('continue') : t('skip')}
        forwardVariant={isSet ? 'primary' : 'secondary'}
        loading={pending}
      />
    </form>
  );
}
