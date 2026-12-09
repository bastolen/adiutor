/**
 * @file The fields of logged time (decisions 0066 and 0069), which "Log
 * time" and "Change" share: who worked it (for staff Admins and Managers),
 * the day, the time worked, what was done, whether it counts, and whether
 * time that doesn't count is shown to the company. Its text comes from the
 * `requests` namespace, which the page passes through `ClientMessages`.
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
import { KEEP_TIME_WORKER } from '@/lib/requests';

/** A staff member time can be logged for. */
export interface TimeWorkerChoice {
  /** Their user ID. */
  id: string;
  /** Their name, or `null` when it has nothing to see. */
  name: string | null;
  /** Whether they're the one logging the time. */
  isViewer: boolean;
}

/** What the fields hold to begin with, for time that's being changed. */
export interface TimeFieldValues {
  /**
   * Who worked it: one of the choices' IDs, or `KEEP_TIME_WORKER` for someone who isn't among them
   * any more (who left, or whose account is gone), whom `keptWorker` names.
   */
  worker: string;
  /** The name of who worked it when they aren't among the choices; the option keeps them. */
  keptWorker?: string;
  /** The day it was worked, `YYYY-MM-DD`. */
  day: string;
  /** The time as typed, in minutes. */
  minutes: number;
  /** What was done. */
  description: string;
  /** Whether it counts. */
  counts: boolean;
  /** Whether it's shown to the company although it doesn't count. */
  shown: boolean;
}

/** Props for {@link TimeFields}. */
interface TimeFieldsProps {
  /** Adiutor's default time zone, which the days follow: today in it is the latest day. */
  timeZone: string;
  /** Whether new time counts unless the box is unticked. */
  countsByDefault: boolean;
  /**
   * The request's company's name, which time that doesn't count can be shown to; `null` for an
   * internal request, whose time never counts.
   */
  company: string | null;
  /**
   * Who the time can be logged for, the viewer among them, for staff Admins and Managers; empty
   * for everyone else, whose own time it is.
   */
  workers: readonly TimeWorkerChoice[];
  /** The time as it is, when it's being changed; left out for new time. */
  values?: TimeFieldValues | null;
}

/**
 * The Day field: today or the given day to begin with, and today as the
 * latest day it takes, worked out when the dialog opens (its fields mount
 * only while it's open), so a page kept alive past midnight offers the new
 * day.
 *
 * @param props - Component props.
 * @param props.timeZone - Adiutor's default time zone, which the days follow.
 * @param props.day - The day to begin with; today when left out.
 */
function DayField({ timeZone, day = null }: { timeZone: string; day?: string | null }) {
  const t = useTranslations('requests.time');
  const [today] = useState(() => todayIn(timeZone));
  return (
    <TextField
      label={t('dayLabel')}
      name="day"
      type="date"
      min={TIME_EARLIEST_DAY}
      max={today}
      defaultValue={day ?? today}
      required
    />
  );
}

/**
 * The fields of logged time: who worked it (for staff Admins and Managers,
 * themselves to begin with, or whoever worked time that's being changed),
 * the day (today to begin with, never a day to come), the hours and
 * minutes, what was done in one line, and whether it counts (as the
 * request's type says for new time; an internal request's never does, which
 * the fields say instead). While Counts is unticked, "Show to" the company
 * follows it: the company sees time that counts anyway.
 *
 * @param props - Component props.
 * @param props.timeZone - Adiutor's default time zone, which the days follow.
 * @param props.countsByDefault - Whether new time counts unless the box is unticked.
 * @param props.company - The request's company's name; `null` for an internal request.
 * @param props.workers - Who the time can be logged for; empty for someone whose own time it is.
 * @param props.values - The time as it is, when it's being changed.
 */
export default function TimeFields({
  timeZone,
  countsByDefault,
  company,
  workers,
  values = null,
}: TimeFieldsProps) {
  const t = useTranslations('requests.time');
  const viewer = workers.find(({ isViewer }) => isViewer);
  const kept = values?.keptWorker;
  // The fields mount each time the dialog opens, so this starts from the time as it is then.
  const [counts, setCounts] = useState(values?.counts ?? countsByDefault);
  return (
    <>
      {workers.length > 0 && (
        <SelectField
          label={t('workerLabel')}
          name="worker"
          options={[
            ...(kept === undefined ? [] : [{ value: KEEP_TIME_WORKER, label: kept }]),
            ...workers.map(({ id, name, isViewer }) => ({
              value: id,
              label: isViewer ? t('workerYou') : (name ?? t('workerUnnamed')),
            })),
          ]}
          defaultValue={values?.worker ?? viewer?.id}
        />
      )}
      <DayField timeZone={timeZone} day={values?.day ?? null} />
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
      {company === null ? (
        <p className="text-sm text-muted-foreground">{t('neverCounts')}</p>
      ) : (
        <>
          <CheckboxField
            name="counts"
            value="yes"
            label={t('countsLabel')}
            description={t('countsHint')}
            defaultChecked={values?.counts ?? countsByDefault}
            onChange={(event) => setCounts(event.currentTarget.checked)}
          />
          {!counts && (
            <CheckboxField
              name="shown"
              value="yes"
              label={t('shownLabel', { company })}
              description={t('shownHint', { company })}
              defaultChecked={values?.shown ?? false}
            />
          )}
        </>
      )}
    </>
  );
}
