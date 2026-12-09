/**
 * @file Two number fields, hours and minutes, for one length of time, in a
 * group named after it. The server reads them with `minutesFromFields`
 * (`src/lib/calendar.ts`). Its text comes from `common.duration`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';

import { hoursAndMinutes } from '@/lib/calendar';

import TextField from './text-field';

/** Props for {@link DurationFields}. */
interface DurationFieldsProps {
  /** The time's name, e.g. "Response time": the group's label. */
  legend: string;
  /** The name the hours are sent with. */
  hoursName: string;
  /** The name the minutes are sent with. */
  minutesName: string;
  /** The most whole hours it takes. */
  maxHours: number;
  /** The time to begin with, in minutes; `null` (the default) leaves both fields empty. */
  minutes?: number | null;
  /** Whether the fields are off. */
  disabled?: boolean;
  /** A hint below the fields, which the group is described by; none by default. */
  description?: string | null;
}

/**
 * The two fields of one length of time, next to each other. Neither is
 * required by itself: 2 hours and no minutes is 2 hours, so whether there's
 * a time at all is for the server to say.
 */
export default function DurationFields({
  legend,
  hoursName,
  minutesName,
  maxHours,
  minutes = null,
  disabled = false,
  description = null,
}: DurationFieldsProps) {
  const t = useTranslations('common.duration');
  const hintId = useId();
  const split = minutes === null ? null : hoursAndMinutes(minutes);
  return (
    <fieldset className="flex flex-col" aria-describedby={description ? hintId : undefined}>
      <legend className="mb-2 text-sm font-medium text-foreground">{legend}</legend>
      <div className="flex gap-3">
        <TextField
          label={t('hours')}
          name={hoursName}
          type="number"
          inputMode="numeric"
          min={0}
          max={maxHours}
          step={1}
          defaultValue={split ? String(split.hours) : ''}
          className="w-20"
          disabled={disabled}
        />
        <TextField
          label={t('minutes')}
          name={minutesName}
          type="number"
          inputMode="numeric"
          min={0}
          max={59}
          step={1}
          defaultValue={split ? String(split.minutes) : ''}
          className="w-20"
          disabled={disabled}
        />
      </div>
      {description && (
        <p id={hintId} className="mt-1.5 text-sm text-muted-foreground">
          {description}
        </p>
      )}
    </fieldset>
  );
}
