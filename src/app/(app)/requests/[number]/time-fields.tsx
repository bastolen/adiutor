/**
 * @file The fields of logged time (decision 0066), which "Log time" uses:
 * who worked it (for staff Admins and Managers), the day, the time worked,
 * what was done and whether it counts. Its text comes from
 * the `requests` namespace, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import CheckboxField from '@/components/ui/checkbox-field';
import DurationFields from '@/components/ui/duration-fields';
import SelectField from '@/components/ui/select-field';
import TextField from '@/components/ui/text-field';
import { todayIn } from '@/lib/calendar';
import { TIME_EARLIEST_DAY, TIME_MAX_HOURS } from '@/lib/hours';
import { TIME_DESCRIPTION_MAX_LENGTH } from '@/lib/input-rules';

/** A staff member time can be logged for. */
export interface TimeWorkerChoice {
  /** Their user ID. */
  id: string;
  /** Their name, or `null` when it has nothing to see. */
  name: string | null;
  /** Whether they're the one logging the time. */
  isViewer: boolean;
}

/** Props for {@link TimeFields}. */
interface TimeFieldsProps {
  /** Adiutor's default time zone, which the days follow: today in it is the latest day. */
  timeZone: string;
  /** Whether new time counts unless the box is unticked. */
  countsByDefault: boolean;
  /** Whether time here can count at all: never on an internal request. */
  mayCount: boolean;
  /**
   * Who the time can be logged for, the viewer among them, for staff Admins and Managers; empty
   * for everyone else, whose own time it is.
   */
  workers: readonly TimeWorkerChoice[];
}

/**
 * The Day field: today to begin with, and today as the latest day it takes,
 * worked out when the dialog opens (its fields mount only while it's open),
 * so a page kept alive past midnight offers the new day.
 *
 * @param props - Component props.
 * @param props.timeZone - Adiutor's default time zone, which the days follow.
 */
function DayField({ timeZone }: { timeZone: string }) {
  const t = useTranslations('requests.time');
  const [today] = useState(() => todayIn(timeZone));
  return (
    <TextField
      label={t('dayLabel')}
      name="day"
      type="date"
      min={TIME_EARLIEST_DAY}
      max={today}
      defaultValue={today}
      required
    />
  );
}

/**
 * The fields of logged time: who worked it (for staff Admins and Managers,
 * themselves to begin with), the day (today to begin with, never a day to come), the hours and
 * minutes, what was done in one line, and whether it counts (as the
 * request's type says; an internal request's never does, which
 * the fields say instead).
 *
 * @param props - Component props.
 * @param props.timeZone - Adiutor's default time zone, which the days follow.
 * @param props.countsByDefault - Whether new time counts unless the box is unticked.
 * @param props.mayCount - Whether time here can count at all.
 * @param props.workers - Who the time can be logged for; empty for someone whose own time it is.
 */
export default function TimeFields({
  timeZone,
  countsByDefault,
  mayCount,
  workers,
}: TimeFieldsProps) {
  const t = useTranslations('requests.time');
  const viewer = workers.find(({ isViewer }) => isViewer);
  return (
    <>
      {workers.length > 0 && (
        <SelectField
          label={t('workerLabel')}
          name="worker"
          options={workers.map(({ id, name, isViewer }) => ({
            value: id,
            label: isViewer ? t('workerYou') : (name ?? t('workerUnnamed')),
          }))}
          defaultValue={viewer?.id}
        />
      )}
      <DayField timeZone={timeZone} />
      <DurationFields
        legend={t('workedLabel')}
        hoursName="hours"
        minutesName="minutes"
        maxHours={TIME_MAX_HOURS}
      />
      <TextField
        label={t('descriptionLabel')}
        name="description"
        maxLength={TIME_DESCRIPTION_MAX_LENGTH}
        description={t('descriptionHint')}
        autoComplete="off"
        required
      />
      {mayCount ? (
        <CheckboxField
          name="counts"
          value="yes"
          label={t('countsLabel')}
          description={t('countsHint')}
          defaultChecked={countsByDefault}
        />
      ) : (
        <p className="text-sm text-muted-foreground">{t('neverCounts')}</p>
      )}
    </>
  );
}
