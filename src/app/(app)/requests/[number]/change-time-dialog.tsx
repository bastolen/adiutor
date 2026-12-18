/**
 * @file The "Change" dialog of an entry in a request's Time card (decision
 * 0066): the time's fields as they are, to correct. Its text comes from the
 * `requests` namespace, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';

import { changeTimeAction } from './actions';
import TimeFields, { type TimeFieldValues, type TimeWorkerChoice } from './time-fields';

/** Props for {@link ChangeTimeDialog}. */
interface ChangeTimeDialogProps {
  /** The request's number. */
  request: number;
  /** The logged time's ID. */
  time: string;
  /**
   * Its version, which the change sends back so a change made meanwhile isn't lost: the one the
   * dialog opened with, however the page behind it changes.
   */
  version: number;
  /** The button's accessible name, which says which time it changes. */
  label: string;
  /** Adiutor's default time zone, which the days follow: today in it is the latest day. */
  timeZone: string;
  /** What the time was rounded up to when it was logged, which a change keeps, in minutes. */
  rounding: number;
  /**
   * The request's company's name, which sees time that counts and time shown to it; `null` for an
   * internal request, whose time never counts and which only the staff see.
   */
  company: string | null;
  /**
   * Who the time can be given to, the viewer among them, for staff Admins and Managers; empty for
   * everyone else, whose own time it stays.
   */
  workers: readonly TimeWorkerChoice[];
  /** The time as it is. */
  values: TimeFieldValues;
}

/**
 * A button that opens a dialog to correct logged time, its fields as they
 * are ({@link TimeFields}); staff Admins and Managers may also give it to
 * a colleague. A success is a toast; a refusal stays in the dialog, with
 * what was typed, and time changed or removed meanwhile refreshes the page.
 *
 * @param props - Component props.
 * @param props.request - The request's number.
 * @param props.time - The logged time's ID.
 * @param props.version - Its version.
 * @param props.label - The button's accessible name.
 * @param props.timeZone - Adiutor's default time zone.
 * @param props.rounding - What the time was rounded up to, in minutes.
 * @param props.company - The request's company's name; `null` for an internal request.
 * @param props.workers - Who the time can be given to; empty for someone whose own time it is.
 * @param props.values - The time as it is.
 */
export default function ChangeTimeDialog({
  request,
  time,
  version,
  label,
  timeZone,
  rounding,
  company,
  workers,
  values,
}: ChangeTimeDialogProps) {
  const t = useTranslations('requests.time');
  return (
    <ActionDialog
      action={changeTimeAction}
      fields={{ request: String(request), time }}
      keptFields={{ version: String(version) }}
      triggerLabel={t('change')}
      triggerAriaLabel={label}
      title={t('changeTitle')}
      description={t('changeDescription', {
        rounding,
        hasCompany: company === null ? 'no' : 'yes',
        company: company ?? '',
      })}
      confirmLabel={t('changeConfirm')}
      tone="primary"
      allowedWhileSignedInAs
    >
      <TimeFields
        timeZone={timeZone}
        countsByDefault={values.counts}
        company={company}
        workers={workers}
        values={values}
      />
    </ActionDialog>
  );
}
