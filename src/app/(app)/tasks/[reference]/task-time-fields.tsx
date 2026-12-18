/**
 * @file The fields of logged time on a task (decision 0093), which "Log
 * time" and "Change" share: who worked it (only for whoever may log time for
 * others), the day, the time worked and what was done in one line. Its text
 * comes from `tasks.detail.time`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import DurationFields from '@/components/ui/duration-fields';
import SelectField from '@/components/ui/select-field';
import TextField from '@/components/ui/text-field';
import { todayIn } from '@/lib/calendar';
import { TIME_EARLIEST_DAY, TIME_MAX_HOURS } from '@/lib/hours';
import useReaderTimeZone from '@/lib/i18n/use-reader-time-zone';
import { TIME_DESCRIPTION_MAX_LENGTH } from '@/lib/input-rules';

/** Someone time can be logged for: someone who works on the project now. */
export interface TaskTimeWorker {
  /**
   * What stands for them in the project (`personKey`); never a user ID. The
   * reader's own key logs their own time, as no key at all does.
   */
  key: string;
  /** Their name. */
  name: string;
  /** Whether they're the reader, whom the choice names "You". */
  isViewer: boolean;
}

/** What the fields hold to begin with, for time that's being changed. */
export interface TaskTimeFieldValues {
  /** The day it was worked, `YYYY-MM-DD`. */
  day: string;
  /** The time as typed, in minutes. */
  minutes: number;
  /** What was done. */
  description: string;
}

/**
 * The fields of logged time: who worked it (only when there are others to
 * choose, "You" first and to begin with), the day (today in the reader's
 * zone to begin with, never a day to come (except the day an entry being corrected keeps), worked out when the dialog opens,
 * so a page kept alive past midnight offers the new day), the hours and
 * minutes, and what was done in one line.
 *
 * @param props - Component props.
 * @param props.workers - Who the time can be logged for, the reader among them; empty for a
 *   reader who logs only their own, and for a time that's being changed, whose worker never
 *   changes.
 * @param props.values - The time as it is, when it's being changed; left out for new time.
 */
export default function TaskTimeFields({
  workers,
  values = null,
}: {
  workers: readonly TaskTimeWorker[];
  values?: TaskTimeFieldValues | null;
}) {
  const t = useTranslations('tasks.detail.time');
  const timeZone = useReaderTimeZone();
  const [today] = useState(() => todayIn(timeZone));
  const you = workers.find(({ isViewer }) => isViewer);
  const others = workers.filter(({ isViewer }) => !isViewer);
  return (
    <>
      {you && others.length > 0 && (
        <SelectField
          label={t('workerLabel')}
          name="worker"
          options={[
            { value: you.key, label: t('workerYou') },
            ...others.map(({ key, name }) => ({ value: key, label: name })),
          ]}
          defaultValue={you.key}
        />
      )}
      <TextField
        label={t('dayLabel')}
        name="day"
        type="date"
        min={TIME_EARLIEST_DAY}
        max={values && values.day > today ? values.day : today}
        defaultValue={values?.day ?? today}
        required
      />
      <DurationFields
        legend={t('workedLabel')}
        hoursName="hours"
        minutesName="minutes"
        maxHours={TIME_MAX_HOURS}
        minutes={values?.minutes ?? null}
      />
      <TextField
        label={t('descriptionLabel')}
        name="description"
        maxLength={TIME_DESCRIPTION_MAX_LENGTH}
        description={t('descriptionHint')}
        defaultValue={values?.description}
        autoComplete="off"
        required
      />
    </>
  );
}
