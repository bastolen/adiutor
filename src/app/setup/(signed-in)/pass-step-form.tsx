/**
 * @file The buttons under a setup step that can be skipped (decision 0097).
 */
'use client';

import { useTranslations } from 'next-intl';
import { type FormEvent, useState } from 'react';

import { whileRunning } from '@/components/ui/button';
import ResultAlert from '@/components/ui/result-alert';
import StepActions from '@/components/ui/step-actions';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import {
  isPassedStepState,
  type OptionalStepKey,
  type PassedStepState,
  setupPath,
  setupPathBefore,
} from '@/lib/setup';

import passStepAction from './actions';

/**
 * Back, "Continue", which also keeps every default, and "Skip for now" beside
 * it while nothing in the step is set. What was set is saved already, so both
 * only note how the step was left.
 *
 * @param props - Component props.
 * @param props.step - The step.
 * @param props.isSet - Whether anything in it is set (`isSetupStepSet`).
 */
export default function PassStepForm({ step, isSet }: { step: OptionalStepKey; isSet: boolean }) {
  const t = useTranslations('setup.actions');
  const [result, formAction, pending, onSubmit] = useTransientActionState(passStepAction, null);
  const [pressed, setPressed] = useState<PassedStepState | null>(null);
  const running = pending ? pressed : null;

  /**
   * Notes which button was pressed, then sends the form.
   *
   * @param event - The submit event.
   */
  const submit = (event: FormEvent<HTMLFormElement>) => {
    const { submitter } = event.nativeEvent as SubmitEvent;
    const value = submitter?.getAttribute('value') ?? '';
    setPressed(isPassedStepState(value) ? value : null);
    onSubmit(event);
  };

  return (
    <form action={formAction} onSubmit={submit} className="flex flex-col gap-4">
      <input type="hidden" name="step" value={step} />
      <ResultAlert result={result} errorsOnly />
      <StepActions
        back={{ href: setupPathBefore(step) ?? setupPath('basics'), label: t('back') }}
        forwardLabel={t('continue')}
        forwardProps={{ name: 'choice', value: 'done', ...whileRunning(running, 'done') }}
        skip={
          isSet
            ? null
            : {
                label: t('skip'),
                name: 'choice',
                value: 'skipped',
                ...whileRunning(running, 'skipped'),
              }
        }
      />
    </form>
  );
}
