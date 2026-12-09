/**
 * @file The staff's "Log time" dialog on a request's page (decision 0066):
 * the day, the time worked, what was done and whether it counts, and, for
 * staff Admins and Managers, who worked it. Its text comes from the
 * `requests` namespace, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import ActionDialog from '@/components/ui/action-dialog';
import CheckboxField from '@/components/ui/checkbox-field';
import DurationFields from '@/components/ui/duration-fields';
import SelectField from '@/components/ui/select-field';
import TextField from '@/components/ui/text-field';
import { todayIn } from '@/lib/calendar';
import { TIME_EARLIEST_DAY, TIME_MAX_HOURS } from '@/lib/hours';
import { TIME_DESCRIPTION_MAX_LENGTH } from '@/lib/input-rules';

import { logTimeAction } from './actions';

/** A staff member time can be logged for. */
export interface TimeWorkerChoice {
  /** Their user ID. */
  id: string;
  /** Their name, or `null` when it has nothing to see. */
  name: string | null;
  /** Whether they're the one logging the time. */
  isViewer: boolean;
}

/** Props for {@link LogTimeDialog}. */
interface LogTimeDialogProps {
  /** The request's number. */
  request: number;
  /** Adiutor's default time zone, which the days follow: today in it is the first and latest day. */
  timeZone: string;
  /** What the time is rounded up to, in minutes. */
  rounding: number;
  /** Whether the time counts unless the box is unticked. */
  countsByDefault: boolean;
  /** Whether time here can count at all: never on an internal request. */
  mayCount: boolean;
  /**
   * Who the time can be logged for, the viewer among them, for staff Admins and Managers; empty
   * for everyone else, who log their own.
   */
  workers: readonly TimeWorkerChoice[];
}

/**
 * The Day field: today to begin with, and the latest day it takes, both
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
 * A button that opens a dialog to log time worked on the request: the day
 * (today to begin with, never a day to come), the hours and minutes, what
 * was done in one line, and whether it counts (as the request's type says
 * to begin with; an internal request's never does, which the dialog says
 * instead). Staff Admins and Managers also choose who worked it, themselves
 * to begin with. A success is a toast; a refusal stays in the dialog, with
 * what was typed.
 *
 * @param props - Component props.
 * @param props.request - The request's number.
 * @param props.timeZone - Adiutor's default time zone: today in it is the day to begin with, and
 *   the latest.
 * @param props.rounding - What the time is rounded up to, in minutes.
 * @param props.countsByDefault - Whether the time counts unless the box is unticked.
 * @param props.mayCount - Whether time here can count at all.
 * @param props.workers - Who the time can be logged for; empty for someone who logs their own.
 */
export default function LogTimeDialog({
  request,
  timeZone,
  rounding,
  countsByDefault,
  mayCount,
  workers,
}: LogTimeDialogProps) {
  const t = useTranslations('requests.time');
  const viewer = workers.find(({ isViewer }) => isViewer);
  return (
    <ActionDialog
      action={logTimeAction}
      fields={{ request: String(request) }}
      triggerLabel={t('log')}
      title={t('logTitle')}
      description={t('logDescription', { rounding })}
      confirmLabel={t('logConfirm')}
      tone="primary"
      allowedWhileSignedInAs
    >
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
    </ActionDialog>
  );
}
