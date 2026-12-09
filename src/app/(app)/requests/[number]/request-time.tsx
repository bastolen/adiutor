/**
 * @file The Time card of a request's page, under its details (decision
 * 0066): how much time was logged on the request and how much of it counts,
 * and every entry, newest day first, with who worked it, when, what was
 * done and whether it counts. The first few show, then "Show all". Only the
 * staff get it, while logging time is turned on (`getRequest`'s `time`), and
 * those who log time get Log time. Its text comes from `requests.time`.
 */
import { getLocale, getTranslations } from 'next-intl/server';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import ShowMoreList from '@/components/ui/show-more-list';
import { hoursAndMinutes } from '@/lib/calendar';
import { formatCalendarDay } from '@/lib/format';
import type { RequestDetail, RequestTimeView } from '@/server/requests';

import { personName, requestSideNames } from '../../_requests/request-person';
import LogTimeDialog from './log-time-dialog';
import type { TimeWorkerChoice } from './time-fields';

/** How many entries the card shows until "Show all" is pressed. */
export const TIME_SHOWN = 5;

/**
 * The Time card.
 *
 * @param props - Component props.
 * @param props.detail - The request, as its reader gets it.
 * @param props.time - The time logged on it.
 * @param props.workers - Who the reader may log time for, for staff Admins and Managers; empty
 *   for everyone else.
 */
export default async function RequestTime({
  detail,
  time,
  workers,
}: {
  detail: RequestDetail;
  time: RequestTimeView;
  workers: readonly TimeWorkerChoice[];
}) {
  const [t, tDuration, locale] = await Promise.all([
    getTranslations('requests.time'),
    getTranslations('common.duration'),
    getLocale(),
  ]);
  const names = requestSideNames(detail);
  /**
   * A time in hours and minutes.
   *
   * @param minutes - The time, in minutes.
   * @returns It as the reader reads it, e.g. "1 h 30 min".
   */
  const duration = (minutes: number) => tDuration('text', hoursAndMinutes(minutes));
  /** How the totals read: all of it counts, some of it, none of it, or none can (an internal request). */
  let kind: 'internal' | 'all' | 'none' | 'some' = 'some';
  if (!time.mayCount) {
    kind = 'internal';
  } else if (time.countedMinutes === time.totalMinutes) {
    kind = 'all';
  } else if (time.countedMinutes === 0) {
    kind = 'none';
  }

  return (
    <Card
      id="time"
      title={t('title')}
      actions={
        time.mayLog && (
          <LogTimeDialog
            request={detail.number}
            timeZone={time.dayZone}
            rounding={time.rounding}
            countsByDefault={time.countsByDefault}
            mayCount={time.mayCount}
            workers={time.mayLogForOthers ? workers : []}
          />
        )
      }
    >
      {time.count === 0 ? (
        <p className="text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-foreground">
            {t('total', {
              kind,
              total: duration(time.totalMinutes),
              counted: duration(time.countedMinutes),
            })}
          </p>
          <ShowMoreList
            label={t('listLabel')}
            shown={TIME_SHOWN}
            moreLabel={t('showAll', { count: time.count })}
            items={time.entries.map((entry) => ({
              key: entry.id,
              content: (
                <div className="flex flex-col gap-0.5 border-t border-border py-2">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-foreground">
                    {duration(entry.roundedMinutes)}
                    {time.mayCount && !entry.counts && <Badge>{t('notCounted')}</Badge>}
                  </p>
                  <p className="text-sm wrap-anywhere text-foreground">{entry.description}</p>
                  <p className="text-xs wrap-anywhere text-muted-foreground">
                    {t('workedBy', {
                      name: personName(entry.worker, names),
                      day: formatCalendarDay(entry.day, locale),
                    })}
                  </p>
                  {entry.minutes !== entry.roundedMinutes && (
                    <p className="text-xs text-muted-foreground">
                      {t('typed', { time: duration(entry.minutes) })}
                    </p>
                  )}
                </div>
              ),
            }))}
          />
        </div>
      )}
    </Card>
  );
}
