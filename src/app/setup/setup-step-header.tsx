/**
 * @file The heading of a setup step (decision 0097), worded for the step from
 * `setup.steps` and `setup.position`.
 */
import { useTranslations } from 'next-intl';

import StepHeader from '@/components/ui/step-header';
import { SETUP_STEPS, type SetupStepKey } from '@/lib/setup';

/**
 * "Step 2 of 3 · Required", the step's name as the page's `h1`, and what it's
 * for. The number and the total follow the list of steps (`SETUP_STEPS`).
 *
 * @param props - Component props.
 * @param props.step - The step.
 */
export default function SetupStepHeader({ step }: { step: SetupStepKey }) {
  const t = useTranslations('setup');
  const index = SETUP_STEPS.findIndex(({ key }) => key === step);
  const { group } = SETUP_STEPS[index] ?? SETUP_STEPS[0];
  const number = index + 1;
  const total = SETUP_STEPS.length;
  return (
    <StepHeader
      position={t(`position.${group}`, { step: number, total })}
      step={number}
      total={total}
      title={t(`steps.${step}.name`)}
      intro={t(`steps.${step}.intro`)}
    />
  );
}
