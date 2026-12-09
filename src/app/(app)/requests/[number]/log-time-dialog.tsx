/**
 * @file The staff's "Log time" dialog on a request's page (decision 0066):
 * the day, the time worked, what was done and whether it counts, and, for
 * staff Admins and Managers, who worked it. Its text comes from the
 * `requests` namespace, which the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import ActionDialog from '@/components/ui/action-dialog';
import Alert from '@/components/ui/alert';

import { logTimeAction } from './actions';
import TimeFields, { type TimeWorkerChoice } from './time-fields';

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
  /**
   * The company's name when its prepaid hours are used up (decision 0068), which the dialog warns
   * of without refusing anything; `null` (the default) otherwise.
   */
  usedUpOf?: string | null;
}

/**
 * A button that opens a dialog to log time worked on the request
 * ({@link TimeFields}): staff Admins and Managers also choose who worked it,
 * themselves to begin with. When the company's prepaid hours are used up,
 * the dialog says so first, and logs the time all the same. A success is a
 * toast; a refusal stays in the dialog, with what was typed.
 *
 * @param props - Component props.
 * @param props.request - The request's number.
 * @param props.timeZone - Adiutor's default time zone: today in it is the day to begin with, and
 *   the latest.
 * @param props.rounding - What the time is rounded up to, in minutes.
 * @param props.countsByDefault - Whether the time counts unless the box is unticked.
 * @param props.mayCount - Whether time here can count at all.
 * @param props.workers - Who the time can be logged for; empty for someone who logs their own.
 * @param props.usedUpOf - The company's name when its prepaid hours are used up.
 */
export default function LogTimeDialog({
  request,
  timeZone,
  rounding,
  countsByDefault,
  mayCount,
  workers,
  usedUpOf = null,
}: LogTimeDialogProps) {
  const t = useTranslations('requests.time');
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
      {usedUpOf !== null && <Alert tone="warning">{t('usedUp', { company: usedUpOf })}</Alert>}
      <TimeFields
        timeZone={timeZone}
        countsByDefault={countsByDefault}
        mayCount={mayCount}
        workers={workers}
      />
    </ActionDialog>
  );
}
