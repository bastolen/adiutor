/**
 * @file The choice of the default time format (decision 0095), in its dialog
 * on the General tab and in the setup's Basics step (decision 0097). Read it
 * with `field(formData, 'defaultTimeFormat')`. The choices' text comes from
 * `admin.settings.general.timeFormat`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useId } from 'react';

import RadioField from '@/components/ui/radio-field';
import cn from '@/lib/cn';
import { exampleTime } from '@/lib/format';
import { DEFAULT_TIME_FORMATS, type DefaultTimeFormat } from '@/lib/i18n/time-formats';

/** Props for {@link TimeFormatFields}. */
interface TimeFormatFieldsProps {
  /** Names the choices. */
  legend: string;
  /** Help text under the name, if any. */
  description?: string;
  /** The default time format now. */
  saved: DefaultTimeFormat;
}

/**
 * Three choices: Automatic with what it means, and each clock with a time
 * written its way.
 */
export default function TimeFormatFields({
  legend,
  description = '',
  saved,
}: TimeFormatFieldsProps) {
  const t = useTranslations('admin.settings.general.timeFormat');
  const locale = useLocale();
  const descriptionId = useId();

  return (
    <fieldset
      aria-describedby={description ? descriptionId : undefined}
      className="flex flex-col gap-3"
    >
      <legend
        className={cn('text-sm font-medium text-foreground', description ? 'mb-0.5' : 'mb-3')}
      >
        {legend}
      </legend>
      {description && (
        <p id={descriptionId} className="text-xs text-muted-foreground">
          {description}
        </p>
      )}
      {DEFAULT_TIME_FORMATS.map((choice) => (
        <RadioField
          key={choice}
          name="defaultTimeFormat"
          value={choice}
          label={t(`${choice}.label`)}
          description={choice === 'auto' ? t('auto.description') : exampleTime(locale, choice)}
          defaultChecked={saved === choice}
        />
      ))}
    </fieldset>
  );
}
