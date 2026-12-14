/**
 * @file How one of a request's SLA deadlines stands, as its row next to the
 * request shows it (decision 0061), in Dates and deadlines and, while it's due
 * soon or overdue, in Details too: when it's due while it runs
 * (with "Due soon" or "Overdue" as it gets close or passes), the counted time
 * left or over while it's paused, how long the staff took when it was met,
 * how much over it went when it was missed, or that it no longer applies.
 * Its text comes from `requests.deadline` and `common.duration`.
 */
import { useTranslations } from 'next-intl';

import { hoursAndMinutes } from '@/lib/calendar';
import { formatDateTime } from '@/lib/format';
import type { Locale } from '@/lib/i18n/locales';
import type { RequestDeadlineView } from '@/server/requests';

import { DeadlineBadge } from '../../_requests/request-badges';

/**
 * Says how one of a request's deadlines stands, after a label when it asks
 * for attention or stands still. Times are counted time, as the SLA's are
 * ("3 h 20 min"); a due moment is in the reader's zone.
 *
 * @param props - Component props.
 * @param props.deadline - The deadline, as the reader gets it.
 * @param props.locale - The reader's language.
 * @param props.timeZone - The reader's time zone.
 */
export default function DeadlineValue({
  deadline,
  locale,
  timeZone,
}: {
  deadline: RequestDeadlineView;
  locale: Locale;
  timeZone: string;
}) {
  const t = useTranslations('requests.deadline');
  const tDuration = useTranslations('common.duration');
  /**
   * A counted time in hours and minutes, at least a minute.
   *
   * @param seconds - The time, in seconds (its sign is left out).
   * @returns The time, e.g. "3 h 20 min".
   */
  const duration = (seconds: number) =>
    tDuration('text', hoursAndMinutes(Math.max(1, Math.round(Math.abs(seconds) / 60))));
  const remaining = deadline.remainingSeconds ?? 0;
  const { kind, status } = deadline;

  switch (status) {
    case 'on_track':
    case 'due_soon':
    case 'overdue':
      return (
        <>
          {status !== 'on_track' && <DeadlineBadge label={{ kind, status }} short />}
          {deadline.dueAt ? (
            <time dateTime={deadline.dueAt.toISOString()}>
              {t('due', { at: formatDateTime(deadline.dueAt, locale, timeZone) })}
            </time>
          ) : (
            <span className="text-muted-foreground">{t('noDue')}</span>
          )}
        </>
      );
    case 'paused':
      return (
        <>
          <DeadlineBadge label={{ kind, status }} short />
          <span>
            {remaining >= 0
              ? t('left', { time: duration(remaining) })
              : t('over', { time: duration(remaining) })}
          </span>
        </>
      );
    case 'met':
      return <span>{t('met', { time: duration(deadline.targetMinutes * 60 - remaining) })}</span>;
    case 'missed':
      return (
        <>
          <DeadlineBadge label={{ kind, status }} short />
          <span>{t('over', { time: duration(remaining) })}</span>
        </>
      );
    default:
      return <span className="text-muted-foreground">{t('ended')}</span>;
  }
}
